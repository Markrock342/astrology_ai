import { describe, expect, it } from "vitest";
import { questionsToUnits, remainingUsageState, thbToUnits, unitsToQuestions, unitsToThb } from "@/lib/usage-budget-display";

// The package form now reads in questions and baht; units are derived.
describe("package budget in words", () => {
  it("reads the current budgets", () => {
    expect(Math.round(unitsToThb(27_778))).toBe(1);
    expect(Math.round(unitsToThb(1_111_111))).toBe(40);
    expect(unitsToQuestions(27_778)).toBeLessThanOrEqual(2);
  });

  it("round-trips questions and baht to units", () => {
    expect(unitsToQuestions(questionsToUnits(8))).toBe(8);
    expect(thbToUnits(5)).toBe(138_889);
  });
});

// 9 Oct 2026: one answer = one question (15,000 units).
describe("questions are whole", () => {
  it("counts a pack exactly and rounds an older remainder up", () => {
    expect(questionsToUnits(40)).toBe(600_000);
    expect(unitsToQuestions(600_000)).toBe(40);
    expect(unitsToQuestions(1)).toBe(1);
    expect(unitsToQuestions(0)).toBe(0);
    expect(unitsToQuestions(-5)).toBe(0);
  });
});

describe("remainingUsageState", () => {
  // 22 Dec 2026: a customer with 20 bought questions saw "usage หมดแล้ว" and a
  // locked box — their package round had ended, so the percentage read 0.
  it("never calls bought questions exhausted because the percentage is 0", () => {
    expect(remainingUsageState(0, 20)).toEqual({ exhausted: false, low: false });
    expect(remainingUsageState(0, 2)).toEqual({ exhausted: false, low: true });
  });

  it("is exhausted at zero questions, whatever the percentage says", () => {
    expect(remainingUsageState(50, 0)).toEqual({ exhausted: true, low: true });
  });

  it("falls back to the percentage, and says nothing while both are unknown", () => {
    expect(remainingUsageState(0, undefined).exhausted).toBe(true);
    expect(remainingUsageState(50, null)).toEqual({ exhausted: false, low: false });
    expect(remainingUsageState(undefined, undefined)).toEqual({ exhausted: false, low: false });
  });
});
