// Parser for the public Telegram web preview (https://t.me/s/<channel>), ported from
// kashfe_bar/freightmvp/telegram.py (tg_parse_preview, tg_count). It reads the same
// fields: channel info, text without reply/link-preview quotes, date, views, edited
// flag, forwarded source, reply target, media, links, hashtags and the «before» cursor
// that the collector uses to page backwards through the channel.
import { load } from "cheerio";

export type TelegramPost = {
  msgId: number;
  published: number;
  date: string;
  text: string;
  mediaType: string;
  media: string[];
  links: string[];
  hashtags: string[];
  views: number | null;
  forwards: number | null;
  replies: number | null;
  author: string | null;
  forwardedFrom: string | null;
  replyTo: number | null;
  edited: boolean;
  editDate: number | null;
  groupedId: string | null;
  url: string;
};
export type PreviewInfo = {
  title?: string;
  description?: string;
  subscribers?: number;
  isGroup?: boolean;
};
export type ParsedPreview = {
  info: PreviewInfo;
  posts: TelegramPost[];
  hasHistory: boolean;
  before: number | null;
};

export function parseCount(value: string | undefined | null): number | null {
  const text = (value || "").replace(/\u00a0/g, " ").trim();
  const match = text.match(/(\d[\d ,.]*\d|\d)\s*([KkMm])?(?![A-Za-z])/);
  if (!match) return null;
  const number = Number(match[1].replace(/[ ,]/g, ""));
  if (!Number.isFinite(number)) return null;
  const multiplier =
    match[2]?.toLowerCase() === "k"
      ? 1e3
      : match[2]?.toLowerCase() === "m"
        ? 1e6
        : 1;
  return Math.round(number * multiplier);
}

export function utcStamp(
  value: string | number | Date,
): { ms: number; text: string } | null {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return {
    ms: date.getTime(),
    text: date.toISOString().slice(0, 19).replace("T", " "),
  };
}

