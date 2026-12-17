import { describe, expect, it } from "vitest";
import { parseAiClassification, sanitizeForModel } from "./assistant";

const text = sanitizeForModel(
  "بار آهن از اصفهان به تهران، تریلی کفی 25 تن. تماس ۰۹۱۲۳۴۵۶۷۸۹",
);

describe("JarvisAI classification output validation", () => {
  it("accepts a valid class with a grounded quote", () => {
    const result = parseAiClassification(
      JSON.stringify({
        klass: "DEMAND_SHIPPER",
        confidence: 0.86,
        evidence: "بار آهن از اصفهان به تهران",
      }),
      text,
    );
    expect(result).toEqual({
      klass: "DEMAND_SHIPPER",
      confidence: 0.86,
      evidence: "بار آهن از اصفهان به تهران",
    });
  });

  it("redacts contact details before sending text to the model", () => {
    expect(text).toContain("[شماره]");
    expect(text).not.toContain("۰۹۱۲۳۴۵۶۷۸۹");
  });

  it("rejects unknown classes and out-of-range confidence", () => {
    expect(() =>
      parseAiClassification(
        JSON.stringify({
          klass: "DEMAND",
          confidence: 0.9,
          evidence: "بار آهن",
        }),
        text,
      ),
    ).toThrow();
    expect(() =>
      parseAiClassification(
        JSON.stringify({
          klass: "SUPPLY_OR_OTHER",
          confidence: 86,
          evidence: "بار آهن",
        }),
        text,
      ),
    ).toThrow();
  });

  it("rejects ungrounded evidence and invalid JSON", () => {
    expect(() =>
      parseAiClassification(
        JSON.stringify({
          klass: "DEMAND_SHIPPER",
          confidence: 0.8,
          evidence: "بار مس از شیراز",
        }),
        text,
      ),
    ).toThrow();
    expect(() => parseAiClassification("not json", text)).toThrow();
  });
});
