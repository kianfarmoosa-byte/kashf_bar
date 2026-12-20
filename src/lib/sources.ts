// Shared source and alert types. Keeping them out of freight.ts lets the server
// monitor import them without depending on the freight helpers, and keeps
// freight.ts free of server-side imports.
export const hour = 3600000;
export const day = 24 * hour;
const HOUR = hour;

export type Source = {
  id: string;
  name: string;
  enabled: boolean;
  checked: number | null;
  error: string;
  count: number;
  section?: string;
  category?: string;
  language?: string;
  declaredType?: string;
  note?: string;
  subscribers?: number | null;
  hiMark?: number | null;
  loMark?: number | null;
  backfillDone?: boolean;
  posts?: number;
  demand?: number;
  lastPost?: number | null;
  reliability?: number | null;
  spamCount?: number;
  discovered?: boolean;
};

export type SourceAlert = {
  id: string;
  name: string;
  kind: "error" | "stale";
  message: string;
};

export function monitorRunHealthAlert(
  lastRun: number | null,
  now: number,
): SourceAlert | null {
  if (lastRun === null || now - lastRun > 15 * 60000) {
    return {
      id: "monitor-run",
      name: "پایش",
      kind: "stale",
      message:
        lastRun === null
          ? "پایش هنوز اجرا نشده است."
          : `پایش متوقف شده است؛ آخرین اجرا ${Math.round(
              (now - lastRun) / 60000,
            )} دقیقه پیش بود.`,
    };
  }
  return null;
}

export function extractionAlerts(list: Source[], now: number) {
  const staleAfter = 2 * HOUR;
  const alerts: SourceAlert[] = [];
  for (const source of list) {
    if (!source.enabled) continue;
    if (source.error) {
      alerts.push({
        id: source.id,
        name: source.name,
        kind: "error",
        message: source.error,
      });
      continue;
    }
    if (
      source.checked !== null &&
      source.checked !== undefined &&
      now - source.checked > staleAfter
    ) {
      const minutes = Math.round((now - source.checked) / 60000);
      alerts.push({
        id: source.id,
        name: source.name,
        kind: "stale",
        message: `استخراج متوقف شده است؛ آخرین بررسی ${minutes} دقیقه پیش بود.`,
      });
    }
  }
  return alerts;
}
