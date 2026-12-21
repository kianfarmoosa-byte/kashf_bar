import { and, asc, desc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { load } from "cheerio";
import { db } from "../../db/index";
import { events, messages, sources, telegramPosts } from "../../db/schema";
import {
  day,
  extractionAlerts,
  hour,
  monitorRunHealthAlert,
  type Source,
} from "../lib/sources";
import { catalog, channelInfo } from "./channels";
import { classifyRules } from "./classifier";
import { detectSpam } from "./spam";
export { detectSpam, isBotUsername, spamScore } from "./spam";
export { discoverChannels, discoverFromPosts } from "./discovery";
import { detectLanguage } from "./ai";
import { backupData, restoreData } from "./backup";
import { collectWebEntries } from "./web";
import { analyze, consolidate, hash } from "./detection";
import {
  noPreviewReason,
  parsePreview,
  type ParsedPreview,
  type PreviewInfo,
  type TelegramPost,
} from "./telegram";
import {
  advanceBaleCursor,
  applyBaleHistoryPage,
  BaleError,
  baleCatalog,
  baleIssueMessage,
  fetchBaleHistory,
  fetchBalePreview,
} from "./bale";
import { eitaaCatalog, fetchEitaaPage } from "./eitaa";

const feeds: Record<string, string> = {
  mehr: "https://www.mehrnews.com/rss/tp/25",
  times: "https://www.tehrantimes.com/rss/tp/697",
};
export const channelId = /^tg:[a-z0-9_]{5,32}$/;
export const baleId = /^ble:[a-z0-9_]{5,32}$/;
export const eitaaId = /^ei:[a-z0-9_]{3,32}$/;
const isChannelSource = (id: string) =>
  channelId.test(id) || baleId.test(id) || eitaaId.test(id);

export function retryDelay(sourceId: string, error: string, retryAfter = 0) {
  if (retryAfter > 0) return retryAfter;
  if (error.startsWith("دریافت تاریخچهٔ بله")) return 15 * 60000;
  return isChannelSource(sourceId) ? hour : 45 * 60000;
}

export async function validateSource(id: string) {
  if (eitaaId.test(id)) {
    const username = id.slice(3);
    let preview;
    try {
      preview = await fetchEitaaPage(username);
    } catch (failure) {
      throw new InputError(
        failure instanceof Error
          ? failure.message
          : "پیش‌نمایش عمومی این کانال یا گروه ایتا در دسترس نیست.",
      );
    }
    if (!preview.info && !preview.posts.length)
      throw new InputError(
        "پیش‌نمایش عمومی این کانال یا گروه ایتا در دسترس نیست.",
      );
    return;
  }
  if (baleId.test(id)) {
    const username = id.slice(4);
    let preview;
    try {
      preview = await fetchBalePreview(username);
    } catch (failure) {
      throw new InputError(
        failure instanceof BaleError
          ? failure.message
          : "پیش‌نمایش عمومی این کانال یا گروه بله در دسترس نیست.",
      );
    }
    if (preview.issue) throw new InputError(baleIssueMessage(preview.issue));
    if (!preview.info && !preview.posts.length)
      throw new InputError(
        "پیش‌نمایش عمومی این کانال یا گروه بله در دسترس نیست.",
      );
    return;
  }
  if (channelId.test(id)) {
    const username = id.slice(3);
    const html = await fetchPage(
      `https://t.me/s/${encodeURIComponent(username)}`,
    );
    const parsed = parsePreview(html, username);
    if (!parsed.info.title && !parsed.posts.length)
      throw new InputError("کانال تلگرام پیدا نشد یا عمومی نیست.");
  }
}

export function computeReliability(
  source: Source,
  posts: number,
  demand: number,
  spam: number,
): number {
  let score = 50;
  if (posts > 0) score += (demand / posts) * 30;
  score -= (spam / Math.max(posts, 1)) * 20;
  if (source.error) score -= 15;
  if (source.subscribers) {
    score += Math.min(10, Math.log10(source.subscribers + 1) * 2);
  }
  if (posts === 0 && source.checked) score -= 10;
  return Math.max(0, Math.min(100, Math.round(score)));
}
export class InputError extends Error {}
export type Entry = {
  source: string;
  id: string;
  url: string;
  published: number;
  text: string;
};

// Telegram web collector settings, adapted from kashfe_bar/freightmvp/telegram.py for a
// scheduled server job: small page budgets per run, resumable cursors in the sources row.
const RETENTION_DAYS = 31;
const UPDATE_MAX_PAGES = 2;
const BACKFILL_MAX_PAGES = 1;
const PAGE_TIMEOUT_MS = 15000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 SmartFreightDiscovery/1.0";

let ready: Promise<void> | null = null;
let startedSync = false;

async function setup() {
  const existing = await db.select({ id: sources.id }).from(sources);
  const have = new Set(existing.map((row) => row.id));
  const base = [
    { id: "mehr", name: "خبرگزاری مهر • اقتصاد", enabled: true },
    { id: "times", name: "تهران تایمز • اقتصاد", enabled: true },
    { id: "web", name: "وب: جستجوی Tavily و Firecrawl", enabled: false },
  ].filter((row) => !have.has(row.id));
  if (base.length) await db.insert(sources).values(base).onConflictDoNothing();
  const channels = catalog
    .filter((channel) => !have.has(`tg:${channel.username}`))
    .map((channel) => ({
      id: `tg:${channel.username}`,
      name: channel.name,
      enabled: false,
      due: 0,
      section: channel.section,
      category: channel.category,
      language: channel.language,
      declaredType: channel.declaredType,
      note: channel.note,
    }));
  for (let start = 0; start < channels.length; start += 60) {
    await db
      .insert(sources)
      .values(channels.slice(start, start + 60))
      .onConflictDoNothing();
  }
  const baleChannels = baleCatalog
    .filter((channel) => !have.has(`ble:${channel.username}`))
    .map((channel) => ({
      id: `ble:${channel.username}`,
      name: channel.name,
      enabled: false,
      due: 0,
      section: channel.section,
      category: channel.category,
      language: "فارسی - ایران",
      declaredType: "کانال",
      note: "منبع بله",
    }));
  if (baleChannels.length)
    await db.insert(sources).values(baleChannels).onConflictDoNothing();
  const eitaaChannels = eitaaCatalog
    .filter((channel) => !have.has(`ei:${channel.username}`))
    .map((channel) => ({
      id: `ei:${channel.username}`,
      name: channel.name,
      enabled: false,
      due: 0,
      section: channel.section,
      category: channel.category,
      language: "فارسی - ایران",
      declaredType: channel.declaredType,
      note: "منبع ایتا",
    }));
  if (eitaaChannels.length)
    await db.insert(sources).values(eitaaChannels).onConflictDoNothing();
  // Enable Persian channels that have never been checked, so a fresh platform
  // starts collecting from them by default.
  await db
    .update(sources)
    .set({ enabled: true, due: 0 })
    .where(
      sql`${sources.checked} is null and ${sources.language} like '%فارسی%'`,
    );
  // Fill catalogue metadata for channels that were inserted by an earlier version.
  const missingMeta = await db
    .select({ id: sources.id })
    .from(sources)
    .where(and(eq(sources.section, ""), sql`${sources.id} like 'tg:%'`));
  for (const row of missingMeta) {
    const channel = channelInfo(row.id.slice(3));
    if (!channel) continue;
    await db
      .update(sources)
      .set({
        name: channel.name,
        section: channel.section,
        category: channel.category,
        language: channel.language,
        declaredType: channel.declaredType,
        note: channel.note,
      })
      .where(eq(sources.id, row.id));
  }
}

export async function initialize() {
  if (!ready) {
    ready = setup()
      .then(async () => {
        await restoreData();
      })
      .catch((error) => {
        ready = null;
        throw error;
      });
  }
  await ready;
  if (!startedSync) {
    startedSync = true;
    setTimeout(() => {
      void synchronize(undefined, true).catch(() => {});
    }, 0);
  }
}

export async function snapshot() {
  await initialize();
  const now = Date.now();
  const [list, records, lastRunRow] = await Promise.all([
    db
      .select()
      .from(sources)
      .orderBy(desc(sources.enabled), desc(sources.checked), asc(sources.name)),
    db.select().from(messages).orderBy(desc(messages.published)),
    db
      .select()
      .from(events)
      .where(eq(events.action, "synchronize"))
      .orderBy(desc(events.at))
      .limit(1),
  ]);
  const lastRun = lastRunRow[0]?.at ?? null;
  const alerts = extractionAlerts(list, now);
  const monitorAlert = monitorRunHealthAlert(lastRun, now);
  if (monitorAlert) alerts.push(monitorAlert);
  return {
    now,
    lastRun,
    sources: list,
    items: consolidate(records.slice(0, 3000), list, now),
    truncated: false,
    alerts,
  };
}

export async function ingest(entries: Entry[], news = false) {
  const now = Date.now();
  const eligible = entries.filter(
    (entry) =>
      entry.text.trim() &&
      entry.published <= now + 60000 &&
      entry.published > now - 31 * day,
  );
  const batch = [
    ...new Map(eligible.map((entry) => [entry.id, entry])).values(),
  ];
  if (!batch.length) return 0;
  const known = await db
    .select({ id: messages.id, text: messages.text })
    .from(messages)
    .where(
      inArray(
        messages.id,
        batch.map((entry) => entry.id),
      ),
    );
  const existing = new Map(known.map((entry) => [entry.id, entry.text]));
  const changed = batch
    .filter((entry) => existing.get(entry.id) !== entry.text)
    .map((entry) => ({
      ...entry,
      analysis: analyze(entry.text, entry.published, news),
    }));
  if (!changed.length) return 0;
  const fresh = changed.filter((row) => !existing.has(row.id));
  if (fresh.length)
    await db.insert(messages).values(fresh).onConflictDoNothing();
  for (const entry of changed.filter((row) => existing.has(row.id))) {
    await db.transaction(async (transaction) => {
      await transaction.insert(events).values({
        message: entry.id,
        at: now,
        action: "edit",
        detail: existing.get(entry.id)!,
      });
      await transaction
        .update(messages)
        .set({
          text: entry.text,
          analysis: entry.analysis,
          verdict: null,
          reviewed: null,
          note: "",
        })
        .where(eq(messages.id, entry.id));
    });
  }
  return changed.length;
}

function headlines(xml: string, source: string) {
  const feed = load(xml, { xml: true });
  const rows: Entry[] = [];
  if (!feed("item").length)
    throw new InputError("ساختار خوراک خبری قابل خواندن نیست.");
  feed("item").each((_, node) => {
    const entry = feed(node);
    const text = load(
      entry.find("title").text() + " — " + entry.find("description").text(),
    )
      .text()
      .trim()
      .slice(0, 1500);
    const url = entry.find("link").text().trim();
    const published = Date.parse(entry.find("pubDate").text());
    if (
      !/^https?:\/\/(?:www\.)?(?:mehrnews|tehrantimes)\.com\//i.test(url) ||
      !Number.isFinite(published)
    )
      return;
    if (
      /صادرات|ترانزیت|بارگیری|حمل.ونقل|حمل و نقل|واردات|گمرک|محموله|بندر|ناوگان|freight|export|import\b|transport|transit|logistics|cargo|shipping/i.test(
        text,
      )
    ) {
      rows.push({ source, text, published, url, id: `${source}:${hash(url)}` });
    }
  });
  return rows;
}

// ------------------------------------------------------------------ Telegram web collector
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPage(url: string) {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "en-US,en;q=0.8,fa;q=0.6",
        Accept: "text/html,application/xhtml+xml",
      },
    });
  } catch {
    throw new InputError("اتصال به تلگرام برقرار نشد. دوباره تلاش کنید.");
  }
  if (response.status === 429) {
    const retry = response.headers.get("retry-after");
    throw new InputError(
      `تلگرام محدودیت نرخ اعلام کرد${retry ? ` (${retry} ثانیه)` : ""}؛ بررسی بعدی به تعویق افتاد.`,
    );
  }
  if (response.status === 404)
    throw new InputError("کانال پیدا نشد (HTTP 404).");
  if (!response.ok)
    throw new InputError(`دریافت ناموفق (HTTP ${response.status}).`);
  const body = await response.text();
  if (body.length > 2_500_000)
    throw new InputError("اندازهٔ پاسخ بیش از حد مجاز است.");
  return body;
}

