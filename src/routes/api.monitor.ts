import { createFileRoute } from "@tanstack/react-router";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index";
import { events, messages, sources, telegramPosts } from "../../db/schema";
import { day, isAmbiguousTelegram } from "../lib/freight";
import { channelInfo } from "../server/channels";
import {
  channelId,
  discoverChannels,
  ingest,
  InputError,
  snapshot,
  synchronize,
} from "../server/monitor";
import { detectSpam } from "../server/spam";
import { hash } from "../server/detection";
import { classifyTelegram, secondOpinion } from "../server/assistant";
import {
  classifyAll,
  detectAnomaly,
  detectIntent,
  detectLanguage,
  dailyDigest,
  trendAnalysis,
  priceIntelligence,
  executiveSummary,
  naturalLanguageQuery,
  semanticDedup,
} from "../server/ai";

const key = z.string().min(1).max(130);
const article = z.object({
  text: z.string().trim().min(1).max(5000),
  published: z.number().int().positive(),
});
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sync"), id: key.optional() }),
  z.object({
    action: z.literal("enable"),
    id: z.string().regex(/^(?:tg:[a-z0-9_]{5,32}|mehr|times)$/),
    enabled: z.boolean(),
    permission: z.boolean().optional(),
    discovered: z.boolean().optional(),
  }),
  z.object({ action: z.literal("manual"), ...article.shape }),
  z.object({
    action: z.literal("import"),
    entries: z.array(article).min(1).max(300),
    permission: z.literal(true),
  }),
  z.object({ action: z.literal("save"), id: key, saved: z.boolean() }),
  z.object({
    action: z.literal("opinion"),
    id: key,
    permission: z.literal(true),
  }),
  z.object({
    action: z.literal("classify"),
    id: key,
    permission: z.literal(true),
  }),
  z.object({
    action: z.literal("ai-enrich"),
    id: key,
    permission: z.literal(true),
  }),
  z.object({
    action: z.literal("ai-enrich-all"),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  z.object({
    action: z.literal("ai-dedup"),
    permission: z.literal(true).optional(),
  }),
  z.object({ action: z.literal("ai-digest"), source: z.string().optional() }),
  z.object({ action: z.literal("ai-trends") }),
  z.object({ action: z.literal("ai-prices") }),
  z.object({ action: z.literal("ai-summary") }),
  z.object({
    action: z.literal("ai-query"),
    question: z.string().trim().min(1).max(300),
  }),
  z.object({ action: z.literal("discover-channels") }),
  z.object({
    action: z.literal("spam-check"),
    text: z.string().trim().min(1).max(5000),
  }),
  z.object({ action: z.literal("history"), id: key }),
  z.object({
    action: z.literal("review"),
    id: key,
    verdict: z.enum(["active", "review", "closed", "other"]).nullable(),
    note: z.string().max(500),
  }),
]);
const json = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function perform(body: z.infer<typeof command>) {
  switch (body.action) {
    case "sync":
      return synchronize(body.id);
    case "enable": {
      if (channelId.test(body.id) && body.enabled && !body.permission)
        throw new InputError("مجوز پایش کانال لازم است.");
      const username = body.id.slice(3);
      const info = channelInfo(username);
      const setOnConflict: Record<string, unknown> = {
        enabled: body.enabled,
        due: 0,
      };
      if (body.discovered) setOnConflict.discovered = true;
      await db
        .insert(sources)
        .values({
          id: body.id,
          name: info?.name || "@" + username,
          enabled: body.enabled,
          section: info?.section || "",
          category: info?.category || "",
          language: info?.language || "",
          declaredType: info?.declaredType || "",
          note: info?.note || "",
          discovered: body.discovered ?? false,
        })
        .onConflictDoUpdate({
          target: sources.id,
          set: setOnConflict,
        });
      return body.enabled ? synchronize(body.id) : { disabled: true };
    }
    case "manual":
    case "import": {
      const source = body.action === "manual" ? "manual" : "file";
      const values = body.action === "manual" ? [body] : body.entries;
      const records = values.map(({ published, text }) => ({
        id: `${source}:${hash(`${published}:${text}`)}`,
        published,
        text,
        source,
        url: "",
      }));
      if (
        body.action === "manual" &&
        (body.published > Date.now() + 60000 ||
          body.published < Date.now() - 31 * day)
      )
        throw new InputError("زمان انتشار باید در ۳۱ روز اخیر باشد.");
      return { count: await ingest(records), id: records[0].id };
    }
    case "save": {
      await db
        .update(messages)
        .set({ saved: body.saved })
        .where(eq(messages.id, body.id));
      return { saved: body.saved };
    }
    case "history":
      return db
        .select()
        .from(events)
        .where(eq(events.message, body.id))
        .orderBy(desc(events.at))
        .limit(20);
    case "opinion": {
      const [row] = await db
        .select()
        .from(messages)
        .where(and(eq(messages.id, body.id), eq(messages.source, "manual")));
      if (!row)
        throw new InputError("این قابلیت فقط برای متن مستقل و مجاز است.");
      try {
        return await secondOpinion(row.text);
      } catch {
        throw new InputError(
          "نظر مستند مدل دریافت نشد. نتیجهٔ قواعد همچنان در دسترس است.",
        );
      }
    }
    case "classify": {
      const [row] = await db
        .select()
        .from(messages)
        .where(eq(messages.id, body.id));
      if (
        !row ||
        !isAmbiguousTelegram({
          source: row.source,
          status: row.verdict || row.analysis.status,
        })
      )
        throw new InputError("این قابلیت فقط برای پیام‌های مبهم تلگرام است.");
      try {
        return await classifyTelegram(row.text);
      } catch {
        throw new InputError(
          "دسته‌بندی هوش مصنوعی دریافت نشد. نتیجهٔ قواعد همچنان در دسترس است.",
        );
      }
    }
    case "ai-enrich": {
      const [row] = await db
        .select()
        .from(messages)
        .where(eq(messages.id, body.id));
      if (!row) throw new InputError("پیام پیدا نشد.");
      try {
        const [klass, intent, lang, anomaly] = await Promise.all([
          classifyAll(row.text),
          detectIntent(row.text),
          detectLanguage(row.text),
          detectAnomaly(row.text),
        ]);
        const merged = {
          ...row.analysis,
          aiLabels: klass.labels,
          aiIntent: intent.intent,
          aiIntentConfidence: intent.confidence,
          aiLanguage: lang.language,
          aiTranslation: lang.translation,
          aiAnomaly: anomaly,
          aiEnriched: true,
        };
        await db
          .update(messages)
          .set({ analysis: merged })
          .where(eq(messages.id, body.id));
        return {
          labels: klass.labels,
          intent: intent.intent,
          intentConfidence: intent.confidence,
          language: lang.language,
          translation: lang.translation,
          anomaly,
          evidence: klass.evidence,
        };
      } catch {
        throw new InputError(
          "تحلیل هوش مصنوعی دریافت نشد. نتیجهٔ قواعد همچنان در دسترس است.",
        );
      }
    }
    case "ai-enrich-all": {
      const limit = body.limit ?? 20;
      const rows = await db
        .select()
        .from(messages)
        .orderBy(desc(messages.published))
        .limit(limit);
      let enriched = 0;
      for (const row of rows) {
        if (row.analysis?.aiEnriched) continue;
        try {
          const [klass, intent, lang, anomaly] = await Promise.all([
            classifyAll(row.text),
            detectIntent(row.text),
            detectLanguage(row.text),
            detectAnomaly(row.text),
          ]);
          const merged = {
            ...row.analysis,
            aiLabels: klass.labels,
            aiIntent: intent.intent,
            aiIntentConfidence: intent.confidence,
            aiLanguage: lang.language,
            aiTranslation: lang.translation,
            aiAnomaly: anomaly,
            aiEnriched: true,
          };
          await db
            .update(messages)
            .set({ analysis: merged })
            .where(eq(messages.id, row.id));
          enriched++;
        } catch {
          // skip failures
        }
      }
      return { enriched };
    }
    case "ai-dedup": {
      const rows = await db
        .select()
        .from(messages)
        .orderBy(desc(messages.published))
        .limit(40);
      const texts = rows.map((r) => r.text);
      try {
        const groups = await semanticDedup(texts);
        return { groups, ids: rows.map((r) => r.id) };
      } catch {
        throw new InputError("حذف تکراری‌ها انجام نشد.");
      }
    }
    case "ai-digest": {
      const sourceFilter = body.source;
      const rows = await db
        .select()
        .from(messages)
        .orderBy(desc(messages.published))
        .limit(60);
      const filtered = sourceFilter
        ? rows.filter((r) => r.source === sourceFilter)
        : rows;
      try {
        return await dailyDigest(
          sourceFilter || "همهٔ منابع",
          filtered.map((r) => ({ id: r.id, text: r.text })),
        );
      } catch {
        throw new InputError("خلاصه دریافت نشد.");
      }
    }
    case "ai-trends": {
      const rows = await db
        .select()
        .from(messages)
        .orderBy(desc(messages.published))
        .limit(80);
      try {
        return {
          trends: await trendAnalysis(
            rows.map((r) => ({ id: r.id, text: r.text })),
          ),
        };
      } catch {
        throw new InputError("تحلیل روند دریافت نشد.");
      }
    }
    case "ai-prices": {
      const rows = await db
        .select()
        .from(messages)
        .orderBy(desc(messages.published))
        .limit(80);
      try {
        return await priceIntelligence(
          rows.map((r) => ({ id: r.id, text: r.text })),
        );
      } catch {
        throw new InputError("نرخ‌ها دریافت نشدند.");
      }
    }
    case "ai-summary": {
      const rows = await db
        .select()
        .from(messages)
        .orderBy(desc(messages.published))
        .limit(80);
      const srcs = await db.select().from(sources);
      try {
        return await executiveSummary(
          rows.map((r) => ({ id: r.id, text: r.text })),
          srcs.map((s) => s.name),
        );
      } catch {
        throw new InputError("خلاصهٔ اجرایی دریافت نشد.");
      }
    }
    case "ai-query": {
      const rows = await db
        .select()
        .from(messages)
        .orderBy(desc(messages.published))
        .limit(120);
      try {
        return await naturalLanguageQuery(
          body.question,
          rows.map((r) => ({ id: r.id, text: r.text })),
        );
      } catch {
        throw new InputError("پاسخ دریافت نشد.");
      }
    }
    case "discover-channels": {
      const snap = await snapshot();
      const known = snap.sources.map((s) => s.id.replace(/^tg:/, ""));
      const texts = snap.items.map((i) => i.text);
      const posts = await db.select().from(telegramPosts);
      return {
        candidates: discoverChannels(
          [...texts, ...posts.map((p) => p.text)],
          known,
        ),
      };
    }
    case "spam-check": {
      return detectSpam(body.text);
    }
    case "review": {
      const [row] = await db
        .select()
        .from(messages)
        .where(eq(messages.id, body.id));
      if (!row || row.analysis.status === "signal")
        throw new InputError("این مورد قابل بررسی نیست.");
      const now = Date.now();
      if (
        body.verdict === "active" &&
        (row.analysis.scope === "unknown" ||
          (row.analysis.hardDeadline && row.analysis.expires <= now))
      )
        throw new InputError(
          "مسیر ناقص یا مهلت قطعی گذشته است. درخواست اصلاح‌شده را جداگانه ثبت کنید.",
        );
      await db.transaction(async (transaction) => {
        await transaction
          .update(messages)
          .set({ verdict: body.verdict, note: body.note, reviewed: now })
          .where(eq(messages.id, body.id));
        await transaction.insert(events).values({
          message: body.id,
          at: now,
          action: body.verdict || "reset",
          detail: body.note,
        });
      });
      return { updated: true };
    }
  }
}

export const Route = createFileRoute("/api/monitor")({
  server: {
    handlers: {
      GET: async () => {
        try {
          return json(await snapshot());
        } catch {
          return json({ error: "اتصال به پایگاه داده برقرار نشد." }, 503);
        }
      },
      POST: async ({ request }) => {
        if (
          request.headers.get("x-kashf") !== "monitor" ||
          request.headers.get("sec-fetch-site") === "cross-site"
        )
          return json({ error: "درخواست غیرمجاز است." }, 403);
        const input = command.safeParse(await request.json().catch(() => null));
        if (!input.success)
          return json({ error: "دادهٔ ورودی معتبر نیست." }, 400);
        try {
          return json(await perform(input.data));
        } catch (error) {
          return error instanceof InputError
            ? json({ error: error.message }, 400)
            : json({ error: "عملیات انجام نشد. دوباره تلاش کنید." }, 503);
        }
      },
    },
  },
});
