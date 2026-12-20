import { afterEach, describe, expect, it, vi } from "vitest";
import {
  advanceBaleCursor,
  applyBaleHistoryPage,
  BaleError,
  baleIssueMessage,
  fetchBaleHistory,
  parseBaleHistory,
  parseBalePage,
} from "./bale";

function htmlWith(payload: unknown): string {
  const text = JSON.stringify(payload);
  return `<html><body><script>self.__next_f.push([1,${JSON.stringify(text)}])</script></body></html>`;
}

const group = {
  peer: { type: 2, id: 12345 },
  title: "کانال بار",
  description: "اعلام بار روزانه",
  members: 5000,
  isChannel: true,
  nick: "barchan",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Bale page parser", () => {
  it("reads group info, text and caption posts", () => {
    const html = htmlWith({
      group,
      messages: [
        {
          rid: "111",
          date: 1797000000000,
          viewCount: 42,
          type: "TEXT",
          message: {
            textMessage: {
              text: "بار داریم از تهران به مشهد #بار https://x.example/1",
            },
          },
        },
        {
          rid: "222",
          date: 1797000001000,
          type: "DOCUMENT",
          message: {
            documentMessage: {
              name: "x.pdf",
              url: "https://file.example/x.pdf",
              caption: { text: "اعلام بار پیوست" },
            },
          },
        },
      ],
    });
    const parsed = parseBalePage(html, "barchan");
    expect(parsed.issue).toBeNull();
    expect(parsed.info).toMatchObject({
      peer: { type: 2, id: 12345 },
      title: "کانال بار",
      subscribers: 5000,
      username: "barchan",
      isChannel: true,
    });
    expect(parsed.posts).toHaveLength(2);
    const first = parsed.posts[0];
    expect(first.text).toContain("بار داریم");
    expect(first.links).toEqual(["https://x.example/1"]);
    expect(first.hashtags).toEqual(["#بار"]);
    expect(first.views).toBe(42);
    expect(first.url).toBe("https://ble.ir/barchan/111/1797000000000");
    expect(first.msgId).toBeGreaterThan(0);
    const second = parsed.posts[1];
    expect(second.text).toBe("اعلام بار پیوست");
    expect(second.mediaType).toContain("document");
    expect(second.media[0]).toContain("x.pdf");
    expect(second.msgId).not.toBe(first.msgId);
  });

  it("accepts a public page with an empty message list", () => {
    const parsed = parseBalePage(htmlWith({ group, messages: [] }), "barchan");
    expect(parsed.issue).toBeNull();
    expect(parsed.posts).toEqual([]);
  });

  it("reports a parser change instead of returning an empty page", () => {
    const noPayload = parseBalePage("<html><body>new site</body></html>", "x");
    expect(noPayload.issue).toBe("no_payload");
    expect(baleIssueMessage(noPayload.issue!)).toContain("ساختار صفحهٔ بله");

    expect(parseBalePage(htmlWith({ messages: [] }), "x").issue).toBe(
      "no_group",
    );
    expect(parseBalePage(htmlWith({ group }), "x").issue).toBe("no_messages");
    expect(
      parseBalePage(htmlWith({ group, messages: [{ foo: 1 }] }), "x").issue,
    ).toBe("unreadable_messages");
    expect(baleIssueMessage("unreadable_messages")).toContain(
      "قابل خواندن نیستند",
    );
  });

  it("skips history items without an id or date", () => {
    const posts = parseBaleHistory(
      [
        {
          rid: "1",
          date: 1797000000000,
          message: { textMessage: { text: "یک" } },
        },
        { rid: "", date: 1797000000001, message: {} },
        { rid: "2", date: "bad", message: {} },
      ],
      "barchan",
    );
    expect(posts).toHaveLength(1);
    expect(posts[0].text).toBe("یک");
  });
});

