import { describe, expect, it } from "vitest";
import { edgeBucket } from "@/server/admin/feedback-quality-service";

const natal = (extra: object) => ({ natal: { lagna: "พิจิก", birthDisplay: null, source: null, planets: [], ...extra } });

describe("feedback by lagna edge", () => {
  it("sorts a verdict by what the reading knew about the lagna", () => {
    expect(edgeBucket(null)).toBe("no-data");
    // Traces from before the field existed cannot say.
    expect(edgeBucket(natal({}))).toBe("no-data");
    expect(edgeBucket(natal({ birthTimeKnown: false, lagnaEdge: null }))).toBe("unknown-time");
    expect(edgeBucket(natal({ birthTimeKnown: true, lagnaEdge: null }))).toBe("clear");
    expect(edgeBucket(natal({ birthTimeKnown: true, lagnaEdge: { minutes: 8, sign: "ธนู", earlier: false } }))).toBe("near");
  });
});
