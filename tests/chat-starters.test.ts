import { describe, expect, it } from "vitest";
import { starterCards } from "@/components/app/chat/empty-state";
import { CMS_DEFAULTS, CMS_KEYS, withChatUiDefaults } from "@/lib/cms-keys";
import { cmsChatUiSchema } from "@/lib/admin-schemas";

describe("chat starter cards", () => {
  it("keeps the cards users saw before they became editable", () => {
    expect(starterCards("FREE").map((c) => c.question)).toEqual([
      "เดือนนี้วันไหนดีที่สุดสำหรับเซ็นสัญญา",
      "เดือนหน้าเรื่องงานมีเกณฑ์เลื่อนตำแหน่งไหม",
      "นิสัยและจุดแข็งของฉันจากดวงกำเนิด",
      "สัปดาห์หน้าวันไหนเหมาะสัมภาษณ์งาน",
    ]);
    expect(starterCards("PRO").map((c) => c.topic)).toEqual(["หาวันดี", "การงาน", "การเงิน", "ความรัก"]);
  });

  it("uses the admin's list, one per topic first", () => {
    const cards = starterCards("FREE", [
      { topic: "A", question: "a1" },
      { topic: "A", question: "a2" },
      { topic: "B", question: "b1", pro: true },
      { topic: "C", question: "c1" },
    ]);
    expect(cards.map((c) => c.question)).toEqual(["a1", "c1", "a2"]);
  });

  it("fills a chat_ui row saved before the welcome fields existed", () => {
    const old = { guideTitle: "g", guideSteps: [{ title: "t", body: "b" }], compactDisclaimer: "d" };
    const v = withChatUiDefaults(old);
    expect(v.welcomeTitle).toBe("ถามดวงได้เลย");
    expect(v.starters.length).toBeGreaterThan(3);
    expect(v.guideTitle).toBe("g");
    expect(cmsChatUiSchema.safeParse(old).success).toBe(true);
    expect(cmsChatUiSchema.safeParse(CMS_DEFAULTS[CMS_KEYS.chatUi]).success).toBe(true);
  });
});
