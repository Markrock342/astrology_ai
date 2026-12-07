import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import {
  FREE_KNOWLEDGE_MAX_CHARS,
  KNOWLEDGE_MAX_CHARS,
} from "@/config/constants";
import {
  buildAstrologyStandardsPrompt,
  buildKnowledgePrompt,
  createReading,
} from "@/server/horoscope/reading-service";
import type { ChartJson } from "@/types/chart";

const mocks = vi.hoisted(() => ({
  createReading: vi.fn(),
  findReading: vi.fn(),
  findUser: vi.fn(),
  findCategory: vi.fn(),
  findLockedCategories: vi.fn(),
  findProfile: vi.fn(),
  findKnowledge: vi.fn(),
  findStandards: vi.fn(),
  findIntake: vi.fn(),
  transaction: vi.fn(),
  getEffectivePlan: vi.fn(),
  assertCanRequestReading: vi.fn(),
  assertWithinUsageLimits: vi.fn(),
  reserveUsageSlot: vi.fn(),
  releaseUsageReservation: vi.fn(),
  resolveConfig: vi.fn(),
  resolvePromptParts: vi.fn(),
  loadChart: vi.fn(),
  requireReadyNatalChart: vi.fn(),
  getOrRefreshChartMemory: vi.fn(),
  getUserAiMemory: vi.fn(),
  getOrComputeDailyTransit: vi.fn(),
  questionWantsTodayTransit: vi.fn(() => false),
  generateWithFallback: vi.fn(),
  logUsage: vi.fn(),
  assertHasUsageBudget: vi.fn(),
  deductUsageCost: vi.fn(),
  usageUnitsFromUsd: vi.fn(),
}));

