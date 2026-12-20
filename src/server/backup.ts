import fs from "node:fs";
import path from "node:path";
import { db } from "../../db/index";
import { events, messages, sources, telegramPosts } from "../../db/schema";

const backupPath = path.join(process.cwd(), "data", "backup.json");

type BackupData = {
  sources: unknown[];
  messages: unknown[];
  telegramPosts: unknown[];
  events: unknown[];
};

export async function backupData() {
  try {
    const [sourceRows, messageRows, postRows, eventRows] = await Promise.all([
      db.select().from(sources),
      db.select().from(messages),
      db.select().from(telegramPosts),
      db.select().from(events),
    ]);
    const data: BackupData = {
      sources: sourceRows,
      messages: messageRows,
      telegramPosts: postRows,
      events: eventRows,
    };
    fs.mkdirSync(path.dirname(backupPath), { recursive: true });
    fs.writeFileSync(backupPath, JSON.stringify(data), "utf8");
  } catch {
    // Backup must never break monitoring.
  }
}

export async function restoreData() {
  try {
    if (!fs.existsSync(backupPath)) return;
    const raw = fs.readFileSync(backupPath, "utf8");
    if (!raw.trim()) return;
    const data = JSON.parse(raw) as BackupData;
    const existing = await db.select({ id: sources.id }).from(sources).limit(1);
    // If sources already exist, assume the database is populated.
    if (existing.length) return;
    if (Array.isArray(data.sources) && data.sources.length)
      await db
        .insert(sources)
        .values(data.sources as any)
        .onConflictDoNothing();
    if (Array.isArray(data.messages) && data.messages.length)
      await db
        .insert(messages)
        .values(data.messages as any)
        .onConflictDoNothing();
    if (Array.isArray(data.telegramPosts) && data.telegramPosts.length)
      await db
        .insert(telegramPosts)
        .values(data.telegramPosts as any)
        .onConflictDoNothing();
    if (Array.isArray(data.events) && data.events.length)
      await db
        .insert(events)
        .values(data.events as any)
        .onConflictDoNothing();
  } catch {
    // Restore must never break startup.
  }
}
