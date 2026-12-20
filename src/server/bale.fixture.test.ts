import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBalePage } from "./bale";

describe("Bale real page fixture", () => {
  it("still parses a saved public Bale page", () => {
    const html = readFileSync(
      "src/server/fixtures/bale-elambarbitabar.html",
      "utf8",
    );
    const parsed = parseBalePage(html, "elambarbitabar");
    expect(parsed.issue).toBeNull();
    expect(parsed.info).not.toBeNull();
    expect(parsed.posts.length).toBeGreaterThan(0);
  });
});
