import { test, expect } from "@playwright/test";
import { stubChat, happyTurn, THREAD_ID, ASSISTANT_MSG_ID } from "./helpers/sse";

/**
 * Regression suite for the chat.
 *
 * Every case here is a bug that actually shipped and had to be found by hand in
 * production. They exist so that never happens twice — if you break one, this
 * goes red before the push, not after a user does.
 */

test.beforeEach(async ({ page }) => {
  await stubChat(page);
});

test("home is ready to chat without picking a category", async ({ page }) => {
  await page.goto("/dashboard");

  await expect(page.getByRole("heading", { name: "ถามดวงได้เลย" })).toBeVisible();
  await expect(page.getByRole("textbox")).toBeVisible();
  await expect(page.getByRole("region", { name: "ดวงชะตา" })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "เลือกหมวดเพื่อเริ่มสนทนา" }),
  ).toHaveCount(0);
  await expect(
    page.locator('aside a[href="/dashboard?cat=self"], .w-16 a[href="/dashboard?cat=self"]'),
  ).toHaveCount(0);
});

test("natal chart view fills the main pane and hides the composer", async ({
  page,
}) => {
  await page.goto("/dashboard?view=natal-chart");

  await expect(page.getByRole("heading", { name: "ถามดวงได้เลย" })).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "ดวงชะตา" })).toBeVisible();
  await expect(page.getByRole("main").getByText("กำลังดู: พื้นดวงเดิม", { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByRole("status").filter({
    hasText: /กำลังดึงพื้นดวง|กำลังวางลัคนา|ใช้เวลานานกว่าปกติ/,
  })).toBeVisible();
});

test("preset chips always exist, even when the API sends none", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await expect(
    page.locator("button", { hasText: /โชคลาภ|ดวง|ระวัง|โฟกัส|งาน|ตัวตน|รัก/ }).first(),
  ).toBeVisible();
});

test("a sent message streams in full and the answer keeps its actions", async ({
  page,
}) => {
  await page.goto("/dashboard");

  await page.getByRole("textbox").fill("จุดแข็งของฉันคืออะไร");
  await page.keyboard.press("Enter");

  await expect(page.getByText("จุดแข็งของฉันคืออะไร")).toBeVisible();
  await expect(page.locator(".chat-md", { hasText: "นี่คือคำตอบทดสอบจากระบบ" })).toBeVisible();

  await expect(page.getByRole("textbox")).toHaveValue("");
  await expect(page.getByRole("button", { name: "สร้างใหม่" })).toBeVisible();
  // The model / elapsed-time line was removed at the client's request.
  await expect(page.getByText(/ใช้เวลา/)).toHaveCount(0);
});

test("editing a message sends the REAL row id and clears the composer", async ({
  page,
}) => {
  const sends: Array<Record<string, unknown>> = [];
  await stubChat(page, { onSend: (body) => sends.push(body) });

  await page.goto("/dashboard");
  await page.getByRole("textbox").fill("คำถามแรก");
  await page.keyboard.press("Enter");
  await expect(page.locator(".chat-md", { hasText: "นี่คือคำตอบทดสอบจากระบบ" })).toBeVisible();

  // Scoped to the conversation: the sidebar's rename button ("แก้ไขชื่อแชท")
  // also matches this name once the account has a saved thread.
  await page
    .getByTestId("chat-scroller")
    .getByRole("button", { name: "แก้ไข" })
    .click();
  await page.getByRole("textbox").fill("คำถามที่แก้แล้ว");
  await page.keyboard.press("Enter");

  await expect
    .poll(() => sends.length, { message: "the edit should have been sent" })
    .toBe(2);

  const editId = sends[1].editUserMessageId as string | undefined;
  expect(editId, "edit must carry a real DB id").toBeTruthy();
  expect(editId).not.toMatch(/^local-/);
  expect(editId).not.toMatch(/^stream-/);

  await expect(page.getByText("ไม่พบข้อความผู้ใช้นี้")).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveValue("");
});

test("a turn that FAILS still keeps its server id, so its actions survive", async ({
  page,
}) => {
  await stubChat(page, {
    events: [
      ...happyTurn("x").slice(0, 4),
      { type: "error", code: "AI_PROVIDER_ERROR", message: "ระบบทำนายขัดข้อง" },
    ],
  });

  await page.goto("/dashboard");
  await page.getByRole("textbox").fill("ทดสอบความล้มเหลว");
  await page.keyboard.press("Enter");

  await expect(
    page.getByTestId("message-actions").getByRole("button", { name: "ลองใหม่" }),
  ).toBeVisible();
});

test("leaving for /account and coming back actually renders the chat", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await page.goto("/account");
  await expect(page).toHaveURL(/\/account/);

  await page.goto("/dashboard");

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("textbox")).toBeVisible();
});

test("the elapsed counter does not restart when you switch chats", async ({
  page,
}) => {
  const started = new Date(Date.now() - 90_000).toISOString();
  await stubChat(page, {
    events: happyTurn("x").slice(0, 1),
    messages: [
      { id: "u1", role: "user", content: "คำถาม", createdAt: started },
      {
        id: ASSISTANT_MSG_ID,
        role: "assistant",
        content: "",
        status: "PENDING",
        idempotencyKey: "k1",
        createdAt: started,
      },
    ],
  });

  await page.goto(`/dashboard?thread=${THREAD_ID}&cat=self`);

  await expect(page.getByText(/ใช้เวลาไปแล้ว\s*1:3\d นาที/)).toBeVisible();
});