vi.mock("@/server/db", () => ({
  prisma: {
    horoscopeReading: { findUnique: mocks.findReading },
    user: { findUnique: mocks.findUser },
    horoscopeCategory: {
      findUnique: mocks.findCategory,
      findMany: mocks.findLockedCategories,
    },
    birthProfile: { findUnique: mocks.findProfile },
    knowledgeDoc: { findMany: mocks.findKnowledge },
    astrologyStandardTerm: { findMany: mocks.findStandards },
    userIntake: { findUnique: mocks.findIntake },
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/server/user/account-service", () => ({
  getEffectivePlan: mocks.getEffectivePlan,
}));

// The free-tier rules live in access-policy and have their own suite; here we
// only assert that runReading honours its verdict.
vi.mock("@/server/horoscope/access-policy", () => ({
  assertCanRequestReading: mocks.assertCanRequestReading,
}));

vi.mock("@/server/credit/quota-service", () => ({
  assertWithinUsageLimits: mocks.assertWithinUsageLimits,
  reserveUsageSlot: mocks.reserveUsageSlot,
  releaseUsageReservation: mocks.releaseUsageReservation,
}));

vi.mock("@/server/ai/router", () => ({
  resolveConfig: mocks.resolveConfig,
  generateWithFallback: mocks.generateWithFallback,
}));

vi.mock("@/server/horoscope/prompt-resolver", () => ({
  resolvePromptParts: mocks.resolvePromptParts,
}));

vi.mock("@/server/horoscope/chart-context", () => ({
  loadChartForUser: mocks.loadChart,
  requireReadyNatalChart: mocks.requireReadyNatalChart,
  assertUsableEngineChart: (chart: unknown) => chart,
  isUsableEngineChart: (chart: unknown) => Boolean(chart),
}));

vi.mock("@/server/horoscope/chart-memory-service", () => ({
  getOrRefreshChartMemory: mocks.getOrRefreshChartMemory,
}));

vi.mock("@/server/user/ai-memory-service", () => ({
  getUserAiMemory: mocks.getUserAiMemory,
  formatUserAiMemoryForPrompt: vi.fn(() => null),
  formatUserFactsForPrompt: vi.fn(() => null),
}));

vi.mock("@/server/horoscope/daily-transit-service", () => ({
  getOrComputeDailyTransit: mocks.getOrComputeDailyTransit,
  questionWantsTodayTransit: mocks.questionWantsTodayTransit,
  bangkokTimeHm: (date = new Date()) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Bangkok",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date),
  bangkokDateKey: (date = new Date()) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bangkok",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date),
}));

vi.mock("@/server/horoscope/follow-up-suggestions", () => ({
  generateFollowUpMeta: vi.fn().mockResolvedValue({ followUps: [] }),
}));
vi.mock("@/server/ai/usage-logger", () => ({
  logUsage: mocks.logUsage,
}));

vi.mock("@/server/usage/usage-budget-service", () => ({
  assertHasUsageBudget: mocks.assertHasUsageBudget,
  deductUsageCost: mocks.deductUsageCost,
  usageUnitsFromUsd: mocks.usageUnitsFromUsd,
}));

const baseCategory = {
  id: "cat-1",
  slug: "career",
  enabled: true,
  accessLevel: "FREE",
  creditCost: 1,
  promptTemplateId: null,
  nameTh: "การงาน",
  description: "หมวดการงาน",
};

const baseProfile = {
  nickname: "ทดสอบ",
  birthDate: new Date("1990-01-15"),
  birthTime: "08:30",
  birthTimeKnown: true,
  gender: "หญิง",
  birthLocation: "กรุงเทพฯ",
  additionalInfo: null,
};

function setupHappyPath() {
  mocks.findReading.mockResolvedValue(null);
  mocks.findUser.mockResolvedValue({ id: "user-1", status: "ACTIVE" });
  mocks.findCategory.mockResolvedValue(baseCategory);
  mocks.findLockedCategories.mockResolvedValue([]);
  mocks.getOrComputeDailyTransit.mockResolvedValue(null);
  mocks.getEffectivePlan.mockResolvedValue("PRO");
  mocks.assertHasUsageBudget.mockResolvedValue(undefined);
  mocks.assertWithinUsageLimits.mockResolvedValue(undefined);
  mocks.reserveUsageSlot.mockResolvedValue("reservation-1");
  mocks.releaseUsageReservation.mockResolvedValue(undefined);
  mocks.findProfile.mockResolvedValue(baseProfile);
  mocks.findKnowledge.mockResolvedValue([]);
  mocks.findIntake.mockResolvedValue(null);
  mocks.resolveConfig.mockResolvedValue({
    id: "cfg-1",
    promptTemplateId: null,
    provider: "GEMINI",
    modelId: "gemini-2.5-flash",
    maxOutputTokens: 2048,
  });
  mocks.resolvePromptParts.mockResolvedValue({
    safety: "safe",
    persona: "persona",
    plan: "plan",
    category: "cat",
    outputFormat: "fmt",
    sources: {
      system: { code: "system.default", version: 2 },
      persona: { code: "persona.default", version: 3 },
      format: { code: "format.default", version: 5 },
    },
  });
  mocks.loadChart.mockResolvedValue(null);
  mocks.requireReadyNatalChart.mockResolvedValue({
    input: {
      day: 15,
      month: 1,
      year: 1990,
      time: "08:30",
      country: "ไทย",
      province: "กรุงเทพมหานคร",
      district: "พระนคร",
    },
    calculatedAt: new Date().toISOString(),
    settings: {
      calendar: "suryayat",
      ayanamsa: "lahiri",
      timeMethod: "antonathi_samrap_sunrise_local",
      rahuRule: "eight_signs_aquarius",
      taksaRahuLord: "mercury_night",
      taksaCountFrom: "center",
    },
    meta: {
      birthDisplay: "15/1/1990 08:30",
      locationDisplay: "พระนคร, กรุงเทพมหานคร",
      calculationSource: "formula-pipeline",
      lagna: "เมษ",
    },
    planets: [
      { planet: "อาทิตย์", siderealSign: "มกร", degreeText: "10°" },
      { planet: "จันทร์", siderealSign: "เมษ", degreeText: "5°" },
      { planet: "อังคาร", siderealSign: "พิจิก", degreeText: "12°" },
      { planet: "พุธ", siderealSign: "ธนู", degreeText: "3°" },
      { planet: "พฤหัสบดี", siderealSign: "มิถุน", degreeText: "8°" },
      { planet: "ศุกร์", siderealSign: "มกร", degreeText: "20°" },
      { planet: "เสาร์", siderealSign: "ธนู", degreeText: "15°" },
      { planet: "ราหู", siderealSign: "มกร", degreeText: "1°" },
      { planet: "เกตุ", siderealSign: "สิงห์", degreeText: "1°" },
      { planet: "มฤตยู", siderealSign: "ธนู", degreeText: "7°" },
    ],
    chart: { lagna: "เมษ", taksa: [] },
  });
  mocks.getOrRefreshChartMemory.mockResolvedValue({
    lagna: "เมษ",
    source: "formula-pipeline",
    birthHash: "abc",
    computedAt: new Date().toISOString(),
    taksa: [],
    houseOccupants: [],
    categories: {
      career: {
        houses: [10, 6, 2],
        planetsInHouses: [],
        houseLords: [],
        summaryLines: ["งาน/อาชีพ: เรือน 10, 6, 2 จากลัคนาเมษ"],
      },
      love: {
        houses: [7, 5],
        planetsInHouses: [],
        houseLords: [],
        summaryLines: ["ความรัก: เรือน 7, 5"],
      },
      money: {
        houses: [2, 11],
        planetsInHouses: [],
        houseLords: [],
        summaryLines: ["การเงิน: เรือน 2, 11"],
      },
      health: {
        houses: [1, 6, 8],
        planetsInHouses: [],
        houseLords: [],
        summaryLines: ["สุขภาพ: เรือน 1, 6, 8"],
      },
    },
  });
  mocks.getUserAiMemory.mockResolvedValue({
    enabled: true,
    nickname: "ทดสอบ",
    resetAt: null,
    commonTopics: [],
    recentQuestions: [],
  });
  mocks.findStandards.mockResolvedValue([]);
  mocks.questionWantsTodayTransit.mockReturnValue(false);
  mocks.generateWithFallback.mockResolvedValue({
    ok: true,
    rawText: "คำตอบจาก AI",
    provider: "GEMINI",
    modelId: "gemini-2.5-flash",
    latencyMs: 120,
    usage: { inputTokens: 10, outputTokens: 20 },
  });
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
    const tx = {
      horoscopeReading: {
        create: mocks.createReading.mockResolvedValue({
          id: "reading-1",
          responseText: "คำตอบจาก AI",
          creditCost: 0,
          usageCostUnits: 0,
          status: "SUCCESS",
          provider: "GEMINI",
          modelId: "gemini-2.5-flash",
        }),
        update: vi.fn().mockResolvedValue({
          id: "reading-1",
          responseText: "คำตอบจาก AI",
          creditCost: 0,
          usageCostUnits: 7,
          status: "SUCCESS",
          provider: "GEMINI",
          modelId: "gemini-2.5-flash",
        }),
      },
      aIUsageLog: {
        findFirst: vi.fn().mockResolvedValue({ id: "reservation-1" }),
        update: vi.fn().mockResolvedValue({ id: "reservation-1", status: "SUCCESS" }),
      },
    };
    return fn(tx);
  });
  mocks.usageUnitsFromUsd.mockReturnValue(7);
  mocks.deductUsageCost.mockResolvedValue({ chargedUnits: 7, remainingUnits: 93 });
  mocks.logUsage.mockResolvedValue(undefined);
}

