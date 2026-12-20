import { describe, expect, it, vi } from "vitest";
vi.mock("../../db/index", () => ({ db: {} }));
vi.mock("../../db/schema", () => ({}));
import { retryDelay } from "./monitor";

describe("retryDelay", () => {
  const hour = 3600000;

  it("uses an explicit retry delay when one is provided", () => {
    expect(retryDelay("ble:test", "any error", 120000)).toBe(120000);
  });

  it("uses 15 minutes for a Bale history failure", () => {
    expect(
      retryDelay("ble:test", "دریافت تاریخچهٔ بله ناموفق بود: HTTP 503", 0),
    ).toBe(15 * 60000);
  });

  it("uses one hour for a Bale channel parser failure", () => {
    expect(
      retryDelay("ble:barchan", "ساختار صفحهٔ بله تغییر کرده است.", 0),
    ).toBe(hour);
  });

  it("uses 45 minutes for a non-channel feed", () => {
    expect(retryDelay("mehr", "دریافت ناموفق (HTTP 500)", 0)).toBe(45 * 60000);
  });
});
