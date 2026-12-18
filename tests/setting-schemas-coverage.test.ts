import { describe, expect, it } from "vitest";
import { CMS_DEFAULTS, CMS_KEYS } from "@/lib/cms-keys";
import { SETTING_VALUE_SCHEMA_BY_KEY } from "@/lib/setting-schemas";

describe("admin settings save schemas", () => {
  // chat_ui had an editor but no schema, so every save failed with "Unknown setting key".
  it.each(Object.values(CMS_KEYS))("%s can be saved with its default value", (key) => {
    const schema = SETTING_VALUE_SCHEMA_BY_KEY[key];
    expect(schema, `no save schema for ${key}`).toBeDefined();
    expect(schema.safeParse(CMS_DEFAULTS[key]).success).toBe(true);
  });
});