type CollectorState = { pages: number; seen: Map<number, TelegramPost> };

async function telegramPages(
  username: string,
  state: CollectorState,
  startBefore: number | null,
  limit: number,
  stop: (preview: ParsedPreview) => boolean,
) {
  let before = startBefore;
  let pages = 0;
  let last: ParsedPreview | null = null;
  while (pages < limit) {
    if (state.pages > 0) await sleep(1200 + Math.random() * 600);
    const url =
      `https://t.me/s/${username}` + (before ? `?before=${before}` : "");
    const preview = parsePreview(await fetchPage(url), username);
    state.pages++;
    pages++;
    last = preview;
    for (const post of preview.posts) state.seen.set(post.msgId, post);
    if (stop(preview) || !preview.before || !preview.posts.length) break;
    before = preview.before;
  }
  return last;
}

async function collectTelegram(source: Source) {
  const username = source.id.slice(3);
  const state: CollectorState = { pages: 0, seen: new Map() };
  const now = Date.now();
  const cutoff = new Date(now - RETENTION_DAYS * day)
    .toISOString()
    .slice(0, 10);
  let hi = source.hiMark ?? null;
  let lo = source.loMark ?? null;
  let backfillDone = Boolean(source.backfillDone);
  let info: PreviewInfo = {};
  let gap = false;
  let stopped = "";

  // First page: channel info + newest posts.
  const first = await telegramPages(username, state, null, 1, () => true);
  if (!first) throw new InputError("پاسخ تلگرام خوانده نشد.");
  const reason = noPreviewReason(first);
  if (reason) throw new InputError(reason);
  info = first.info;
  const firstIds = first.posts.map((post) => post.msgId);
  if (hi === null) {
    hi = firstIds.length ? Math.max(...firstIds) : null;
    lo = firstIds.length ? Math.min(...firstIds) : null;
    const newestDate = first.posts.length
      ? first.posts.map((post) => post.date.slice(0, 10)).sort()[0]
      : cutoff;
    backfillDone = !first.posts.length || !lo || lo <= 1 || newestDate < cutoff;
  } else {
    // Update walk: newest page down to the last seen id, with a bounded page budget.
    let reached = first.posts.some((post) => post.msgId <= hi!);
    if (!reached && firstIds.length && first.before) {
      let cursor: number | null = first.before;
      const knownHi = hi;
      const last = await telegramPages(
        username,
        state,
        cursor,
        UPDATE_MAX_PAGES - 1,
        (preview) =>
          preview.posts.some((post) => post.msgId <= knownHi) ||
          !preview.before,
      );
      if (
        last &&
        !last.posts.some((post) => post.msgId <= knownHi) &&
        last.before
      )
        gap = true;
    }
    const seenIds = [...state.seen.keys()];
    if (seenIds.length) hi = Math.max(hi!, ...seenIds);

    // Backfill walk: continue below lo_mark, one page per run, down to the 31-day window.
    if (!backfillDone && lo && lo > 1) {
      for (
        let page = 0;
        page < BACKFILL_MAX_PAGES && !backfillDone && lo && lo > 1;
        page++
      ) {
        if (state.pages > 0) await sleep(1200 + Math.random() * 600);
        const preview = parsePreview(
          await fetchPage(`https://t.me/s/${username}?before=${lo}`),
          username,
        );
        state.pages++;
        const older = preview.posts.filter((post) => post.msgId < lo!);
        for (const post of older) state.seen.set(post.msgId, post);
        if (!older.length) {
          backfillDone = true;
          break;
        }
        const ids = older.map((post) => post.msgId);
        const oldestDate = older
          .map((post) => post.date.slice(0, 10))
          .sort()[0];
        lo = Math.min(lo!, ...ids);
        if (lo <= 1 || (oldestDate && oldestDate < cutoff)) {
          backfillDone = true;
          stopped = "رسیدن به مرز ۳۱ روز";
        }
      }
    }
  }

  // Save every extracted post with its rule-based class and fields, like tg_upsert_posts.
  const fetchedAt = Date.now();
  const saved = [...state.seen.values()]
    .sort((a, b) => a.msgId - b.msgId)
    .map((post) => {
      const classification = classifyRules(post.text);
      const spamResult = detectSpam(post.text);
      const eligible =
        Boolean(post.text.trim()) &&
        post.published <= now + 60000 &&
        post.published > now - RETENTION_DAYS * day &&
        !spamResult.isSpam;
      return {
        id: `${source.id}:${post.msgId}`,
        source: source.id,
        msgId: post.msgId,
        published: post.published,
        date: post.date,
        text: post.text,
        mediaType: post.mediaType,
        media: post.media,
        links: post.links,
        hashtags: post.hashtags,
        views: post.views,
        forwards: post.forwards,
        replies: post.replies,
        author: post.author,
        forwardedFrom: post.forwardedFrom,
        replyTo: post.replyTo,
        edited: post.edited,
        url: post.url,
        klass: classification.klass,
        confidence: classification.confidence,
        fields: classification.fields,
        ingested: eligible,
        fetched: fetchedAt,
        spam: spamResult.isSpam,
        translation: null as string | null,
      };
    });
  const foreign = !(source.language || "").includes("فارسی");
  if (foreign) {
    for (const row of saved) {
      try {
        const lang = await detectLanguage(row.text);
        row.translation = lang.translation || null;
      } catch {
        row.translation = null;
      }
    }
  }
  for (const row of saved) {
    await db
      .insert(telegramPosts)
      .values(row)
      .onConflictDoUpdate({
        target: telegramPosts.id,
        set: {
          published: row.published,
          date: row.date,
          text: row.text,
          mediaType: row.mediaType,
          media: row.media,
          links: row.links,
          hashtags: row.hashtags,
          views: row.views,
          forwards: row.forwards,
          replies: row.replies,
          author: row.author,
          forwardedFrom: row.forwardedFrom,
          replyTo: row.replyTo,
          edited: row.edited,
          url: row.url,
          klass: row.klass,
          confidence: row.confidence,
          fields: row.fields,
          ingested: row.ingested,
          fetched: row.fetched,
          spam: row.spam,
          translation: row.translation,
        },
      });
  }

  // Feed the freight analyser with the eligible posts. It re-runs on edited text and logs the old text.
  const entries: Entry[] = saved
    .filter(
      (row) =>
        row.text.trim() &&
        row.published <= now + 60000 &&
        row.published > now - RETENTION_DAYS * day,
    )
    .map((row) => ({
      id: row.id,
      source: source.id,
      url: row.url,
      published: row.published,
      text: row.text,
    }));
  const count = await ingest(entries);
  const [stats] = await db
    .select({
      posts: sql<number>`count(*)::int`,
      demand: sql<number>`(count(*) filter (where ${telegramPosts.klass} like 'DEMAND%'))::int`,
      lastPost: sql<string>`coalesce(max(${telegramPosts.published}), 0)::text`,
      spam: sql<number>`(count(*) filter (where ${telegramPosts.spam} = true))::int`,
    })
    .from(telegramPosts)
    .where(eq(telegramPosts.source, source.id));
  const title =
    source.name.startsWith("@") && info.title ? info.title : source.name;
  await db
    .update(sources)
    .set({
      name: title,
      checked: now,
      error: "",
      count: state.seen.size,
      subscribers: info.subscribers ?? source.subscribers ?? null,
      hiMark: hi,
      loMark: lo,
      backfillDone,
      posts: Number(stats?.posts || 0),
      demand: Number(stats?.demand || 0),
      lastPost: Number(stats?.lastPost || 0) || null,
      spamCount: Number(stats?.spam || 0),
      reliability: computeReliability(
        source,
        Number(stats?.posts || 0),
        Number(stats?.demand || 0),
        Number(stats?.spam || 0),
      ),
      due: gap || !backfillDone ? now + 2 * 60000 : now + 15 * 60000,
    })
    .where(eq(sources.id, source.id));
  void stopped;
  return { count, seen: state.seen.size };
}

