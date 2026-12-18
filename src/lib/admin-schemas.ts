import { z } from "zod";
import { displayDayToIso, isoDayDisplay } from "@/lib/admin-dates";
import {
  assertSafeOpenAiBaseUrl,
  isAllowedAiSecretRef,
} from "@/lib/ai-config-guards";
import {
  isDirectVideoFileUrl,
  isPageEmbedVideoUrl,
} from "@/lib/landing-hero-bg";

/**
 * Zod schemas for Admin CMS endpoints. Kept separate from the user-facing
 * `schemas.ts` (the FE contract) — these are admin-only inputs.
 */


/**
 * `.partial()` for update (PATCH) schemas WITHOUT the create schema's
 * defaults. Zod 4's `.partial()` still fills `.default()` values for keys the
 * request left out, so saving a package from the admin form (which sends no
 * `type`) turned PRO into FREE — and every Pro subscriber Free with it. An
 * update must touch only the fields it was sent.
 */
export function partialNoDefaults<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  const shape: Record<string, z.ZodType> = {};
  for (const [key, field] of Object.entries(schema.shape)) {
    let inner = field as z.ZodType;
    while (inner instanceof z.ZodDefault) inner = inner.unwrap() as z.ZodType;
    shape[key] = inner.optional();
  }
  return z.object(shape) as unknown as z.ZodObject<{
    [K in keyof T]: z.ZodOptional<T[K]>;
  }>;
}

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

export const userListQuerySchema = listQuerySchema.extend({
  status: z.enum(["ACTIVE", "DISABLED"]).optional(),
  role: z.enum(["USER", "ADMIN", "SUPER_ADMIN"]).optional(),
  /** recent = last asked first (default); newest = last signed up first. */
  sort: z.enum(["recent", "newest", "name", "role", "package", "purchasedAt", "expiresAt", "balance", "status"]).optional(),
  direction: z.enum(["asc", "desc"]).default("desc"),
  packageCode: z.string().trim().min(1).max(100).optional(),
});

export const userStatusSchema = z.object({
  status: z.enum(["ACTIVE", "DISABLED"]),
});

export const userCreditSchema = z.object({
  /** Questions; for SET, the balance to end up with (0 allowed). */
  amount: z.number().int().min(0),
  type: z.enum(["ADMIN_ADD", "ADMIN_DEDUCT", "PROMOTION", "REFUND", "SET"]),
  note: z.string().max(300).optional(),
});

export const userSubscriptionSchema = z.object({
  packageCode: z.string().min(1),
  // ISO date string; null / omitted = indefinite (manual Pro without expiry).
  expiresAt: z.coerce.date().nullish(),
  // Grant the package's creditQuota to the wallet on activation.
  grantCredits: z.boolean().default(false),
  /** Moving to Free: also remove the questions bought or given. */
  clearPurchased: z.boolean().default(false),
  /** Why an admin changed the package; retained in the audit snapshot. */
  reason: z.string().trim().max(300).optional(),
});

export const userRoleSchema = z.object({
  role: z.enum(["USER", "ADMIN", "SUPER_ADMIN"]),
});

export const createStaffUserSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().email().max(120),
  password: z.string().min(8).max(128),
  role: z.enum(["ADMIN", "SUPER_ADMIN"]).default("ADMIN"),
});

export const auditLogQuerySchema = listQuerySchema.extend({
  entityType: z.string().trim().max(60).optional(),
});

export const aiUsageQuerySchema = listQuerySchema.extend({
  status: z.enum(["SUCCESS", "FAILED", "TIMEOUT"]).optional(),
});

/** CMS document page (privacy, terms). */
export const cmsDocumentSchema = z.object({
  title: z.string().min(1).max(200),
  lastUpdated: z.string().max(80),
  intro: z.string().max(2000),
  sections: z
    .array(
      z.object({
        heading: z.string().min(1).max(200),
        body: z.array(z.string().min(1).max(1000)).min(1),
      }),
    )
    .min(1),
  footer: z.string().max(1000).optional(),
});

