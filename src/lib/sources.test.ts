import { describe, expect, it } from "vitest";
import {
  extractionAlerts,
  monitorRunHealthAlert,
  type Source,
} from "./sources";

function source(overrides: Partial<Source> = {}): Source {
  return {
    id: "src",
    name: "منبع تست",
    enabled: true,
    checked: Date.now(),
    error: "",
    count: 0,
    ...overrides,
  };
}

describe("monitorRunHealthAlert", () => {
  const now = 1_700_000_000_000;

  it("returns null when the monitor ran recently", () => {
    expect(monitorRunHealthAlert(now - 5 * 60 * 1000, now)).toBeNull();
  });

  it("returns a stale alert when the monitor has not run", () => {
    const alert = monitorRunHealthAlert(null, now);
    expect(alert?.kind).toBe("stale");
    expect(alert?.id).toBe("monitor-run");
    expect(alert?.message).toContain("هنوز");
  });

  it("returns a stale alert when the last run is too old", () => {
    const alert = monitorRunHealthAlert(now - 20 * 60 * 1000, now);
    expect(alert?.kind).toBe("stale");
    expect(alert?.message).toContain("20 دقیقه");
  });
});

describe("extractionAlerts", () => {
  const now = 1_700_000_000_000;

  it("reports an enabled source with an error", () => {
    const alerts = extractionAlerts(
      [source({ error: "ساختار صفحهٔ بله تغییر کرده است." })],
      now,
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: "src",
      kind: "error",
      message: "ساختار صفحهٔ بله تغییر کرده است.",
    });
  });

  it("reports an enabled source that has not been checked for two hours", () => {
    const alerts = extractionAlerts(
      [source({ checked: now - 3 * 60 * 60 * 1000 })],
      now,
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0].kind).toBe("stale");
    expect(alerts[0].message).toContain("180 دقیقه");
  });

  it("ignores disabled sources even when they have an error", () => {
    const alerts = extractionAlerts(
      [source({ enabled: false, error: "خطا" })],
      now,
    );
    expect(alerts).toEqual([]);
  });

  it("ignores healthy sources", () => {
    const alerts = extractionAlerts(
      [source({ checked: now - 5 * 60 * 1000 })],
      now,
    );
    expect(alerts).toEqual([]);
  });
});