describe("createReading (M3 B2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.assertCanRequestReading.mockResolvedValue("PRO");
    setupHappyPath();
  });

  it("returns existing reading for duplicate idempotency key", async () => {
    const existing = { id: "reading-existing", responseText: "เดิม" };
    mocks.findReading.mockResolvedValue(existing);

    const result = await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "คำถาม",
      idempotencyKey: "key-1",
    });

    expect(result).toMatchObject({
      id: "reading-existing",
      responseText: "เดิม",
      transitSnapshot: null,
    });
    expect(mocks.generateWithFallback).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("does not call the AI when the access policy refuses the request", async () => {
    mocks.assertCanRequestReading.mockRejectedValue(
      new AppError("CATEGORY_LOCKED", "หมวดนี้สำหรับสมาชิก Pro"),
    );

    await expect(
      createReading({
        userId: "user-1",
        categorySlug: "love",
        question: "q",
      }),
    ).rejects.toMatchObject({ code: "CATEGORY_LOCKED" } satisfies Partial<AppError>);

    expect(mocks.generateWithFallback).not.toHaveBeenCalled();
  });

  it("marks a threaded question as a follow-up so Free cannot chain turns for free", async () => {
    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "แล้วปีหน้าล่ะ",
      priorMessages: [{ role: "USER", content: "ก่อนหน้า" }],
    });

    expect(mocks.assertCanRequestReading).toHaveBeenCalledWith(
      expect.objectContaining({ isFollowUp: true }),
    );
  });

  it("marks an opening question as not a follow-up", async () => {
    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "q",
    });

    expect(mocks.assertCanRequestReading).toHaveBeenCalledWith(
      expect.objectContaining({ isFollowUp: false }),
    );
  });

  it("throws NO_QUOTA when usage budget is exhausted", async () => {
    mocks.assertHasUsageBudget.mockRejectedValue(
      new AppError("NO_QUOTA", "usage exhausted"),
    );

    await expect(
      createReading({ userId: "user-1", categorySlug: "career", question: "q" }),
    ).rejects.toMatchObject({ code: "NO_QUOTA" });

    expect(mocks.generateWithFallback).not.toHaveBeenCalled();
  });

  it("skips wallet, quota reservation, and usage deduction for a natal category intro", async () => {

    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "[[category-intro]]\nสรุปหมวดการงาน",
      purpose: "category_intro",
    });

    expect(mocks.assertCanRequestReading).toHaveBeenCalledWith(
      expect.objectContaining({ skipEmailVerify: true }),
    );
    expect(mocks.assertWithinUsageLimits).not.toHaveBeenCalled();
    expect(mocks.reserveUsageSlot).not.toHaveBeenCalled();
    expect(mocks.deductUsageCost).not.toHaveBeenCalled();
    expect(mocks.generateWithFallback).toHaveBeenCalled();
  });

  it("throws AI_TIMEOUT and does not charge when AI times out", async () => {
    mocks.generateWithFallback.mockResolvedValue({
      ok: false,
      provider: "GEMINI",
      modelId: "gemini-2.5-flash",
      latencyMs: 30_000,
      errorCode: "TIMEOUT",
      errorMessage: "timed out",
    });

    await expect(
      createReading({ userId: "user-1", categorySlug: "career", question: "q" }),
    ).rejects.toMatchObject({ code: "AI_TIMEOUT" });

    expect(mocks.reserveUsageSlot).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1" }),
    );
    expect(mocks.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ status: "TIMEOUT", userId: "user-1" }),
    );
    expect(mocks.releaseUsageReservation).toHaveBeenCalledWith("reservation-1");
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.deductUsageCost).not.toHaveBeenCalled();
  });

  it("tells the customer the site is busy — never the vendor — when AI credit runs out", async () => {
    // The shape Gemini returns when the prepaid balance is gone.
    mocks.generateWithFallback.mockResolvedValue({
      ok: false,
      provider: "GEMINI",
      modelId: "gemini-3.7-flash",
      latencyMs: 300,
      errorCode: "BILLING_EXHAUSTED",
      errorMessage: "Your prepayment credits are depleted. Please go to AI Studio to manage your billing.",
    });

    const failure = await failureOf(
      createReading({ userId: "user-1", categorySlug: "career", question: "q" }),
    );

    expect(failure.code).toBe("AI_CAPACITY");
    expect(failure.message).toContain("ขณะนี้มีผู้ใช้งานระบบพร้อมกันเป็นจำนวนมาก");
    expect(failure.message).not.toMatch(/gemini|google|studio|เติมเงิน/i);
    expect(mocks.deductUsageCost).not.toHaveBeenCalled();
  });

  it("does not pass a raw provider error through to the customer", async () => {
    mocks.generateWithFallback.mockResolvedValue({
      ok: false,
      provider: "GEMINI",
      modelId: "gemini-3.7-flash",
      latencyMs: 300,
      errorCode: "HTTP_500",
      errorMessage: "internal error at models/gemini-3.7-flash:streamGenerateContent",
    });

    const failure = await failureOf(
      createReading({ userId: "user-1", categorySlug: "career", question: "q" }),
    );

    expect(failure.code).toBe("AI_PROVIDER_ERROR");
    expect(failure.message).not.toContain("streamGenerateContent");
  });

  // QA 2026-10-04: a newer question (or a delete) cancels the turn and its row
  // says "ไม่ถูกหัก usage" — the partial answer used to be charged anyway.
  it("does not charge an answer whose turn was superseded or deleted", async () => {
    const result = await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "เรื่องงานเป็นอย่างไร",
      idempotencyKey: "key-gone",
      isAbandoned: async () => true,
    });

    expect(result.status).toBe("FAILED");
    expect(mocks.releaseUsageReservation).toHaveBeenCalledWith("reservation-1");
    expect(mocks.deductUsageCost).not.toHaveBeenCalled();
  });

  it("charges as usual while the turn is still live", async () => {
    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "เรื่องงานเป็นอย่างไร",
      idempotencyKey: "key-live",
      isAbandoned: async () => false,
    });

    expect(mocks.deductUsageCost).toHaveBeenCalled();
  });

  // 2026-10-04 owner: a "which day" question got the detailed layout.
  it("answers a pinpoint question first and short, even in detailed mode", async () => {
    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "งานใหม่จะได้ไหมครับ",
      idempotencyKey: "key-pin",
      answerMode: "detailed",
    });
    const aiCall = mocks.generateWithFallback.mock.calls[0]?.[1] as { systemPrompt: string };
    expect(aiCall.systemPrompt).toContain("ประโยคแรกต้องเป็นคำตอบเลย");
    expect(aiCall.systemPrompt).not.toContain("โหมดละเอียด");
  });

  // Dec 2026, users: mid-chat the AI "ไม่ต่อจากบริบทเดิม คิดใหม่ บอกใหม่หมด".
  it("tells a follow-up to build on the previous answer, not start a new reading", async () => {
    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "ทำไมถึงเป็นแบบนั้นครับ",
      idempotencyKey: "key-follow",
      priorMessages: [
        { role: "USER", content: "ปีนี้งานเป็นยังไงบ้าง" },
        { role: "ASSISTANT", content: "งานปีนี้มีเกณฑ์เปลี่ยนแปลงช่วงกลางปี" },
      ],
    });
    const followUp = (mocks.generateWithFallback.mock.calls[0]?.[1] as { systemPrompt: string }).systemPrompt;
    expect(followUp).toContain("กฎคุยต่อเนื่อง");
    // A suggestion from the user is checked against the chart, not agreed to.
    expect(followUp).toContain("กฎยืนตามดวง");
    // After the answer contract, which overrides format rules above it.
    expect(followUp.indexOf("กฎคุยต่อเนื่อง")).toBeGreaterThan(followUp.indexOf("สัญญาคำตอบ"));

    mocks.generateWithFallback.mockClear();
    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "ปีนี้งานเป็นยังไงบ้าง",
      idempotencyKey: "key-first",
    });
    const first = (mocks.generateWithFallback.mock.calls[0]?.[1] as { systemPrompt: string }).systemPrompt;
    expect(first).not.toContain("กฎคุยต่อเนื่อง");
  });

  it("walks a month's transit day by day and lets the model name the dates", async () => {
    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "เดือนนี้การเงินเป็นยังไงบ้าง",
      idempotencyKey: "key-calendar",
    });
    const call = mocks.generateWithFallback.mock.calls[0]?.[1] as { systemPrompt: string; userPrompt: string };
    expect(call.userPrompt).toContain("[transit_calendar]");
    expect(call.systemPrompt).toContain("กฎปฏิทินดาวจร");
    expect(call.systemPrompt).not.toContain("ข้อจำกัดหลักฐานเวลารอบนี้");
  });

  it("hands a phone number to the model already summed, with its rule", async () => {
    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "เบอร์ 0891234567 ดีไหมครับ",
      idempotencyKey: "key-number",
    });
    const call = mocks.generateWithFallback.mock.calls[0]?.[1] as { systemPrompt: string; userPrompt: string };
    expect(call.userPrompt).toContain("[numerology]");
    expect(call.userPrompt).toContain("เลข 0891234567: ผลรวม 45");
    expect(call.systemPrompt).toContain("กฎเลขศาสตร์และชื่อ");
  });

  // 9 Oct 2026: packs are sold in questions — one answer is one question
  // (15,000 units) whatever the call cost.
  it("deducts one question on a successful AI response", async () => {
    const result = await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "เรื่องงานเป็นอย่างไร",
      idempotencyKey: "key-ok",
    });

    expect(result).toMatchObject({ id: "reading-1", responseText: "คำตอบจาก AI" });
    expect(mocks.generateWithFallback).toHaveBeenCalledOnce();
    const aiCall = mocks.generateWithFallback.mock.calls[0]?.[1] as {
      userPrompt: string;
      systemPrompt: string;
    };
    expect(aiCall.userPrompt).toContain("[natal]");
    expect(aiCall.userPrompt).toContain("[memory]");
    expect(aiCall.systemPrompt).toContain("กฎบังคับ");
    expect(mocks.reserveUsageSlot).toHaveBeenCalledOnce();
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.deductUsageCost).toHaveBeenCalledWith(
      "user-1",
      15_000,
      expect.objectContaining({ type: "AI_USAGE", referenceType: "reading" }),
      expect.anything(),
    );
  });

  it("emits chart snapshots before starting AI generation", async () => {
    const order: string[] = [];
    const onCharts = vi.fn(() => order.push("charts"));
    mocks.generateWithFallback.mockImplementationOnce(async () => {
      order.push("ai");
      return {
        ok: true,
        rawText: "คำตอบจาก AI",
        provider: "GEMINI",
        modelId: "gemini-2.5-flash",
        latencyMs: 120,
        usage: { inputTokens: 10, outputTokens: 20 },
      };
    });

    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "เรื่องงานเป็นอย่างไร",
      onCharts,
    });

    expect(order).toEqual(["charts", "ai"]);
    expect(onCharts).toHaveBeenCalledWith(
      expect.objectContaining({
        chartSnapshot: expect.objectContaining({
          meta: expect.objectContaining({ lagna: "เมษ" }),
        }),
        transitSnapshot: null,
      }),
    );
  });

  it("retrieves a relevant later source instead of truncating by sort order", async () => {
    mocks.findKnowledge.mockResolvedValue([
      {
        title: "การงาน",
        content: "อาชีพและความก้าวหน้า ".repeat(600),
        sortOrder: 1,
      },
      {
        title: "ความรักและคู่ครอง",
        content: "ลักษณะคู่ครองและความสัมพันธ์ ".repeat(600),
        sortOrder: 99,
      },
    ]);

    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "ลักษณะคู่ครองเป็นอย่างไร",
    });

    const aiCall = mocks.generateWithFallback.mock.calls[0]?.[1] as {
      systemPrompt: string;
    };
    expect(aiCall.systemPrompt).toContain("## ความรักและคู่ครอง");
    expect(aiCall.systemPrompt.indexOf("## ความรักและคู่ครอง")).toBeLessThan(
      aiCall.systemPrompt.indexOf("## การงาน"),
    );
  });

  it("prioritizes category knowledge and only queries global plus current category", async () => {
    const half = Math.floor(KNOWLEDGE_MAX_CHARS * 0.6);
    mocks.findKnowledge.mockResolvedValue([
      {
        title: "Global",
        content: "g".repeat(half),
        categoryId: null,
        sortOrder: 1,
      },
      {
        title: "Career",
        content: "c".repeat(half),
        categoryId: "cat-1",
        sortOrder: 2,
      },
    ]);

    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "q",
    });

    expect(mocks.findKnowledge).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          enabled: true,
          OR: [{ categoryId: null }, { categoryId: "cat-1" }],
          id: { notIn: ["kb-global-foundation", "kb-global-calc-tools"] },
        },
      }),
    );
    const aiCall = mocks.generateWithFallback.mock.calls[0]?.[1] as {
      systemPrompt: string;
    };
    expect(aiCall.systemPrompt).toContain("## Career");
    expect(aiCall.systemPrompt.indexOf("## Career")).toBeLessThan(
      aiCall.systemPrompt.indexOf("## Global"),
    );
  });

  it("gives Free a trial-depth plan hint and a smaller doctrine budget than Pro", async () => {
    const docs = Array.from({ length: 12 }, (_, i) => ({
      title: `Doc${i}`,
      content: "การงาน ".repeat(340), // ≈2,380 chars — one chunk each
      categoryId: null,
      sortOrder: i,
    }));
    mocks.findKnowledge.mockResolvedValue(docs);
    expect(FREE_KNOWLEDGE_MAX_CHARS).toBeLessThan(KNOWLEDGE_MAX_CHARS);

    mocks.assertCanRequestReading.mockResolvedValue("PRO");
    await createReading({ userId: "user-1", categorySlug: "career", question: "q" });
    const proPrompt = (
      mocks.generateWithFallback.mock.calls[0]?.[1] as { systemPrompt: string }
    ).systemPrompt;

    mocks.generateWithFallback.mockClear();
    mocks.assertCanRequestReading.mockResolvedValue("FREE");
    await createReading({ userId: "user-1", categorySlug: "career", question: "q" });
    const freePrompt = (
      mocks.generateWithFallback.mock.calls[0]?.[1] as { systemPrompt: string }
    ).systemPrompt;

    const count = (text: string) => (text.match(/^## Doc\d+/gm) ?? []).length;
    // Pro fills the 28k budget (≈11 chunks); Free fills only 60% of it.
    expect(count(proPrompt)).toBeGreaterThanOrEqual(10);
    expect(count(freePrompt)).toBeGreaterThan(0);
    expect(count(freePrompt)).toBeLessThanOrEqual(
      Math.ceil(count(proPrompt) * 0.6) + 1,
    );
    expect(count(freePrompt)).toBeLessThan(count(proPrompt));

    // resolvePromptParts is mocked here; plan hints are asserted in prompt-resolver tests.
    expect(freePrompt).toContain("กฎลำดับแหล่งข้อมูล");
    expect(freePrompt).toContain("[knowledge] ตำราจากคลังความรู้ของระบบ");
  });

  it("freezes a prompt trace with the reading: charts, window, doctrine chunks, template versions", async () => {
    mocks.findKnowledge.mockResolvedValue([
      { title: "ตำราการงาน", content: "การงาน อาชีพ ".repeat(80), categoryId: "cat-1", sortOrder: 1 },
    ]);
    mocks.assertCanRequestReading.mockResolvedValue("PRO");
    await createReading({ userId: "user-1", categorySlug: "career", question: "การงานเป็นยังไง" });
    const create = mocks.createReading.mock.calls[0]?.[0] as { data: { promptTraceJson: Record<string, unknown> } };
    const trace = create.data.promptTraceJson as {
      version: number;
      intent: string;
      natal: { lagna: string; planets: unknown[] };
      knowledge: { chunks: Array<{ title: string }> };
      templates: { persona: { code: string; version: number } | null };
      systemPrompt: string;
      userPrompt: string;
      model: { modelId: string } | null;
    };
    expect(trace.version).toBe(1);
    expect(trace.intent).toBe("natal");
    expect(trace.natal.lagna).toBeTruthy();
    expect(trace.knowledge.chunks.map((c) => c.title)).toContain("ตำราการงาน");
    expect(trace.templates.persona).toEqual({ code: "persona.default", version: 3 });
    expect(trace.systemPrompt).toContain("กฎลำดับแหล่งข้อมูล");
    expect(trace.userPrompt).toContain("[natal]");
    expect(trace.model?.modelId).toBeTruthy();
  });

  it("passes plan-specific maxOutputTokens to the AI router", async () => {
    mocks.assertCanRequestReading.mockResolvedValue("FREE");

    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "q",
    });

    const aiCall = mocks.generateWithFallback.mock.calls[0]?.[1] as {
      maxOutputTokens: number;
    };
    expect(aiCall.maxOutputTokens).toBe(2048);
  });

  it("answers a plain natal question inside a TRANSIT-mode chat without loading ดวงจร", async () => {
    // Regression: every chat is created in TRANSIT mode. A question with no
    // time cue is natal by design, so there is no [transit] block — the final
    // guard must not reject it as CHART_NOT_READY.
    await expect(
      createReading({
        userId: "user-1",
        categorySlug: "career",
        question: "งานสายไหนเหมาะกับฉัน",
        mode: "TRANSIT",
      }),
    ).resolves.toBeTruthy();
    expect(mocks.getOrComputeDailyTransit).not.toHaveBeenCalled();
  });

  it("uses live Bangkok time and conversation place for TRANSIT (skips day cache)", async () => {
    const frozen = new Date("2020-01-01T00:00:00.000Z");
    const transitChart = {
      meta: { lagna: "พฤษภ", calculationSource: "formula-pipeline" },
      planets: [],
      chart: { lagna: "พฤษภ", taksa: [] },
      input: {
        day: 2,
        month: 9,
        year: 2026,
        time: "15:30",
        country: "ไทย",
        province: "เชียงใหม่",
        district: "เมืองเชียงใหม่",
      },
    };
    mocks.getOrComputeDailyTransit.mockResolvedValue(transitChart);

    const before = Date.now();
    await createReading({
      userId: "user-1",
      categorySlug: "career",
      question: "ดวงจรช่วงนี้เป็นไง",
      mode: "TRANSIT",
      transit: {
        date: frozen,
        time: "09:00",
        country: "ไทย",
        province: "เชียงใหม่",
        district: "เมืองเชียงใหม่",
      },
    });
    const after = Date.now();

    expect(mocks.getOrComputeDailyTransit).toHaveBeenCalledTimes(1);
    const opts = mocks.getOrComputeDailyTransit.mock.calls[0]?.[2] as {
      date: Date;
      time: string;
      place: { province?: string | null; district?: string | null };
      skipCache: boolean;
    };
    expect(opts.skipCache).toBe(true);
    expect(opts.place).toMatchObject({
      province: "เชียงใหม่",
      district: "เมืองเชียงใหม่",
    });
    expect(opts.time).toMatch(/^\d{2}:\d{2}$/);
    // Must not reuse the frozen conversation stamp as the chart moment.
    expect(opts.date.getTime()).not.toBe(frozen.getTime());
    expect(opts.date.getTime()).toBeGreaterThanOrEqual(before - 1_000);
    expect(opts.date.getTime()).toBeLessThanOrEqual(after + 1_000);
  });
});