export const cmsTextSchema = z.object({
  text: z.string().min(1).max(500),
});

export const cmsContactSchema = z.object({
  email: z.string().email().max(120),
  label: z.string().max(120).optional(),
});

export const cmsMaintenanceSchema = z.object({
  enabled: z.boolean(),
  message: z.string().max(500),
});

export const cmsPaymentInfoSchema = z.object({
  title: z.string().min(1).max(200),
  bankName: z.string().min(1).max(120),
  accountName: z.string().min(1).max(120),
  accountNumber: z.string().min(1).max(60),
  amountNote: z.string().max(300),
  steps: z.array(z.string().min(1).max(300)).min(1),
  footer: z.string().max(500).optional(),
  unavailableNote: z.string().max(300).optional(),
});

export const cmsChatUiSchema = z.object({
  welcomeTitle: z.string().trim().min(1).max(80).optional(),
  welcomeHint: z.string().trim().max(200).optional(),
  starters: z
    .array(
      z.object({
        topic: z.string().trim().min(1).max(30),
        question: z.string().trim().min(1).max(120),
        pro: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(20)
    .optional(),
  guideTitle: z.string().trim().min(1).max(120),
  guideSteps: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(80),
        body: z.string().trim().min(1).max(400),
      }),
    )
    .min(1)
    .max(8),
  compactDisclaimer: z.string().trim().min(1).max(300),
});

export const cmsSeoSchema = z.object({
  title: z.string().min(1).max(60),
  description: z.string().min(1).max(160),
  ogTitle: z.string().max(60).optional(),
  ogDescription: z.string().max(160).optional(),
  // The uploader fills in a site path (/api/media/…); metadataFromSeo makes it absolute.
  ogImageUrl: z
    .string()
    .trim()
    .max(2000)
    .refine((v) => v === "" || /^(?:\/(?!\/)|https?:\/\/)\S+$/i.test(v), {
      message: "ลิงก์รูปต้องขึ้นต้นด้วย / หรือ https://",
    })
    .optional(),
});

/**
 * Links an admin types into the site. `javascript:` used to pass (React 19
 * blocks it at render, but nothing should depend on that).
 */
