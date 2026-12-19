// تشخیص اسپم و ربات در متن پیام‌ها و شناسه‌های کانال.
export type SpamResult = {
  isSpam: boolean;
  score: number;
  reasons: string[];
};

export function detectSpam(text: string): SpamResult {
  const reasons: string[] = [];
  let score = 0;
  const t = (text || "").trim();
  if (!t) return { isSpam: true, score: 1, reasons: ["متن خالی"] };

  if (/(.)\1{6,}/.test(t)) {
    score += 0.3;
    reasons.push("تکرار کاراکتر");
  }
  const links = t.match(/https?:\/\/\S+/g) || [];
  if (links.length >= 4) {
    score += 0.3;
    reasons.push("لینک‌های فراوان");
  }
  const phones = t.match(/\d{9,}/g) || [];
  if (phones.length >= 3) {
    score += 0.2;
    reasons.push("شماره‌های متعدد");
  }
  if (
    /کسب درآمد|پولدار|رایگان|free money|subscribe|join (?:us|now)|t\.me\/\w+bot/i.test(
      t,
    )
  ) {
    score += 0.25;
    reasons.push("تبلیغ");
  }
  const upper = (t.match(/[A-Z]/g) || []).length;
  if (upper / Math.max(t.length, 1) > 0.6 && t.length > 20) {
    score += 0.2;
    reasons.push("حروف بزرگ");
  }
  if (t.length < 8) score += 0.1;
  const isSpam = score >= 0.5;
  return { isSpam, score: Math.round(score * 100) / 100, reasons };
}

export function isBotUsername(username: string): boolean {
  return /bot$/i.test((username || "").trim());
}

export function spamScore(texts: string[]): number {
  if (!texts.length) return 0;
  const spam = texts.filter((t) => detectSpam(t).isSpam).length;
  return Math.round((spam / texts.length) * 100) / 100;
}