// ------------------------------------------------------------------ Bale public web collector
async function collectBale(source: Source) {
  const username = source.id.slice(4);
  const state = new Map<number, TelegramPost>();
  const now = Date.now();
  const cutoff = now - RETENTION_DAYS * day;
  let first;
  try {
    first = await fetchBalePreview(username);
  } catch (failure) {
    throw new InputError(
      failure instanceof BaleError
        ? failure.message
        : "دریافت از بله ناموفق بود. دوباره تلاش کنید.",
    );
  }
  if (first.issue) throw new InputError(baleIssueMessage(first.issue));
  if (!first.info && !first.posts.length)
    throw new InputError(
      "پیش‌نمایش عمومی این کانال یا گروه بله در دسترس نیست.",
    );
  if (first.info?.isGroup && !first.posts.length)
    throw new InputError("پیش‌نمایش وب این گروه بله باز نیست یا عمومی نیست.");
  for (const post of first.posts) state.set(post.msgId, post);

  let hi = source.hiMark ?? null;
  let lo = source.loMark ?? null;
  let backfillDone = Boolean(source.backfillDone);
  const previewCursor = advanceBaleCursor(
    { hiMark: hi, loMark: lo, backfillDone },
    first.posts,
    cutoff,
  );
  hi = previewCursor.hiMark;
  lo = previewCursor.loMark;
  backfillDone = previewCursor.backfillDone;

  // Backfill: one older page per run through the same public history endpoint
  // that the ble.ir preview uses, down to the 31-day window. Any failure is kept
  // in the source error so it shows up as an alert instead of passing silently.
  let historyError = "";
  if (!backfillDone && lo !== null && first.info) {
    for (let page = 0; page < BACKFILL_MAX_PAGES; page++) {
      const requestDate = lo;
      if (requestDate === null) break;
      let history: TelegramPost[] = [];
      try {
        history = await fetchBaleHistory(
          first.info.peer,
          requestDate,
          username,
        );
      } catch (failure) {
        historyError =
          failure instanceof BaleError
            ? `دریافت تاریخچهٔ بله ناموفق بود: ${failure.message}`
            : "دریافت تاریخچهٔ بله ناموفق بود. دوباره تلاش کنید.";
        break;
      }
      const result = applyBaleHistoryPage(
        { hiMark: hi, loMark: lo, backfillDone },
        requestDate,
        history,
        cutoff,
      );
      for (const post of result.older) state.set(post.msgId, post);
      hi = result.cursor.hiMark;
      lo = result.cursor.loMark;
      backfillDone = result.cursor.backfillDone;
      if (result.done || !result.older.length) break;
    }
  }

  const fetchedAt = Date.now();
  const saved = [...state.values()]
    .sort((a, b) => a.published - b.published)
    .map((post) => {
      const classification = classifyRules(post.text);
      const spamResult = detectSpam(post.text);
      const eligible =
        Boolean(post.text.trim()) &&
        post.published <= now + 60000 &&
        post.published > cutoff &&
        !spamResult.isSpam;
      return {
        id: `${source.id}:${post.msgId}`,
        source: source.id,
        msgId: post.msgId,
        published: post.published,
        date: post.date,
        text: post.text,
        mediaType: post.mediaType,
        media: post.media,
        links: post.links,
        hashtags: post.hashtags,
        views: post.views,
        forwards: post.forwards,
        replies: post.replies,
        author: post.author,
        forwardedFrom: post.forwardedFrom,
        replyTo: post.replyTo,
        edited: post.edited,
        url: post.url,
        klass: classification.klass,
        confidence: classification.confidence,
        fields: classification.fields,
        ingested: eligible,
        fetched: fetchedAt,
        spam: spamResult.isSpam,
        translation: null as string | null,
      };
    });
  for (const row of saved) {
    await db
      .insert(telegramPosts)
      .values(row)
      .onConflictDoUpdate({
        target: telegramPosts.id,
        set: {
          published: row.published,
          date: row.date,
          text: row.text,
          mediaType: row.mediaType,
          media: row.media,
          links: row.links,
          hashtags: row.hashtags,
          views: row.views,
          forwards: row.forwards,
          replies: row.replies,
          author: row.author,
          forwardedFrom: row.forwardedFrom,
          replyTo: row.replyTo,
          edited: row.edited,
          url: row.url,
          klass: row.klass,
          confidence: row.confidence,
          fields: row.fields,
          ingested: row.ingested,
          fetched: row.fetched,
          spam: row.spam,
          translation: row.translation,
        },
      });
  }

  const entries: Entry[] = saved
    .filter(
      (row) =>
        row.text.trim() &&
        row.published <= now + 60000 &&
        row.published > cutoff,
    )
    .map((row) => ({
      id: row.id,
      source: source.id,
      url: row.url,
      published: row.published,
      text: row.text,
    }));
  const count = await ingest(entries);
  const [stats] = await db
    .select({
      posts: sql<number>`count(*)::int`,
      demand: sql<number>`(count(*) filter (where ${telegramPosts.klass} like 'DEMAND%'))::int`,
      lastPost: sql<string>`coalesce(max(${telegramPosts.published}), 0)::text`,
      spam: sql<number>`(count(*) filter (where ${telegramPosts.spam} = true))::int`,
    })
    .from(telegramPosts)
    .where(eq(telegramPosts.source, source.id));
  const title = first.info?.title || source.name;
  await db
    .update(sources)
    .set({
      name: title,
      checked: now,
      error: historyError,
      count: state.size,
      subscribers: first.info?.subscribers ?? source.subscribers ?? null,
      hiMark: hi,
      loMark: lo,
      backfillDone,
      posts: Number(stats?.posts || 0),
      demand: Number(stats?.demand || 0),
      lastPost: Number(stats?.lastPost || 0) || null,
      spamCount: Number(stats?.spam || 0),
      reliability: computeReliability(
        source,
        Number(stats?.posts || 0),
        Number(stats?.demand || 0),
        Number(stats?.spam || 0),
      ),
      due: !backfillDone ? now + 2 * 60000 : now + 15 * 60000,
    })
    .where(eq(sources.id, source.id));
  return {
    count,
    seen: state.size,
    error: historyError,
    retryAfter: historyError ? 15 * 60000 : 0,
  };
}

