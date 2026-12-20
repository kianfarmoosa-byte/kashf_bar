import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../db/index", () => ({ db: {} }));
vi.mock("../../db/schema", () => ({}));
import { InputError, validateSource } from "./monitor";

function balePage(payload: unknown): string {
  const text = JSON.stringify(payload);
  return `<html><body><script>self.__next_f.push([1,${JSON.stringify(text)}])</script></body></html>`;
}

const group = {
  peer: { type: 2, id: 12345 },
  title: "کانال بار",
  members: 5000,
  isChannel: true,
  nick: "barchan",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("validateSource", () => {
  it("accepts a valid Bale source", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            balePage({
              group,
              messages: [
                {
                  rid: "1",
                  date: 1797000000000,
                  message: { textMessage: { text: "بار" } },
                },
              ],
            }),
            { status: 200 },
          ),
      ),
    );
    await expect(validateSource("ble:barchan")).resolves.toBeUndefined();
  });

  it("rejects a Bale source whose parser cannot find the page data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<html><body>new site</body></html>", { status: 200 }),
      ),
    );
    await expect(validateSource("ble:barchan")).rejects.toThrow(InputError);
    await expect(validateSource("ble:barchan")).rejects.toThrow(
      /ساختار صفحهٔ بله/,
    );
  });

  it("rejects a Bale source that returns HTTP 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("missing", { status: 404 })),
    );
    await expect(validateSource("ble:barchan")).rejects.toThrow(InputError);
    await expect(validateSource("ble:barchan")).rejects.toThrow(/HTTP 404/);
  });

  it("accepts a Telegram source with a visible title", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            '<html><body><div class="tgme_channel_info_header_title">کانال بار</div></body></html>',
            { status: 200 },
          ),
      ),
    );
    await expect(validateSource("tg:validchannel")).resolves.toBeUndefined();
  });

  it("rejects a Telegram source without a visible title or posts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response("<html><body></body></html>", { status: 200 }),
      ),
    );
    await expect(validateSource("tg:missingchannel")).rejects.toThrow(
      InputError,
    );
    await expect(validateSource("tg:missingchannel")).rejects.toThrow(
      /کانال تلگرام پیدا نشد/,
    );
  });
});
