import { load } from "cheerio";
import type { PreviewInfo, TelegramPost } from "./telegram";

const PAGE_TIMEOUT_MS = 15000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 SmartFreightDiscovery/1.0";

export type EitaaPreview = {
  info: PreviewInfo | null;
  posts: TelegramPost[];
  hasHistory: boolean;
  before: number | null;
};

export const eitaaCatalog = [
  {
    username: "isbar_ir",
    name: "اعلام بار سراسری ایزبار (ایتا)",
    category: "اعلام بار / سامانه",
    section: "۱ - کانال‌های ایتا",
    declaredType: "کانال",
  },
  {
    username: "elambarkashan",
    name: "اعلام بار و حمل‌ونقل سراسری ایران تراکر (ایتا)",
    category: "اعلام بار جاده‌ای",
    section: "۱ - کانال‌های ایتا",
    declaredType: "گروه",
  },
  {
    username: "sababar_co",
    name: "اعلام بار صبا بار (ایتا)",
    category: "اعلام بار / بازار",
    section: "۱ - کانال‌های ایتا",
    declaredType: "کانال",
  },
];

async function requestEitaa(url: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.6",
        Accept: "text/html,application/xhtml+xml",
      },
    });
  } catch {
    throw new Error("اتصال به ایتا برقرار نشد. دوباره تلاش کنید.");
  }
  if (response.status === 404)
    throw new Error("کانال ایتا پیدا نشد (HTTP 404).");
  if (!response.ok)
    throw new Error(`دریافت از ایتا ناموفق بود (HTTP ${response.status}).`);
  const body = await response.text();
  if (body.length > 2_500_000)
    throw new Error("اندازهٔ پاسخ ایتا بیش از حد مجاز است.");
  return body;
}

export async function fetchEitaaPage(
  username: string,
  before?: number | null,
): Promise<EitaaPreview> {
  const url =
    `https://eitaa.com/${encodeURIComponent(username)}` +
    (before ? `?before=${before}` : "");
  const html = await requestEitaa(url);
  return parseEitaaPage(html, username);
}

export function parseEitaaPage(html: string, username: string): EitaaPreview {
  const page = load(html);
  const info: PreviewInfo = {};
  const rawTitle =
    page(".etme_page_title").first().text().trim() ||
    page('meta[property="og:title"]').attr("content")?.trim() ||
    "";
  const title = rawTitle.includes("|")
    ? rawTitle.split("|").pop()!.trim()
    : rawTitle.replace(/^ایتا\s*-\s*/i, "").trim();
  if (title) info.title = title;
  const description = page(".etme_page_description").first().text().trim();
  if (description) info.description = description;

  const posts: TelegramPost[] = [];
  page(".etme_widget_message[data-post]").each((_, node) => {
    const message = page(node);
    const dataPost = message.attr("data-post") || "";
    const idPart = dataPost.split("/").pop() || "";
    if (!/^\d+$/.test(idPart)) return;
    const msgId = Number(idPart);
    const timeNode = message.find("time").first();
    const stamp = timeNode.attr("datetime")
      ? new Date(timeNode.attr("datetime")!)
      : null;
    if (!stamp || !Number.isFinite(stamp.getTime())) return;
    const text = message
      .find(".etme_widget_message_text")
      .first()
      .text()
      .trim();
    const viewsAttr = message
      .find(".etme_widget_message_views")
      .first()
      .attr("data-count");
    const views = viewsAttr ? Number(viewsAttr) : null;
    posts.push({
      msgId,
      published: stamp.getTime(),
      date: stamp.toISOString().slice(0, 19).replace("T", " "),
      text,
      mediaType: text ? "text" : "text",
      media: [],
      links: [...new Set(text.match(/https?:\/\/[^\s<>\"']+/g) || [])],
      hashtags: [...new Set(text.match(/#[\w\u0600-\u06ff]+/g) || [])].sort(),
      views: Number.isFinite(views as number) ? (views as number) : null,
      forwards: null,
      replies: null,
      author: null,
      forwardedFrom: null,
      replyTo: null,
      edited: false,
      editDate: null,
      groupedId: null,
      url: `https://eitaa.com/s/${username}/${msgId}`,
    });
  });

  const hasHistory =
    posts.length > 0 || page(".etme_widget_message").length > 0;
  const prev = page('link[rel="prev"]').attr("href") || "";
  const beforeMatch = prev.match(/before=(\d+)/);
  const before = beforeMatch ? Number(beforeMatch[1]) : null;
  return { info, posts, hasHistory, before };
}