const siteHref = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((v) => /^(?:\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i.test(v), {
    message: "ลิงก์ต้องขึ้นต้นด้วย / หรือ https://",
  });
const webUrl = z
  .string()
  .url()
  .max(2000)
  .refine((v) => /^https?:\/\//i.test(v), { message: "ลิงก์ต้องขึ้นต้นด้วย https://" });

const cmsCtaSchema = z.object({
  text: z.string().min(1).max(80),
  href: siteHref,
});

const cmsHeroMediaRef = z
  .string()
  .max(2000)
  .refine(
    (v) =>
      v === "" ||
      v.startsWith("/") ||
      /^https?:\/\//i.test(v),
    { message: "ต้องเป็น URL หรือ path ภายในไซต์ เช่น /api/media/..." },
  )
  .optional()
  .or(z.literal(""));

export const cmsLandingHeroSchema = z
  .object({
    eyebrow: z.string().max(80),
    headline: z.string().min(1).max(120),
    subheadline: z.string().min(1).max(500),
    primaryCta: cmsCtaSchema,
    secondaryCta: cmsCtaSchema,
    imageUrl: cmsHeroMediaRef,
    backgroundType: z.enum(["none", "image", "video"]).optional().default("none"),
    backgroundImageUrl: cmsHeroMediaRef,
    backgroundVideoUrl: cmsHeroMediaRef,
    backgroundOverlay: z.number().int().min(0).max(80).optional().default(55),
  })
  .superRefine((val, ctx) => {
    const type = val.backgroundType ?? "none";
    if (type === "image") {
      const url = (val.backgroundImageUrl ?? "").trim();
      if (!url) {
        ctx.addIssue({
          code: "custom",
          path: ["backgroundImageUrl"],
          message: "เลือกพื้นหลังรูปแล้วต้องมี URL หรืออัปโหลดรูป",
        });
      }
    }
    if (type === "video") {
      const url = (val.backgroundVideoUrl ?? "").trim();
      if (!url) {
        ctx.addIssue({
          code: "custom",
          path: ["backgroundVideoUrl"],
          message: "เลือกพื้นหลังวิดีโอแล้วต้องมี URL ไฟล์ mp4/webm",
        });
        return;
      }
      if (isPageEmbedVideoUrl(url) || !isDirectVideoFileUrl(url)) {
        ctx.addIssue({
          code: "custom",
          path: ["backgroundVideoUrl"],
          message:
            "ต้องเป็นลิงก์ไฟล์ .mp4 / .webm โดยตรง — ไม่รองรับ YouTube/Vimeo",
        });
      }
    }
  });

export const cmsLandingFeaturesSchema = z.object({
  title: z.string().min(1).max(120),
  subtitle: z.string().max(300).optional(),
  items: z
    .array(
      z.object({
        icon: z.string().max(40),
        title: z.string().min(1).max(120),
        description: z.string().min(1).max(400),
      }),
    )
    .min(1)
    .max(12),
});

export const cmsLandingHowItWorksSchema = z.object({
  title: z.string().min(1).max(120),
  subtitle: z.string().max(300).optional(),
  steps: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        description: z.string().min(1).max(400),
      }),
    )
    .min(1)
    .max(6),
});

export const cmsLandingPricingSectionSchema = z.object({
  title: z.string().min(1).max(120),
  subtitle: z.string().max(300).optional(),
  enabled: z.boolean(),
});

export const cmsLandingTestimonialsSchema = z.object({
  title: z.string().min(1).max(120),
  subtitle: z.string().max(300).optional(),
  enabled: z.boolean(),
  items: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        quote: z.string().min(1).max(500),
        stars: z.number().int().min(1).max(5),
      }),
    )
    .max(12),
});

export const cmsSiteFooterSchema = z.object({
  brandBlurb: z.string().min(1).max(400),
  copyright: z.string().min(1).max(200),
  links: z
    .array(
      z.object({
        label: z.string().min(1).max(80),
        href: siteHref,
      }),
    )
    .max(20),
  socialLinks: z
    .array(
      z.object({
        label: z.string().min(1).max(80),
        href: webUrl,
      }),
    )
    .max(10),
});

const hexColor = z
  .string()
  .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "ต้องเป็นสี hex เช่น #c9a24b");

/** Absolute http(s) URL or same-origin path like /api/media/:id */
const cmsImageRef = z
  .string()
  .max(2000)
  .refine(
    (v) =>
      v === "" ||
      v.startsWith("/") ||
      /^https?:\/\//i.test(v),
    { message: "ต้องเป็น URL หรือ path ภายในไซต์ เช่น /api/media/..." },
  )
  .optional()
  .or(z.literal(""))
  .nullable();

export const cmsSiteThemeSchema = z.object({
  enabled: z.boolean(),
  primary: hexColor,
  secondary: hexColor,
  backgroundDark: hexColor,
  backgroundLight: hexColor,
  /** Brand mark URL or /api/media/:id. Null/empty = use /logo.png */
  markUrl: cmsImageRef,
  /** Wordmark URL or /api/media/:id. Null/empty = use /wordmark.png */
  wordmarkUrl: cmsImageRef,
});

export const settingUpdateSchema = z.object({
  value: z.unknown(),
});

export const contentDraftSchema = z.object({
  value: z.unknown(),
});

export const revisionRestoreSchema = z.object({
  mode: z.enum(["draft", "publish"]).default("draft"),
});