// ------------------------------------------------------------------ Eitaa public web collector
async function collectEitaa(source: Source) {
  const username = source.id.slice(3);
  const state = new Map<number, TelegramPost>();
  const now = Date.now();
  const cutoff = now - RETENTION_DAYS * day;
  let first;
  try {
    first = await fetchEitaaPage(username);
  } catch (failure) {
    throw new InputError(
      failure instanceof Error
        ? failure.message
        : "دریافت از ایتا ناموفق بود. دوباره تلاش کنید.",
    );
  }
  if (!first.info && !first.posts.length)
    throw new InputError(
      "پیش‌نمایش عمومی این کانال یا گروه ایتا در دسترس نیست.",
    );
  for (const post of first.posts) state.set(post.msgId, post);

  let hi = source.hiMark ?? null;
  let lo = source.loMark ?? null;
  let backfillDone = Boolean(source.backfillDone);
  let historyError = "";
  const firstIds = first.posts.map((post) => post.msgId);
  if (hi === null) {
    hi = firstIds.length ? Math.max(...firstIds) : null;
    lo = firstIds.length ? Math.min(...firstIds) : null;
    backfillDone = !first.posts.length || !lo || lo <= 1;
  } else {
    const seenIds = [...state.keys()];
    if (seenIds.length) hi = Math.max(hi!, ...seenIds);
    if (!backfillDone && lo && lo > 1) {
      try {
        const olderPage = await fetchEitaaPage(username, lo);
        const older = olderPage.posts.filter((post) => post.msgId < lo!);
        for (const post of older) state.set(post.msgId, post);
        if (!older.length) {
          backfillDone = true;
        } else {
          const ids = older.map((post) => post.msgId);
          const oldestPublished = Math.min(
            ...older.map((post) => post.published),
          );
          lo = Math.min(lo!, ...ids);
          if (lo <= 1 || oldestPublished < cutoff) {
            backfillDone = true;
          }
        }
      } catch (failure) {
        // Keep the error visible through the normal source error path, but do not
        // discard the first-page posts that were already collected.
        historyError =
          failure instanceof Error
            ? failure.message
            : "دریافت از ایتا ناموفق بود. دوباره تلاش کنید.";
      }
    }
  }

  const fetchedAt = Date.now();
  const saved = [...state.values()]
    .sort((a, b) => a.published - b.published)
    .map((post) => {
      const classification = classifyRules(post.text);
      const spamResult = detectSpam(post.text);
      const eligible =
        Boolean(post.text.trim()) &&
        post.published <= now + 60000 &&
        post.published > cutoff &&
        !spamResult.isSpam;
      return {
        id: `${source.id}:${post.msgId}`,
        source: source.id,
        msgId: post.msgId,
        published: post.published,
        date: post.date,
        text: post.text,
        mediaType: post.mediaType,
        media: post.media,
        links: post.links,
        hashtags: post.hashtags,
        views: post.views,
        forwards: post.forwards,
        replies: post.replies,
        author: post.author,
        forwardedFrom: post.forwardedFrom,
        replyTo: post.replyTo,
        edited: post.edited,
        url: post.url,
        klass: classification.klass,
        confidence: classification.confidence,
        fields: classification.fields,
        ingested: eligible,
        fetched: fetchedAt,
        spam: spamResult.isSpam,
        translation: null as string | null,
      };
    });
  for (const row of saved) {
    await db
      .insert(telegramPosts)
      .values(row)
      .onConflictDoUpdate({
        target: telegramPosts.id,
        set: {
          published: row.published,
          date: row.date,
          text: row.text,
          mediaType: row.mediaType,
          media: row.media,
          links: row.links,
          hashtags: row.hashtags,
          views: row.views,
          forwards: row.forwards,
          replies: row.replies,
          author: row.author,
          forwardedFrom: row.forwardedFrom,
          replyTo: row.replyTo,
          edited: row.edited,
          url: row.url,
          klass: row.klass,
          confidence: row.confidence,
          fields: row.fields,
          ingested: row.ingested,
          fetched: row.fetched,
          spam: row.spam,
          translation: row.translation,
        },
      });
  }
  const entries: Entry[] = saved
    .filter(
      (row) =>
        row.text.trim() &&
        row.published <= now + 60000 &&
        row.published > cutoff,
    )
    .map((row) => ({
      id: row.id,
      source: source.id,
      url: row.url,
      published: row.published,
      text: row.text,
    }));
  const count = await ingest(entries);
  const [stats] = await db
    .select({
      posts: sql<number>`count(*)::int`,
      demand: sql<number>`(count(*) filter (where ${telegramPosts.klass} like 'DEMAND%'))::int`,
      lastPost: sql<string>`coalesce(max(${telegramPosts.published}), 0)::text`,
      spam: sql<number>`(count(*) filter (where ${telegramPosts.spam} = true))::int`,
    })
    .from(telegramPosts)
    .where(eq(telegramPosts.source, source.id));
  const title = first.info?.title || source.name;
  await db
    .update(sources)
    .set({
      name: title,
      checked: now,
      error: historyError,
      count: state.size,
      subscribers: source.subscribers ?? null,
      hiMark: hi,
      loMark: lo,
      backfillDone,
      posts: Number(stats?.posts || 0),
      demand: Number(stats?.demand || 0),
      lastPost: Number(stats?.lastPost || 0) || null,
      spamCount: Number(stats?.spam || 0),
      reliability: computeReliability(
        source,
        Number(stats?.posts || 0),
        Number(stats?.demand || 0),
        Number(stats?.spam || 0),
      ),
      due: !backfillDone ? now + 2 * 60000 : now + 15 * 60000,
    })
    .where(eq(sources.id, source.id));
  return {
    count,
    seen: state.size,
    error: historyError,
    retryAfter: historyError ? 15 * 60000 : 0,
  };
}

