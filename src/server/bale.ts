// Collector for public Bale (بله) channels and groups. It reads the same public
// web preview page that ble.ir/s/<username> serves (no login, no bot token) and
// pages older posts through the public LoadHistory endpoint the preview uses.
import type { PreviewInfo, TelegramPost } from "./telegram";

const PREVIEW_URL = "https://ble.ir/s/";
const HISTORY_URL = "https://api.ble.ir/api/v1/LoadHistory";
const PAGE_TIMEOUT_MS = 15000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 SmartFreightDiscovery/1.0";

export type BalePeer = { type: number; id: number };
export type BaleGroup = PreviewInfo & {
  peer: BalePeer;
  username: string;
  isChannel: boolean;
};
export type BaleStructureIssue =
  "no_payload" | "no_group" | "no_messages" | "unreadable_messages";
export type BalePreview = {
  info: BaleGroup | null;
  posts: TelegramPost[];
  issue: BaleStructureIssue | null;
};
export type BaleCursor = {
  hiMark: number | null;
  loMark: number | null;
  backfillDone: boolean;
};
export class BaleError extends Error {}

export function baleIssueMessage(issue: BaleStructureIssue): string {
  switch (issue) {
    case "no_payload":
      return "ساختار صفحهٔ بله تغییر کرده است: داده‌های پیش‌نمایش پیدا نشد.";
    case "no_group":
      return "ساختار صفحهٔ بله تغییر کرده است: اطلاعات کانال یا گروه پیدا نشد.";
    case "no_messages":
      return "ساختار صفحهٔ بله تغییر کرده است: فهرست پیام‌ها پیدا نشد.";
    case "unreadable_messages":
      return "ساختار صفحهٔ بله تغییر کرده است: پیام‌ها قابل خواندن نیستند.";
  }
}

/** Advance the resumable Bale cursors after reading the newest preview page. */
export function advanceBaleCursor(
  previous: BaleCursor,
  posts: TelegramPost[],
  cutoff: number,
): BaleCursor {
  const dates = posts
    .map((post) => post.published)
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (previous.hiMark === null) {
    const lo = dates.length ? dates[0] : null;
    return {
      hiMark: dates.length ? dates[dates.length - 1] : null,
      loMark: lo,
      backfillDone: !lo || lo <= cutoff,
    };
  }
  if (!dates.length)
    return {
      ...previous,
      backfillDone:
        previous.backfillDone ||
        (previous.loMark !== null && previous.loMark <= cutoff),
    };
  const lo =
    previous.loMark === null ? dates[0] : Math.min(previous.loMark, dates[0]);
  return {
    hiMark: Math.max(previous.hiMark, dates[dates.length - 1]),
    loMark: lo,
    backfillDone: previous.backfillDone || lo <= cutoff,
  };
}

/** Apply one older history page and move lo_mark down to the oldest new post. */
export function applyBaleHistoryPage(
  cursor: BaleCursor,
  requestedDate: number,
  posts: TelegramPost[],
  cutoff: number,
): { cursor: BaleCursor; older: TelegramPost[]; done: boolean } {
  const older = posts.filter((post) => post.published < requestedDate);
  if (!older.length) {
    return {
      cursor: { ...cursor, backfillDone: true },
      older: [],
      done: true,
    };
  }
  const oldest = Math.min(...older.map((post) => post.published));
  const lo = cursor.loMark === null ? oldest : Math.min(cursor.loMark, oldest);
  const done = oldest <= cutoff;
  return {
    cursor: {
      hiMark: cursor.hiMark,
      loMark: lo,
      backfillDone: cursor.backfillDone || done,
    },
    older,
    done,
  };
}