export const announcementSchema = z.object({
  title: z.string().min(1).max(120),
  message: z.string().min(1).max(500),
  tone: z.enum(["INFO", "WARNING", "PROMO", "DANGER"]).default("INFO"),
  enabled: z.boolean().default(false),
  linkUrl: z.union([siteHref, z.literal("")]).optional().nullable(),
  linkLabel: z.string().max(80).optional().nullable(),
  startsAt: z.coerce.date().nullish(),
  endsAt: z.coerce.date().nullish(),
  sortOrder: z.number().int().default(0),
});

export const faqItemSchema = z.object({
  question: z.string().min(1).max(300),
  answer: z.string().min(1).max(5000),
  category: z.string().max(40).default("general"),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

export const astrologyStandardTermSchema = z.object({
  matchKey: z.string().min(1).max(80),
  term: z.string().min(1).max(80),
  group: z.enum(["มาตรฐานดาว", "เกณฑ์ประกอบ"]),
  meaning: z.string().min(1).max(2000),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

export const submitPaymentSchema = z.object({
  amount: z.number().int().positive(),
  transferredAt: z.coerce.date(),
  /** Target package code (PRO, CREDIT_TOPUP, …). */
  packageCode: z.string().min(1).max(40).optional(),
  /** Private blob pathname from POST /api/payments/proof (preferred). */
  proofPath: z
    .string()
    .min(8)
    .max(300)
    .regex(/^payment-slips\//, "proofPath ต้องขึ้นต้นด้วย payment-slips/"),
});

export const paymentListQuerySchema = listQuerySchema.extend({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  sort: z.enum(["createdAt", "transferredAt", "name", "packageCode", "amount", "status"]).default("createdAt"),
  direction: z.enum(["asc", "desc"]).default("desc"),
  packageCode: z.string().trim().min(1).max(100).optional(),
});

const historyDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => displayDayToIso(isoDayDisplay(value)) === value, "กรุณาระบุวันที่ให้ถูกต้อง");
export const paymentHistoryQuerySchema = listQuerySchema.extend({
  status: z.enum(["APPROVED", "REJECTED"]).optional(),
  reviewerId: z.string().trim().min(1).max(100).optional(),
  from: historyDay.optional(),
  to: historyDay.optional(),
}).refine(q => !q.from || !q.to || q.from <= q.to, "วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด");

export const paymentReviewSchema = z
  .object({
    status: z.enum(["APPROVED", "REJECTED"]),
    note: z.string().trim().max(300).optional(),
    packageCode: z.string().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status === "REJECTED" && !value.note) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "กรุณาระบุเหตุผลก่อนปฏิเสธสลิป",
      });
    }
  });

export const categoryCreateSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9-]+$/, "slug ต้องเป็นตัวพิมพ์เล็ก ตัวเลข หรือขีดกลางเท่านั้น"),
  nameTh: z.string().min(1).max(120),
  nameEn: z.string().max(120).optional(),
  description: z.string().max(500).optional(),
  icon: z.string().max(500).nullish(),
  accessLevel: z.enum(["FREE", "PRO"]).default("FREE"),
  creditCost: z.number().int().min(0).default(1),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  suggestedQuestions: z.array(z.string().min(1).max(200)).max(10).optional(),
  promptTemplateId: z.string().nullish(),
});

export const categoryUpdateSchema = partialNoDefaults(categoryCreateSchema);

