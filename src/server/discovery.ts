// کشف خودکار کانال‌ها/خوراک‌های جدید از متن پیام‌ها.
export type DiscoveredChannel = {
  username: string;
  mentions: number;
};

export function discoverChannels(
  texts: string[],
  known: Iterable<string> = [],
): DiscoveredChannel[] {
  const knownSet = new Set(Array.from(known).map((k) => k.toLowerCase()));
  const counts = new Map<string, number>();
  const re = /(?:t\.me\/(?:s\/)?|@)([a-z][a-z0-9_]{4,31})/gi;
  for (const text of texts) {
    if (!text) continue;
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) {
      const u = m[1].toLowerCase();
      if (u.endsWith("bot")) continue;
      if (knownSet.has(u)) continue;
      counts.set(u, (counts.get(u) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([username, mentions]) => ({ username, mentions }))
    .sort((a, b) => b.mentions - a.mentions);
}

export function discoverFromPosts(
  posts: { text: string; forwardedFrom?: string | null }[],
  known: Iterable<string> = [],
): DiscoveredChannel[] {
  const texts = posts.map((p) =>
    [p.text, p.forwardedFrom].filter(Boolean).join(" "),
  );
  return discoverChannels(texts, known);
}