function backgroundUrl(style: string | undefined): string | null {
  const match = (style || "").match(/background-image:\s*url\(['"]?([^'")]+)/);
  return match ? match[1] : null;
}

export function parsePreview(html: string, username: string): ParsedPreview {
  const page = load(html);
  const info: PreviewInfo = {};
  const title =
    page(".tgme_channel_info_header_title").first().text().trim() ||
    page(".tgme_page_title").first().text().trim();
  if (title) info.title = title;
  const description =
    page(".tgme_channel_info_description").first().text().trim() ||
    page(".tgme_page_description").first().text().trim();
  if (description) info.description = description;
  page(".tgme_channel_info_counter").each((_, node) => {
    const counter = page(node);
    const type = counter.find(".counter_type").text().trim().toLowerCase();
    const value = parseCount(counter.find(".counter_value").text());
    if (type.startsWith("subscriber") || type.startsWith("member")) {
      if (value !== null) info.subscribers = value;
      info.isGroup = type.startsWith("member");
    }
  });
  if (info.subscribers === undefined) {
    const extra = page(".tgme_page_extra").first().text().trim().toLowerCase();
    if (extra) {
      const value = parseCount(extra);
      if (value !== null) info.subscribers = value;
      info.isGroup = extra.includes("member");
    }
  }
  const hasHistory =
    page(".tgme_channel_history").length > 0 ||
    page(".tgme_widget_message").length > 0;
  const posts: TelegramPost[] = [];
  page(".tgme_widget_message[data-post]").each((_, node) => {
    const message = page(node);
    const dataPost = message.attr("data-post") || "";
    const idPart = dataPost.split("/").pop() || "";
    if (!/^\d+$/.test(idPart)) return;
    const msgId = Number(idPart);
    const timeNode = message.find(".tgme_widget_message_date time").first();
    const legacyTime = timeNode.length
      ? timeNode
      : message.find("time").first();
    const stamp = utcStamp(legacyTime.attr("datetime") || "");
    const content = message
      .find(".tgme_widget_message_text")
      .filter((_, element) => {
        const node = page(element);
        return (
          !node.hasClass("js-message_reply_text") &&
          node.closest(".tgme_widget_message_reply").length === 0 &&
          node.closest(".tgme_widget_message_link_preview").length === 0
        );
      })
      .first()
      .clone();
    content.find("br").replaceWith("\n");
    const text = content
      .text()
      .replace(/[ \t\u00a0]+\n/g, "\n")
      .trim();
    const links = content
      .find("a[href]")
      .map((_, element) => page(element).attr("href") || "")
      .get()
      .filter((href) => href.startsWith("http"));
    const media: Array<[string, string]> = [];
    message.find(".tgme_widget_message_photo_wrap").each((_, element) => {
      const photo = page(element);
      const url =
        backgroundUrl(photo.attr("style")) || photo.attr("href") || "";
      if (url) media.push(["photo", url]);
    });
    message.find(".tgme_widget_message_video_player").each((_, element) => {
      const video = page(element);
      const src =
        video.find("video").attr("src") ||
        video.find("source").attr("src") ||
        "";
      const duration = video.find(".message_video_duration").text().trim();
      media.push(["video", `${src}${duration ? ` [${duration}]` : ""}`.trim()]);
    });
    message
      .find(".tgme_widget_message_roundvideo_player")
      .each((_, element) => {
        media.push(["video_note", page(element).attr("href") || ""]);
      });
    message.find(".tgme_widget_message_voice_player").each((_, element) => {
      media.push([
        "voice",
        page(element).find(".tgme_widget_message_voice_duration").text().trim(),
      ]);
    });
    message.find(".tgme_widget_message_document_wrap").each((_, element) => {
      const doc = page(element);
      const title = doc
        .find(".tgme_widget_message_document_title")
        .text()
        .trim();
      const extra = doc
        .find(".tgme_widget_message_document_extra")
        .text()
        .trim();
      media.push(["document", [title, extra].filter(Boolean).join(" ")]);
    });
    message.find(".tgme_widget_message_sticker_wrap").each(() => {
      media.push(["sticker", ""]);
    });
    const poll = message.find(".tgme_widget_message_poll").first();
    if (poll.length) {
      const question = poll
        .find(".tgme_widget_message_poll_question")
        .text()
        .trim();
      const options = poll
        .find(".tgme_widget_message_poll_option_text")
        .map((_, element) => page(element).text().trim())
        .get();
      media.push([
        "poll",
        question + (options.length ? " | " + options.join(" / ") : ""),
      ]);
    }
    if (
      message.find(
        ".tgme_widget_message_location_wrap, .tgme_widget_message_location",
      ).length
    )
      media.push(["location", ""]);
    const preview = message.find(".tgme_widget_message_link_preview").first();
    if (preview.length) {
      const parts = [
        preview.find(".link_preview_site_name").text().trim(),
        preview.find(".link_preview_title").text().trim(),
        preview.find(".link_preview_description").text().trim(),
      ].filter(Boolean);
      media.push([
        "link_preview",
        (preview.attr("href") || "") +
          (parts.length ? " — " + parts.join(" | ") : ""),
      ]);
    }
    const service = message.hasClass("service_message");
    if (
      !media.length &&
      message.find(
        ".message_media_not_supported_label, .message_media_not_supported",
      ).length
    ) {
      media.push(["unsupported", "فقط در اپ تلگرام قابل مشاهده"]);
    }
    let mediaType = "";
    if (service) mediaType = "service";
    else if (media.length)
      mediaType = [...new Set(media.map(([kind]) => kind))].sort().join(",");
    else mediaType = "text";
    const meta = message.find(".tgme_widget_message_meta").first();
    const metaText = meta.text();
    const edited = /\bedited\b/i.test(metaText);
    const forwardedNode = message
      .find(".tgme_widget_message_forwarded_from_name")
      .first();
    const forwardedWrap = message
      .find(".tgme_widget_message_forwarded_from")
      .first();
    let forwardedFrom: string | null = null;
    if (forwardedNode.length || forwardedWrap.length) {
      const source = forwardedNode.length ? forwardedNode : forwardedWrap;
      forwardedFrom = source
        .text()
        .replace(/^Forwarded from\s*/i, "")
        .trim();
      if (forwardedNode.length && forwardedNode.attr("href"))
        forwardedFrom += ` (${forwardedNode.attr("href")})`;
    }
    const reply = message.find(".tgme_widget_message_reply").first();
    let replyTo: number | null = null;
    if (reply.length) {
      const idMatch = (reply.attr("href") || "").match(/\/(\d+)(?:\?|$)/);
      replyTo = idMatch ? Number(idMatch[1]) : null;
    }
    const forwardsText =
      message
        .find(".tgme_widget_message_forwards")
        .first()
        .attr("data-count") ||
      message.find(".tgme_widget_message_forwards").first().text();
    const repliesText =
      message.find(".tgme_widget_message_replies").first().attr("data-count") ||
      message.find(".tgme_widget_message_replies").first().text();
    const hashtags = [
      ...new Set(text.match(/#[\w\u0600-\u06ff]+/g) || []),
    ].sort();
    if (!stamp) return;
    posts.push({
      msgId,
      published: stamp.ms,
      date: stamp.text,
      text,
      mediaType: mediaType || "text",
      media: media.map(([kind, value]) => (value ? `${kind}: ${value}` : kind)),
      links,
      hashtags,
      views: parseCount(
        message.find(".tgme_widget_message_views").first().text(),
      ),
      forwards: parseCount(forwardsText),
      replies: parseCount(repliesText),
      author:
        message
          .find(".tgme_widget_message_from_author")
          .first()
          .text()
          .trim() || null,
      forwardedFrom,
      replyTo,
      edited,
      editDate: edited ? stamp.ms : null,
      groupedId: null,
      url: `https://t.me/${username}/${msgId}`,
    });
  });
  const more = page(".tme_messages_more[data-before]").first();
  const beforeValue = more.attr("data-before") || "";
  const before = /^\d+$/.test(beforeValue) ? Number(beforeValue) : null;
  return { info, posts, hasHistory, before };
}

/** True when the page says the channel/group has no public web preview (private, deleted or a group). */
export function noPreviewReason(preview: ParsedPreview): string | null {
  if (!preview.hasHistory || (!preview.posts.length && preview.info.isGroup)) {
    return preview.info.isGroup
      ? "گروه است و پیش‌نمایش وب ندارد؛ روش وب فقط برای کانال‌های عمومی کار می‌کند."
      : "پیش‌نمایش وب این کانال بسته است، خصوصی است یا حذف شده است.";
  }
  if (!preview.posts.length && !preview.info.title)
    return "یوزرنیم پیدا نشد یا صفحهٔ عمومی ندارد.";
  return null;
}