async function collect(source: Source): Promise<{
  count: number;
  seen: number;
  error?: string;
  retryAfter?: number;
}> {
  if (channelId.test(source.id)) return collectTelegram(source);
  if (baleId.test(source.id)) return collectBale(source);
  if (eitaaId.test(source.id)) return collectEitaa(source);
  if (source.id === "web") {
    const entries = await collectWebEntries();
    const count = await ingest(entries, false);
    return { count, seen: entries.length };
  }
  const url = feeds[source.id];
  if (!url) throw new InputError("منبع ناشناخته است.");
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(8500),
    headers: { "User-Agent": "KashfBar/1.0" },
  });
  if (!response.ok)
    throw new InputError(`دریافت ناموفق (HTTP ${response.status})`);
  const body = await response.text();
  if (body.length > 2500000)
    throw new InputError("اندازهٔ پاسخ بیش از حد مجاز است.");
  const rows = headlines(body, source.id);
  const count = await ingest(rows, true);
  return { count, seen: rows.length };
}

export async function synchronize(id?: string, scheduled = false) {
  await initialize();
  const now = Date.now();
  const due = scheduled
    ? lte(sources.due, now)
    : or(lte(sources.checked, now - 60000), eq(sources.due, 0));
  const list = await db
    .select()
    .from(sources)
    .where(
      and(eq(sources.enabled, true), id ? eq(sources.id, id) : undefined, due),
    )
    .orderBy(asc(sources.due))
    .limit(5);
  let checked = 0;
  let errors = 0;
  let count = 0;
  for (const source of list) {
    const [lease] = await db
      .update(sources)
      .set({ due: now + 2 * 60000 })
      .where(and(eq(sources.id, source.id), eq(sources.due, source.due)))
      .returning({ id: sources.id });
    if (!lease) continue;
    let ingested = 0;
    let error = "";
    let seen = 0;
    let retryAfter = 0;
    try {
      const result = await collect(source);
      ingested = result.count;
      seen = result.seen;
      if (result.error) error = result.error;
      if (result.retryAfter) retryAfter = result.retryAfter;
    } catch (failure) {
      error =
        failure instanceof InputError
          ? failure.message
          : "دریافت یا پردازش منبع ناموفق بود. دوباره تلاش کنید.";
      retryAfter = isChannelSource(source.id) ? hour : 45 * 60000;
    }
    if (error) {
      await db
        .update(sources)
        .set({
          checked: now,
          error,
          due: now + retryDelay(source.id, error, retryAfter),
        })
        .where(eq(sources.id, source.id));
    } else if (!isChannelSource(source.id)) {
      await db
        .update(sources)
        .set({ checked: now, error: "", count: seen, due: now + 45 * 60000 })
        .where(eq(sources.id, source.id));
    }
    checked++;
    if (error) errors++;
    count += ingested;
  }
  await db.insert(events).values({
    message: "monitor",
    at: now,
    action: "synchronize",
    detail: `${checked} checked, ${errors} errors, ${count} ingested`,
  });
  void backupData();
  if (errors > 0 && process.env.ALERT_WEBHOOK_URL) {
    try {
      await fetch(process.env.ALERT_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ at: now, checked, errors, count }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Alert delivery must not break monitoring.
    }
  }
  return { checked, errors, count };
}
