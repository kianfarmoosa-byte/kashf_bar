import { createFileRoute } from "@tanstack/react-router";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index";
import { events, messages, sources } from "../../db/schema";
import { day, isAmbiguousTelegram } from "../lib/freight";
import { channelInfo } from "../server/channels";
import {
  channelId,
  ingest,
  InputError,
  snapshot,
  synchronize,
} from "../server/monitor";
import { hash } from "../server/detection";
import { classifyTelegram, secondOpinion } from "../server/assistant";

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
        })
        .onConflictDoUpdate({
          target: sources.id,
          set: { enabled: body.enabled, due: 0 },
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