export const packageCreateSchema = z.object({
  code: z.string().min(1).max(40),
  name: z.string().min(1).max(80),
  type: z.enum(["FREE", "PRO"]).default("FREE"),
  price: z.number().int().min(0).default(0),
  billingLabel: z.string().max(60).optional(),
  creditQuota: z.number().int().min(0).default(0),
  usageBudgetUnits: z.number().int().min(0).max(2_000_000_000).default(0),
  dailyLimit: z.number().int().min(0).nullish(),
  monthlyLimit: z.number().int().min(0).nullish(),
  enabled: z.boolean().default(true),
  description: z.string().max(500).optional(),
  features: z.array(z.string().min(1).max(200)).default([]),
  upgradeSteps: z.array(z.string().min(1).max(300)).default([]),
  creditOnly: z.boolean().default(false),
  questionPack: z.boolean().default(false),
  expiryMode: z.enum(["DEFAULT", "NONE", "DAYS", "DATE"]).default("DEFAULT"),
  expiryDays: z.number().int().min(1).max(3650).nullish(),
  expiresOn: z.coerce.date().nullish(),
});

export const packExpiryRuleSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("NONE") }),
  z.object({ mode: z.literal("DAYS"), days: z.number().int().min(1).max(3650) }),
  z.object({ mode: z.literal("DATE"), date: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "วันที่ไม่ถูกต้อง") }),
]);

export const packageUpdateSchema = partialNoDefaults(packageCreateSchema);

export const promptCreateSchema = z.object({
  code: z
    .string()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9_-]+$/, "code ต้องเป็นตัวพิมพ์เล็ก ตัวเลข _ หรือ - เท่านั้น"),
  name: z.string().min(1).max(120),
  type: z.enum(["SYSTEM", "PERSONA", "CATEGORY", "FORMAT"]),
  content: z.string().min(1).max(20_000),
  enabled: z.boolean().default(true),
});

export const promptUpdateSchema = partialNoDefaults(promptCreateSchema.omit({ code: true }));

const aiSecretReferenceSchema = z
  .string()
  .min(1)
  .max(120)
  .nullish()
  .refine((v) => v == null || v === "" || isAllowedAiSecretRef(v), {
    message: "secretReference ต้องเป็น GEMINI_API_KEY หรือ OPENAI_API_KEY เท่านั้น",
  });

const aiBaseUrlSchema = z
  .string()
  .max(300)
  .nullish()
  .transform((v, ctx) => {
    // Preserve an omitted PATCH field. Converting undefined to null here would
    // silently clear a saved custom endpoint on unrelated updates (e.g. toggle).
    if (v === undefined) return undefined;
    if (v === null || v === "") return null;
    try {
      return assertSafeOpenAiBaseUrl(v);
    } catch (err) {
      ctx.addIssue({
        code: "custom",
        message: err instanceof Error ? err.message : "Base URL ไม่ถูกต้อง",
      });
      return z.NEVER;
    }
  });

export const aiConfigCreateSchema = z
  .object({
    provider: z.enum(["GEMINI", "OPENAI"]).default("GEMINI"),
    modelId: z.string().min(1).max(120),
    displayName: z.string().min(1).max(120),
    baseUrl: aiBaseUrlSchema,
    // Legacy env fallback — optional; create path requires apiKey instead.
    secretReference: aiSecretReferenceSchema,
    // Write-only plaintext API key — encrypted before persistence, never returned.
    apiKey: z.string().min(1).max(500),
    enabled: z.boolean().default(true),
    temperature: z.number().min(0).max(2).default(0.7),
    maxOutputTokens: z.number().int().min(64).max(32_768).default(2048),
    timeoutMs: z.number().int().min(1000).max(120_000).default(30_000),
    fallbackConfigId: z.string().nullish(),
    role: z.enum(["DETAILED", "BRIEF", "BACKUP"]).nullish(),
    planScope: z.enum(["FREE", "PRO", "ALL"]).default("ALL"),
    categoryId: z.string().nullish(),
    promptTemplateId: z.string().nullish(),
    versionLabel: z.string().max(60).optional(),
    notes: z.string().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.provider === "GEMINI" && data.baseUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["baseUrl"],
        message: "Base URL ใช้ได้เฉพาะ OpenAI-compatible",
      });
    }
  });