// Public freight channels used as ready examples in the source list (disabled by default).
export const baleCatalog = [
  {
    username: "elambarbitabar",
    name: "سامانه اعلام بار بی تا بار (بله)",
    category: "اعلام بار / سامانه",
    section: "۱ - کانال‌های بله",
  },
  {
    username: "jadehapp",
    name: "سامانه اعلام بار جاده (بله)",
    category: "اعلام بار / سامانه",
    section: "۱ - کانال‌های بله",
  },
  {
    username: "atieh_gostar",
    name: "اعلام بار ثمره آتیه اردکان/ساغند (بله)",
    category: "اعلام بار جاده‌ای",
    section: "۱ - کانال‌های بله",
  },
  {
    username: "bijack_lb",
    name: "بیجک، اعلام بار سراسری (بله)",
    category: "اعلام بار / بازار",
    section: "۱ - کانال‌های بله",
  },
  {
    username: "bijack_lb_pickup",
    name: "اعلام بار نیسان و وانت بیجک (بله)",
    category: "اعلام بار (نیسان)",
    section: "۱ - کانال‌های بله",
  },
  {
    username: "hubbarplus",
    name: "اعلام عرضه بار مقاطع فولادی و معدنی (BAR PLUS)",
    category: "اعلام بار / فولاد",
    section: "۱ - کانال‌های بله",
  },
  {
    username: "barname_utcms",
    name: "بارنامه شهری (بله)",
    category: "بارنامه / اطلاع‌رسانی",
    section: "۱ - کانال‌های بله",
  },
  {
    username: "nnhkir",
    name: "ستاد نوسازی ناوگان حمل و نقل (بله)",
    category: "خبری / حمل‌ونقل",
    section: "۱ - کانال‌های بله",
  },
];

function nextPayload(html: string): string {
  let payload = "";
  const pattern = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  for (const match of html.matchAll(pattern)) {
    try {
      payload += JSON.parse(match[1]);
    } catch {
      // ignore malformed chunks
    }
  }
  return payload;
}