test("a thumbs verdict reaches the SERVER and is persisted", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await page.getByRole("textbox").fill("ทดสอบฟีดแบ็ก");
  await page.keyboard.press("Enter");
  await expect(page.locator(".chat-md", { hasText: "นี่คือคำตอบทดสอบจากระบบ" })).toBeVisible();

  const waitForVerdict = page.waitForResponse(
    (r) =>
      r.url().includes(`/api/messages/${ASSISTANT_MSG_ID}/feedback`) &&
      r.request().method() === "POST",
  );

  await page
    .getByRole("group", { name: "คำทำนายนี้ตรงไหม" })
    .getByRole("button", { name: "คำทำนายไม่ตรง" })
    .click();

  const res = await waitForVerdict;
  expect(res.request().postDataJSON()).toEqual({ value: "DOWN" });

  expect(res.status(), "Feedback must be stored for the seeded assistant message").toBe(200);
  expect((await res.json()).data).toMatchObject({ messageId: ASSISTANT_MSG_ID, value: "DOWN" });

  // The why, optional, goes to the admin's feedback page with the verdict.
  const waitForReason = page.waitForResponse(
    (r) =>
      r.url().includes(`/api/messages/${ASSISTANT_MSG_ID}/feedback`) &&
      r.request().method() === "POST" &&
      Boolean(r.request().postDataJSON()?.reason),
  );
  const reasonForm = page.getByRole("form", { name: "เหตุผลที่ไม่ตรง" });
  await reasonForm.getByLabel("ไม่ตรงตรงไหน? บอกเราสั้น ๆ ได้ (ไม่บังคับ)").fill("เรื่องงานไม่ตรง");
  await reasonForm.getByRole("button", { name: "ส่ง", exact: true }).click();
  const withReason = await waitForReason;
  expect(withReason.request().postDataJSON()).toEqual({ value: "DOWN", reason: "เรื่องงานไม่ตรง" });
  expect(withReason.status()).toBe(200);
  await expect(page.getByText("ขอบคุณที่บอกเรา")).toBeVisible();
});

test("a long answer starts at its first line instead of scrolling past it", async ({
  page,
}) => {
  // Readers complained that a long ทำนาย streamed past the bottom edge and they
  // had to scroll back up to find where it began. The question that opened the
  // turn must stay parked at the top of the viewport while the answer fills in.
  const longAnswer = Array.from(
    { length: 60 },
    (_, i) => `บรรทัดที่ ${i + 1} ของคำทำนายที่ยาวมากสำหรับการทดสอบการเลื่อนหน้าจอ`,
  ).join("\n\n");
  await stubChat(page, { events: happyTurn(longAnswer) });
  await page.goto("/dashboard");
  await page.getByPlaceholder(/ถามเรื่องดวงของคุณได้เลย/).fill("ขอคำทำนายยาว ๆ");
  await page.keyboard.press("Enter");
  await expect(
    page.locator("p").filter({ hasText: "บรรทัดที่ 60 " }).first(),
  ).toBeVisible({ timeout: 15_000 });

  const questionTop = await page
    .getByTestId("turn-top")
    .evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const scrollerTop = await page
    .getByTestId("chat-scroller")
    .evaluate((el) => Math.round(el.getBoundingClientRect().top));
  // Checks where the view comes to rest once the answer is complete: the
  // question is still at the top of the conversation area, not scrolled off it.
  expect(questionTop).toBeGreaterThanOrEqual(scrollerTop - 4);
  expect(questionTop).toBeLessThan(scrollerTop + 160);
});

test("the balance still loading is not announced as used up", async ({ page }) => {
  // The first paint read the unknown balance as 0: "usage หมดแล้ว" flashed on
  // every open, then vanished and moved the box.
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const hold = async (route: import("@playwright/test").Route) => {
    await gate;
    await route.continue();
  };
  await page.route("**/api/app/bootstrap*", hold);
  await page.route("**/api/me/usage*", hold);
  await page.goto("/dashboard");
  const box = page.getByRole("textbox", { name: "ข้อความคำถาม" });
  await expect(box).toBeDisabled();
  await expect(page.getByText("usage หมดแล้ว")).toHaveCount(0);
  // Nor the Free example cards, swapped for the plan's own a moment later.
  const cards = page.locator("button.group\\/card");
  await expect(cards).toHaveCount(0);
  release();
  await expect(box).toBeEnabled();
  await expect(cards).toHaveCount(4);
  await expect(page.getByText("usage หมดแล้ว")).toHaveCount(0);
});

test("bought questions keep the chat open after the package round has ended", async ({ page }) => {
  await page.route("**/api/app/bootstrap*", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    Object.assign(json.data.me, { usageRemainingPercent: 0, usageRemainingQuestions: 23 });
    await route.fulfill({ response: res, json });
  });
  await page.route("**/api/me/usage*", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    Object.assign(json.data, { remainingPercent: 0, remainingQuestions: 23 });
    await route.fulfill({ response: res, json });
  });
  const balance = page.waitForResponse((r) => r.url().includes("/api/me/usage"));
  await page.goto("/dashboard");
  await balance;
  await expect(page.getByRole("textbox", { name: "ข้อความคำถาม" })).toBeEnabled();
  await expect(page.getByText("23 คำถาม").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("usage หมดแล้ว")).toHaveCount(0);
  // The balance is asked for again once the account arrives; let that one go.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