export const aiConfigUpdateSchema = z
  .object({
    provider: z.enum(["GEMINI", "OPENAI"]).optional(),
    modelId: z.string().min(1).max(120).optional(),
    displayName: z.string().min(1).max(120).optional(),
    baseUrl: aiBaseUrlSchema,
    secretReference: aiSecretReferenceSchema,
    apiKey: z.string().min(1).max(500).optional(),
    enabled: z.boolean().optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxOutputTokens: z.number().int().min(64).max(32_768).optional(),
    timeoutMs: z.number().int().min(1000).max(120_000).optional(),
    fallbackConfigId: z.string().nullish(),
    role: z.enum(["DETAILED", "BRIEF", "BACKUP"]).nullish(),
    planScope: z.enum(["FREE", "PRO", "ALL"]).optional(),
    categoryId: z.string().nullish(),
    promptTemplateId: z.string().nullish(),
    versionLabel: z.string().max(60).optional(),
    notes: z.string().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.provider === "GEMINI" && data.baseUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["baseUrl"],
        message: "Base URL ใช้ได้เฉพาะ OpenAI-compatible",
      });
    }
  });

/** Test a raw API key before saving (does not persist). */
export const aiConfigTestKeySchema = z
  .object({
    provider: z.enum(["GEMINI", "OPENAI"]),
    modelId: z.string().min(1).max(120),
    baseUrl: aiBaseUrlSchema,
    apiKey: z.string().min(1).max(500),
  })
  .superRefine((data, ctx) => {
    if (data.provider === "GEMINI" && data.baseUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["baseUrl"],
        message: "Base URL ใช้ได้เฉพาะ OpenAI-compatible",
      });
    }
  });

/** List model IDs visible to a raw key before saving it. */
export const aiConfigDiscoverModelsSchema = z
  .object({
    action: z.literal("discover"),
    provider: z.enum(["GEMINI", "OPENAI"]),
    baseUrl: aiBaseUrlSchema,
    apiKey: z.string().min(1).max(500),
  })
  .superRefine((data, ctx) => {
    if (data.provider === "GEMINI" && data.baseUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["baseUrl"],
        message: "Base URL ใช้ได้เฉพาะ OpenAI-compatible",
      });
    }
  });

/** Test a saved config, optionally with a shorter timeout for health probes. */
export const aiConfigRunTestSchema = z.object({
  action: z.literal("test").optional(),
  timeoutMs: z.number().int().min(1000).max(120_000).optional(),
});

/** List model IDs using the encrypted key from an existing config. */
export const aiConfigDiscoverSavedModelsSchema = z.object({
  action: z.literal("discover"),
});

/** Manual Gemini AI Studio Prepay balance tracker (no public Google API). */
export const geminiBalanceUpdateSchema = z
  .object({
    /** Baht paid to Google — preferred; converts to USD at AI_USD_THB. */
    balanceThb: z.number().min(0).max(10_000_000).optional(),
    /** Current remaining Prepay balance from AI Studio — resets the spend window. */
    balanceUsd: z.number().min(0).max(1_000_000).optional(),
    clear: z.boolean().optional(),
    lowThresholdThb: z.number().min(0).max(10_000_000).optional(),
    lowThresholdUsd: z.number().min(0).max(100_000).optional(),
    note: z.string().max(300).nullish(),
  })
  .refine(
    (d) =>
      d.clear === true ||
      d.balanceThb !== undefined ||
      d.balanceUsd !== undefined ||
      d.lowThresholdThb !== undefined ||
      d.lowThresholdUsd !== undefined ||
      d.note !== undefined,
    { message: "ต้องระบุยอดที่เติม เกณฑ์เตือน หรือ clear" },
  );

export const knowledgeCreateSchema = z.object({
  title: z.string().min(1).max(200),
  content: z.string().min(1).max(50_000),
  categoryId: z.string().nullish(),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

export const knowledgeUpdateSchema = partialNoDefaults(knowledgeCreateSchema);