function readJsonAt(payload: string, start: number): unknown {
  const open = payload[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < payload.length; index++) {
    const char = payload[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === open) depth++;
    else if (char === close) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(payload.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function readObjects(payload: string, key: string): unknown[] {
  const found: unknown[] = [];
  const marker = `"${key}":`;
  let from = 0;
  while (found.length < 4) {
    const index = payload.indexOf(marker, from);
    if (index < 0) break;
    const start = payload.indexOf("{", index);
    if (start < 0) break;
    const value = readJsonAt(payload, start);
    if (value) found.push(value);
    from = index + marker.length;
  }
  return found;
}

function readArrays(payload: string, key: string): unknown[][] {
  const found: unknown[][] = [];
  const marker = `"${key}":`;
  let from = 0;
  while (found.length < 4) {
    const index = payload.indexOf(marker, from);
    if (index < 0) break;
    const start = payload.indexOf("[", index);
    if (start < 0) break;
    const value = readJsonAt(payload, start);
    if (Array.isArray(value)) found.push(value);
    from = index + marker.length;
  }
  return found;
}

function findText(value: unknown, depth = 0): string {
  if (!value || typeof value !== "object" || depth > 4) return "";
  const record = value as Record<string, unknown>;
  if (typeof record.text === "string" && record.text.trim()) return record.text;
  const caption = record.caption as Record<string, unknown> | undefined;
  if (caption && typeof caption.text === "string" && caption.text.trim())
    return caption.text;
  for (const child of Object.values(record)) {
    const text = findText(child, depth + 1);
    if (text) return text;
  }
  return "";
}

function mediaOf(message: Record<string, unknown>): string[] {
  const media: string[] = [];
  for (const [key, value] of Object.entries(message)) {
    if (key === "textMessage" || key === "emptyMessage") continue;
    if (!value || typeof value !== "object") continue;
    const record = value as Record<string, unknown>;
    const kind = key.replace(/Message$/, "").toLowerCase() || "media";
    const name = typeof record.name === "string" ? record.name : "";
    const url = typeof record.url === "string" ? record.url : "";
    media.push(`${kind}: ${name || url}`.trim());
  }
  return media;
}

let hashSeed = 0;
function numericId(rid: string): number {
  // Stable positive 31-bit id so telegram_posts.msg_id stays an integer key.
  let hash = 5381;
  for (let index = 0; index < rid.length; index++) {
    hash = ((hash << 5) + hash + rid.charCodeAt(index)) | 0;
  }
  const value = Math.abs(hash | 0) % 2147483647;
  // Avoid the unlikely 0 id collision across calls in one process.
  if (value === 0) return ++hashSeed;
  return value;
}

export function parseBaleHistory(
  items: unknown[],
  username: string,
): TelegramPost[] {
  const posts: TelegramPost[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as {
      rid?: string | number;
      date?: number;
      message?: Record<string, unknown>;
      viewCount?: number;
      type?: string;
    };
    const rid = String(item.rid ?? "").trim();
    const date = Number(item.date);
    if (!rid || !Number.isFinite(date) || date <= 0) continue;
    const message = item.message instanceof Object ? item.message : {};
    const text = findText(message).trim();
    const media = mediaOf(message);
    const kind = item.type ? item.type.toLowerCase() : "";
    const mediaType =
      kind === "text" || (!media.length && text)
        ? "text"
        : media.length
          ? [...new Set(media.map((row) => row.split(":")[0]))].sort().join(",")
          : kind || "text";
    const stamp = new Date(date).toISOString().slice(0, 19).replace("T", " ");
    posts.push({
      msgId: numericId(rid),
      published: date,
      date: stamp,
      text,
      mediaType,
      media,
      links: [...new Set(text.match(/https?:\/\/[^\s<>"']+/g) || [])],
      hashtags: [...new Set(text.match(/#[\w\u0600-\u06ff]+/g) || [])].sort(),
      views: Number.isFinite(Number(item.viewCount))
        ? Number(item.viewCount)
        : null,
      forwards: null,
      replies: null,
      author: null,
      forwardedFrom: null,
      replyTo: null,
      edited: false,
      editDate: null,
      groupedId: null,
      url: `https://ble.ir/${username}/${rid}/${date}`,
    });
  }
  return posts;
}

export function parseBalePage(html: string, username: string): BalePreview {
  const payload = nextPayload(html);
  if (!payload) return { info: null, posts: [], issue: "no_payload" };
  let info: BaleGroup | null = null;
  for (const value of readObjects(payload, "group")) {
    const group = value as Record<string, unknown>;
    const peer = group.peer as BalePeer | undefined;
    if (peer && typeof peer.id === "number") {
      info = {
        peer,
        username: String(group.nick || username),
        title: typeof group.title === "string" ? group.title : undefined,
        description:
          typeof group.description === "string" ? group.description : undefined,
        subscribers:
          typeof group.members === "number" ? group.members : undefined,
        isGroup: group.isChannel === false,
        isChannel: group.isChannel !== false,
      };
      break;
    }
  }
  if (!info) return { info: null, posts: [], issue: "no_group" };
  const arrays = readArrays(payload, "messages");
  if (!arrays.length) return { info, posts: [], issue: "no_messages" };
  let rawMessages: unknown[] = [];
  for (const array of arrays) {
    if (array.length && array[0] && typeof array[0] === "object") {
      rawMessages = array;
      break;
    }
  }
  const posts = parseBaleHistory(rawMessages, username);
  if (rawMessages.length && !posts.length)
    return { info, posts: [], issue: "unreadable_messages" };
  return { info, posts, issue: null };
}

async function requestBale(url: string, init?: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      ...init,
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.6",
        Accept: "text/html,application/xhtml+xml,application/json",
        ...(init?.headers || {}),
      },
    });
  } catch {
    throw new BaleError("اتصال به بله برقرار نشد. دوباره تلاش کنید.");
  }
  if (response.status === 429) {
    const retry = response.headers.get("retry-after");
    throw new BaleError(
      `بله محدودیت نرخ اعلام کرد${retry ? ` (${retry} ثانیه)` : ""}؛ بررسی بعدی به تعویق افتاد.`,
    );
  }
  if (response.status === 404)
    throw new BaleError("کانال یا گروه بله پیدا نشد (HTTP 404).");
  if (!response.ok)
    throw new BaleError(`دریافت از بله ناموفق بود (HTTP ${response.status}).`);
  const body = await response.text();
  if (body.length > 2_500_000)
    throw new BaleError("اندازهٔ پاسخ بله بیش از حد مجاز است.");
  return body;
}

export async function fetchBalePreview(username: string): Promise<BalePreview> {
  const html = (await requestBale(
    `${PREVIEW_URL}${encodeURIComponent(username)}`,
  )) as string;
  return parseBalePage(html, username);
}

export async function fetchBaleHistory(
  peer: BalePeer,
  beforeDate: number,
  username: string,
): Promise<TelegramPost[]> {
  const body = (await requestBale(HISTORY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://ble.ir",
      Referer: `${PREVIEW_URL}${username}`,
    },
    body: JSON.stringify({ peer, date: beforeDate }),
  })) as string;
  let data: { history?: unknown };
  try {
    data = JSON.parse(body) as { history?: unknown };
  } catch {
    throw new BaleError("پاسخ بله قابل خواندن نیست.");
  }
  if (!Array.isArray(data.history))
    throw new BaleError(
      "ساختار پاسخ تاریخچهٔ بله تغییر کرده است: فهرست پیام‌ها پیدا نشد.",
    );
  const posts = parseBaleHistory(data.history, username);
  if (data.history.length && !posts.length)
    throw new BaleError(
      "ساختار پاسخ تاریخچهٔ بله تغییر کرده است: پیام‌ها قابل خواندن نیستند.",
    );
  return posts;
}
