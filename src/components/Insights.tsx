import { useState } from "react";
import { Sparkles, RefreshCw } from "lucide-react";
import { fa } from "../lib/freight";
import { request } from "./Dialogs";

type Digest = { summary: string; highlights: string[] };
type Trend = { route: string; direction: string; note: string };
type Price = { route: string; price: string; currency: string; unit: string };
type PriceResult = { rates: Price[]; summary: string };
type Exec = { summary: string; keyPoints: string[] };
type Query = { answer: string; relevantIds: string[] };
type Dedup = {
  groups: { representative: number; members: number[] }[];
  ids: string[];
};

export function Insights() {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [digest, setDigest] = useState<Digest | null>(null);
  const [trends, setTrends] = useState<Trend[]>([]);
  const [prices, setPrices] = useState<PriceResult | null>(null);
  const [exec, setExec] = useState<Exec | null>(null);
  const [query, setQuery] = useState("");
  const [queryResult, setQueryResult] = useState<Query | null>(null);
  const [dedup, setDedup] = useState<Dedup | null>(null);
  const [enriched, setEnriched] = useState<number | null>(null);

  async function run(key: string, task: () => Promise<void>) {
    setBusy(key);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="stack">
      <h2>بینش هوش مصنوعی</h2>
      <p className="notice">
        همهٔ تحلیل‌ها با JarvisAI روی نسخهٔ پالایش‌شدهٔ پیام‌ها انجام می‌شود.
      </p>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}

      <div className="toolbar">
        <button
          className="outline"
          disabled={busy !== ""}
          onClick={() =>
            run("enrich", async () => {
              const r = await request<{ enriched: number }>({
                action: "ai-enrich-all",
                limit: 20,
              });
              setEnriched(r.enriched);
            })
          }
        >
          <RefreshCw className={busy === "enrich" ? "spin" : ""} />
          {busy === "enrich" ? "در حال غنی‌سازی…" : "غنی‌سازی ۲۰ پیام اخیر"}
        </button>
        {enriched !== null && <span>{fa(enriched)} پیام غنی شد.</span>}
      </div>

      <section className="stack">
        <div className="toolbar">
          <h3>خلاصهٔ روزانه</h3>
          <button
            className="outline"
            disabled={busy !== ""}
            onClick={() =>
              run("digest", async () => {
                setDigest(await request<Digest>({ action: "ai-digest" }));
              })
            }
          >
            <Sparkles /> {busy === "digest" ? "…" : "دریافت"}
          </button>
        </div>
        {digest && (
          <>
            <p>{digest.summary}</p>
            <ul>
              {digest.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="stack">
        <div className="toolbar">
          <h3>تحلیل روند تقاضا</h3>
          <button
            className="outline"
            disabled={busy !== ""}
            onClick={() =>
              run("trends", async () => {
                const r = await request<{ trends: Trend[] }>({
                  action: "ai-trends",
                });
                setTrends(r.trends);
              })
            }
          >
            <Sparkles /> {busy === "trends" ? "…" : "دریافت"}
          </button>
        </div>
        {trends.length > 0 && (
          <ul>
            {trends.map((t, i) => (
              <li key={i}>
                {t.route} —{" "}
                {t.direction === "up"
                  ? "افزایش"
                  : t.direction === "down"
                    ? "کاهش"
                    : "پایدار"}
                : {t.note}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="stack">
        <div className="toolbar">
          <h3>نرخ کرایه (price intelligence)</h3>
          <button
            className="outline"
            disabled={busy !== ""}
            onClick={() =>
              run("prices", async () => {
                setPrices(await request<PriceResult>({ action: "ai-prices" }));
              })
            }
          >
            <Sparkles /> {busy === "prices" ? "…" : "دریافت"}
          </button>
        </div>
        {prices && (
          <>
            <p>{prices.summary}</p>
            <table>
              <tbody>
                {prices.rates.map((r, i) => (
                  <tr key={i}>
                    <td>{r.route}</td>
                    <td>
                      {r.price} {r.currency} / {r.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="stack">
        <div className="toolbar">
          <h3>خلاصهٔ اجرایی</h3>
          <button
            className="outline"
            disabled={busy !== ""}
            onClick={() =>
              run("summary", async () => {
                setExec(await request<Exec>({ action: "ai-summary" }));
              })
            }
          >
            <Sparkles /> {busy === "summary" ? "…" : "دریافت"}
          </button>
        </div>
        {exec && (
          <>
            <p>{exec.summary}</p>
            <ul>
              {exec.keyPoints.map((k, i) => (
                <li key={i}>{k}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="stack">
        <div className="toolbar">
          <h3>پرسش به زبان طبیعی</h3>
        </div>
        <div className="toolbar">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="مثال: تقاضاهای فعال تهران-بغداد این هفته"
            style={{ flex: 1 }}
          />
          <button
            className="primary"
            disabled={busy !== "" || !query.trim()}
            onClick={() =>
              run("query", async () => {
                setQueryResult(
                  await request<Query>({ action: "ai-query", question: query }),
                );
              })
            }
          >
            {busy === "query" ? "…" : "پرسش"}
          </button>
        </div>
        {queryResult && (
          <>
            <p>{queryResult.answer}</p>
            {queryResult.relevantIds.length > 0 && (
              <p>شناسه‌های مرتبط: {queryResult.relevantIds.join(", ")}</p>
            )}
          </>
        )}
      </section>

      <section className="stack">
        <div className="toolbar">
          <h3>حذف تکراری‌های معنایی</h3>
          <button
            className="outline"
            disabled={busy !== ""}
            onClick={() =>
              run("dedup", async () => {
                setDedup(
                  await request<Dedup>({
                    action: "ai-dedup",
                    permission: true,
                  }),
                );
              })
            }
          >
            <Sparkles /> {busy === "dedup" ? "…" : "بررسی"}
          </button>
        </div>
        {dedup && dedup.groups.length > 0 && (
          <ul>
            {dedup.groups.map((g, i) => (
              <li key={i}>
                نمایندهٔ {dedup.ids[g.representative]} — اعضاء:{" "}
                {g.members.map((m) => dedup.ids[m]).join(", ")}
              </li>
            ))}
          </ul>
        )}
        {dedup && dedup.groups.length === 0 && <p>تکراری معنایی یافت نشد.</p>}
      </section>
    </div>
  );
}