describe("buildKnowledgePrompt public wording", () => {
  it("removes internal provider and retrieval terms before prompting AI", () => {
    const prompt = buildKnowledgePrompt(
      [
        {
          title: "แนว MyHora.com",
          content: "ข้อมูลจาก myhora scrape และ fallback ภายใน",
        },
      ],
      { query: "หลักโหราศาสตร์" },
    );

    expect(prompt).not.toMatch(/myhora|scrape|fallback/i);
    expect(prompt).toContain("หลักโหราศาสตร์ไทย");
  });
});

describe("buildAstrologyStandardsPrompt", () => {
  const chart = {
    input: {
      day: 15,
      month: 1,
      year: 1990,
      time: "08:30",
      country: "ไทย",
      province: "กรุงเทพมหานคร",
      district: "พระนคร",
    },
    calculatedAt: new Date("2026-09-08T00:00:00.000Z").toISOString(),
    settings: {
      calendar: "suryayat",
      ayanamsa: "lahiri",
      timeMethod: "antonathi_samrap_sunrise_local",
      rahuRule: "eight_signs_aquarius",
      taksaRahuLord: "mercury_night",
      taksaCountFrom: "birth-weekday",
    },
    meta: {
      birthDisplay: "15/1/1990 08:30",
      locationDisplay: "พระนคร, กรุงเทพมหานคร",
    },
    planets: [],
    myhora: {
      natalPlanets: [
        {
          planet: "๓ อังคาร",
          zodiac: "มกร",
          degree: "12",
          minute: "00",
          rerkStandard: "มหาอุจจ์",
        },
      ],
      transitPlanets: [
        {
          planet: "๕ พฤหัสบดี",
          zodiac: "กรกฎ",
          degree: "8",
          minute: "00",
          rerkStandard: "ราชาโชค",
        },
      ],
      lagnaSign: "เมษ",
      summaryNatal: null,
      summaryTransit: null,
      taksa: [],
      triwaiNatal: [],
      triwaiTransit: [],
    },
  } as ChartJson;

  it("injects the current admin meaning only for a standard found in the natal chart", () => {
    const prompt = buildAstrologyStandardsPrompt(chart, [
      {
        matchKey: "มหาอุจจ์",
        term: "มหาอุจจ์",
        group: "มาตรฐานดาว",
        meaning: "ความหมายที่แอดมินแก้ล่าสุด",
      },
      {
        matchKey: "เกษตร",
        term: "เกษตร",
        group: "มาตรฐานดาว",
        meaning: "ไม่ควรถูกส่งเพราะไม่พบในดวง",
      },
    ]);

    expect(prompt).toContain("มหาอุจจ์");
    expect(prompt).toContain("อังคาร");
    expect(prompt).toContain("ความหมายที่แอดมินแก้ล่าสุด");
    expect(prompt).not.toContain("ไม่ควรถูกส่งเพราะไม่พบในดวง");
  });

  it("reads standards from the transit table when building transit guidance", () => {
    const prompt = buildAstrologyStandardsPrompt(
      chart,
      [
        {
          matchKey: "ราชาโชค",
          term: "ราชาโชค",
          group: "มาตรฐานดาว",
          meaning: "คำอธิบายดวงจรจากแอดมิน",
        },
      ],
      { kind: "transit" },
    );

    expect(prompt).toContain("ดวงจร");
    expect(prompt).toContain("พฤหัสบดี");
    expect(prompt).toContain("คำอธิบายดวงจรจากแอดมิน");
  });
});

/** The error a call rejects with, typed for assertions on code and message. */
async function failureOf(p: Promise<unknown>): Promise<{ code?: string; message?: string }> {
  try {
    await p;
  } catch (e) {
    return e as { code?: string; message?: string };
  }
  throw new Error("expected the call to fail");
}