describe("Bale cursor logic", () => {
  const cutoff = 1_000_000;

  it("initializes hi_mark, lo_mark and backfill state from the first preview", () => {
    const recent = advanceBaleCursor(
      { hiMark: null, loMark: null, backfillDone: false },
      [{ published: 2_000_000 }, { published: 3_000_000 }] as never,
      cutoff,
    );
    expect(recent).toEqual({
      hiMark: 3_000_000,
      loMark: 2_000_000,
      backfillDone: false,
    });
    const old = advanceBaleCursor(
      { hiMark: null, loMark: null, backfillDone: false },
      [{ published: 500_000 }] as never,
      cutoff,
    );
    expect(old).toEqual({
      hiMark: 500_000,
      loMark: 500_000,
      backfillDone: true,
    });
    const empty = advanceBaleCursor(
      { hiMark: null, loMark: null, backfillDone: false },
      [],
      cutoff,
    );
    expect(empty.backfillDone).toBe(true);
  });

  it("moves hi_mark up and lo_mark down on later previews", () => {
    const next = advanceBaleCursor(
      { hiMark: 3_000_000, loMark: 2_000_000, backfillDone: false },
      [{ published: 4_000_000 }, { published: 1_500_000 }] as never,
      cutoff,
    );
    expect(next).toEqual({
      hiMark: 4_000_000,
      loMark: 1_500_000,
      backfillDone: false,
    });
    const unchanged = advanceBaleCursor(
      { hiMark: 3_000_000, loMark: 2_000_000, backfillDone: false },
      [],
      cutoff,
    );
    expect(unchanged).toEqual({
      hiMark: 3_000_000,
      loMark: 2_000_000,
      backfillDone: false,
    });
  });

  it("pages history below lo_mark and stops at the cutoff or an empty page", () => {
    const cursor = {
      hiMark: 3_000_000,
      loMark: 2_000_000,
      backfillDone: false,
    };
    const first = applyBaleHistoryPage(
      cursor,
      2_000_000,
      [
        { published: 2_000_000 },
        { published: 1_800_000 },
        { published: 1_500_000 },
      ] as never,
      cutoff,
    );
    expect(first.older.map((post) => post.published)).toEqual([
      1_800_000, 1_500_000,
    ]);
    expect(first.cursor).toEqual({
      hiMark: 3_000_000,
      loMark: 1_500_000,
      backfillDone: false,
    });
    expect(first.done).toBe(false);

    const empty = applyBaleHistoryPage(
      first.cursor,
      1_500_000,
      [{ published: 1_500_000 }] as never,
      cutoff,
    );
    expect(empty.older).toEqual([]);
    expect(empty.done).toBe(true);
    expect(empty.cursor.backfillDone).toBe(true);
    expect(empty.cursor.loMark).toBe(1_500_000);

    const below = applyBaleHistoryPage(
      first.cursor,
      1_500_000,
      [{ published: 900_000 }] as never,
      cutoff,
    );
    expect(below.older).toHaveLength(1);
    expect(below.done).toBe(true);
    expect(below.cursor.loMark).toBe(900_000);
    expect(below.cursor.backfillDone).toBe(true);
  });
});

describe("Bale history endpoint failures", () => {
  it("surfaces a changed history response as a BaleError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response(JSON.stringify({ data: {} }), { status: 200 }),
      ),
    );
    await expect(
      fetchBaleHistory({ type: 2, id: 1 }, 1000, "barchan"),
    ).rejects.toThrow(/ساختار پاسخ تاریخچهٔ بله تغییر کرده است/);

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ history: [{ foo: 1 }] }), {
            status: 200,
          }),
      ),
    );
    await expect(
      fetchBaleHistory({ type: 2, id: 1 }, 1000, "barchan"),
    ).rejects.toThrow(/قابل خواندن نیستند/);
  });

  it("surfaces an HTTP failure from the history endpoint", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("error", { status: 503 })),
    );
    await expect(
      fetchBaleHistory({ type: 2, id: 1 }, 1000, "barchan"),
    ).rejects.toThrow(BaleError);
    await expect(
      fetchBaleHistory({ type: 2, id: 1 }, 1000, "barchan"),
    ).rejects.toThrow(/HTTP 503/);
  });

  it("returns parsed posts on a normal history response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              history: [
                {
                  rid: "55",
                  date: 1797000000000,
                  message: { textMessage: { text: "بار جدید" } },
                },
              ],
            }),
            { status: 200 },
          ),
      ),
    );
    const posts = await fetchBaleHistory({ type: 2, id: 1 }, 1000, "barchan");
    expect(posts).toHaveLength(1);
    expect(posts[0].text).toBe("بار جدید");
  });
});
