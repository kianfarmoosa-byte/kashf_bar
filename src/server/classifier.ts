// Rule-based Telegram post classifier and field extractor, ported from the
// kashfe_bar repository (freightmvp/normalize.py, extract.py, classify.py).
// It classifies a post as shipper demand, broker demand, supply/other or non-Persian
// and extracts the freight fields with a rule for every value (no guessing).
import {
  commodities,
  locations,
  type CommodityEntry,
  type LocationEntry,
} from "./gazetteer";

export type TgClass =
  "DEMAND_SHIPPER" | "DEMAND_BROKER" | "SUPPLY_OR_OTHER" | "NON_FA";

export type ExtractedFields = {
  origin: string;
  originText: string;
  originCountry: string;
  destination: string;
  destinationText: string;
  destinationCountry: string;
  commodity: string;
  commodityText: string;
  quantityT: number | null;
  volumeCbm: number | null;
  containers: number | null;
  containerSize: string;
  vehicles: number | null;
  vehicleType: string;
  mode: string;
  incoterm: string;
  hsCode: string;
  phones: string[];
  international: boolean;
  internationalReason: string;
  issuerName: string;
  readyDate: string;
};

export type Classification = {
  klass: TgClass | null;
  confidence: number | null;
  reasons: { demand: string[]; supply: string[]; broker: string[] };
  fields: ExtractedFields | null;
};

const CHAR_MAP: Record<string, string> = {
  ي: "ی",
  ى: "ی",
  ك: "ک",
  ة: "ه",
  ٱ: "ا",
  "٫": ".",
  "٬": ",",
  "\u00a0": " ",
  "\u2007": " ",
  "\u202f": " ",
  "\t": " ",
  "\r": "\n",
};
for (let i = 0; i < 10; i++) {
  CHAR_MAP[String.fromCharCode(0x06f0 + i)] = String(i);
  CHAR_MAP[String.fromCharCode(0x0660 + i)] = String(i);
}
const DROP = new Set<string>();
for (let c = 0x064b; c < 0x0660; c++) DROP.add(String.fromCharCode(c));
for (const c of [
  "\u0670",
  "\u0640",
  "\u200e",
  "\u200f",
  "\ufeff",
  "\u202a",
  "\u202b",
  "\u202c",
  "\u202d",
  "\u202e",
  "\u200d",
])
  DROP.add(c);

/** Normalize Persian text the same way as freightmvp/normalize.py: script variants, digits, spaces. */
export function normalizeRules(raw: string): string {
  const out: string[] = [];
  let prevSpace = false;
  let prevNewline = false;
  for (const original of raw || "") {
    if (DROP.has(original)) continue;
    const ch = CHAR_MAP[original] ?? original;
    if (ch === "\n") {
      if (prevNewline) continue;
      if (out.length && out[out.length - 1] === " ") out.pop();
      out.push("\n");
      prevNewline = true;
      prevSpace = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (prevSpace) continue;
      out.push(" ");
      prevSpace = true;
      continue;
    }
    out.push(ch);
    prevSpace = false;
    prevNewline = false;
  }
  return out.join("").trim();
}

/** Make spaces in a keyword tolerant to spaces or ZWNJ, as in the Python `kw`. */
const kw = (pattern: string) => pattern.replace(/ /g, "[\\s\\u200c]*");
const WB_L = "(?<![\\p{L}\\p{N}_])";
const WB_R = "(?![\\p{L}\\p{N}_])";
const wordRe = (pattern: string, flags = "iu") =>
  new RegExp(WB_L + kw(pattern) + WB_R, flags);
const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Compiled<T> = { rx: RegExp; entry: T };
function compile<T extends { names: string[] }>(entries: T[]): Compiled<T>[] {
  return entries.flatMap((entry) => {
    const parts = [
      ...new Set(
        entry.names.map((name) =>
          normalizeRules(String(name))
            .toLowerCase()
            .replace(/\u200c/g, " ")
            .replace(/آ/g, "ا"),
        ),
      ),
    ].sort((a, b) => b.length - a.length);
    return parts.filter(Boolean).map((part) => {
      const body =
        part.length >= 5
          ? [...part]
              .map((ch) =>
                ch === " "
                  ? "[\\s\\u200c]*"
                  : ch === "ا"
                    ? "[اآ]"
                    : escapeRegex(ch),
              )
              .join("[\\s\\u200c]*")
          : escapeRegex(part)
              .replace(/ /g, "[\\s\\u200c]*")
              .replace(/ا/g, "[اآ]");
      return { rx: new RegExp(WB_L + "(?:" + body + ")" + WB_R, "giu"), entry };
    });
  });
}
const LOCATIONS = compile<LocationEntry>(locations);
const COMMODITIES = compile<CommodityEntry>(commodities);

type Hit<T> = { entry: T; start: number; end: number; text: string };
function findEntries<T>(text: string, table: Compiled<T>[]): Hit<T>[] {
  const hits: Hit<T>[] = [];
  for (const { rx, entry } of table) {
    rx.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rx.exec(text))) {
      if (!match[0].length) {
        rx.lastIndex++;
        continue;
      }
      hits.push({
        entry,
        start: match.index,
        end: match.index + match[0].length,
        text: match[0],
      });
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const kept: Hit<T>[] = [];
  let end = -1;
  for (const hit of hits) {
    if (hit.start >= end) {
      kept.push(hit);
      end = hit.end;
    }
  }
  return kept;
}

// English/Persian mode keywords from freightmvp/extract.py
const MODE_KEYWORDS: Record<string, string[]> = {
  sea: ["دریایی", "کشتی", "لنج", "بارج", "فله دریایی", "کشتیرانی", "چارتر"],
  road: [
    "جاده ای",
    "حمل زمینی",
    "کامیون",
    "تریلی",
    "تریلر",
    "کفی",
    "چادری",
    "یخچالی",
    "بغلدار",
    "TIR",
    "CMR",
    "تی آی آر",
  ],
  rail: ["ریلی", "واگن", "قطار", "راه آهن"],
  air: ["هوایی", "ایرکارگو", "air cargo", "AWB", "بار هوایی"],
  multimodal: ["ترکیبی", "چندوجهی", "multimodal"],
};
const ORG_HEADS = [
  "شرکت",
  "سازمان",
  "اداره کل",
  "موسسه",
  "گروه صنعتی",
  "هلدینگ",
  "پتروشیمی",
  "فولاد",
  "مجتمع",
  "کارخانه",
  "بازرگانی",
];
const ORG_STOP = new Set([
  "در",
  "قصد",
  "دارد",
  "به",
  "با",
  "جهت",
  "برای",
  "نیاز",
  "نیازمند",
  "از",
  "که",
  "را",
  "و",
  "یک",
  "تعداد",
  "حمل",
  "مقدار",
  "مناقصه",
  "استعلام",
  "فراخوان",
  "اعلام",
  "می",
  "نماید",
  "دعوت",
  "شناسه",
  "تماس",
  "تلفن",
  "شماره",
  "کد",
  "آدرس",
  "واقع",
  "مستقر",
  "ایمیل",
  "همراه",
]);
const INTL_WORDS = [
  "بین المللی",
  "ترانزیت",
  "صادرات",
  "صادراتی",
  "واردات",
  "وارداتی",
  "ترخیص",
  "TIR",
  "CMR",
  "خارج از کشور",
  "گمرک",
];
const GATEWAY_WORDS = [
  "گمرک",
  "ترخیص",
  "مرز",
  "مرزی",
  "بندری",
  "اسکله",
  "خارج از کشور",
  "بین المللی",
  "صادرات",
  "صادراتی",
  "واردات",
  "وارداتی",
  "ترانزیت",
  "TIR",
  "CMR",
  "بازرگان",
  "دوغارون",
  "آستارا",
  "میرجاوه",
  "سرخس",
  "اینچه برون",
  "نوردوز",
  "باشماق",
  "پرویزخان",
  "خسروی",
  "شلمچه",
  "مهران",
  "تمرچین",
  "باجگیران",
  "لطف آباد",
  "جلفا",
  "ماهیرود",
];
const INCOTERMS = [
  "EXW",
  "FCA",
  "FAS",
  "FOB",
  "CFR",
  "CIF",
  "CPT",
  "CIP",
  "DAP",
  "DPU",
  "DDP",
];
const FA_MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

const FLEET_LABEL = /ناوگان\s*:/;
const FLEET_CONT = /^[ \t]*,/;
const VEH =
  "(?:بغلدار|چادری|کفی|تریلی|تانکر|یخچالی|کمپرسی|مسقف|کمرشکن|بونکر|خودرو بر|کانتینر بر|نیم لبه)";
const TRANSIT_TRUCK = new RegExp(
  "ترانزیت\\s*(?:(?:و|یا)\\s+)?(?:" +
    VEH +
    ")|(?:" +
    VEH +
    ")\\s*(?:و\\s+|یا\\s+)?ترانزیت|ترانزیت[ \\t]*(?=\\n|$)",
  "g",
);

/** Drop fleet catalogue lines so words like «ترانزیت» in a vehicle list do not mark a route international. */
export function withoutFleetLines(text: string): string {
  let result = text
    .split("\n")
    .filter((line) => !FLEET_CONT.test(line))
    .join("\n");
  let index = 0;
  for (;;) {
    const match = FLEET_LABEL.exec(result.slice(index));
    if (!match) break;
    const start = index + match.index;
    let k = start + match[0].length;
    while (k < result.length && " \n\t".includes(result[k])) k++;
    const paren = result.indexOf("(", k);
    let end: number | null = null;
    if (paren !== -1 && paren - k <= 40) {
      let depth = 0;
      for (let p = paren; p < result.length; p++) {
        depth += result[p] === "(" ? 1 : result[p] === ")" ? -1 : 0;
        if (depth === 0) {
          end = p + 1;
          break;
        }
      }
    }
    if (end === null) {
      const nl = result.indexOf("\n", start + match[0].length);
      end = nl === -1 ? result.length : nl;
    }
    result = result.slice(0, start) + result.slice(end);
    index = start;
  }
  return result.replace(TRANSIT_TRUCK, " ");
}

const ORIGIN_CUE = new RegExp(
  "(?:(?<![\\p{L}\\p{N}_])از|" +
    kw("مبدا") +
    "|" +
    kw("مبدأ") +
    "|مبد[أا]ء?|" +
    kw("بارگیری از") +
    "|" +
    kw("بارگیری") +
    ")\\s*[:：]?\\s*$",
  "u",
);
const DEST_CUE = new RegExp(
  "(?:(?<![\\p{L}\\p{N}_])به|(?<![\\p{L}\\p{N}_])تا|" +
    kw("مقصد") +
    "|" +
    kw("به مقصد") +
    "|" +
    kw("تخلیه") +
    "|" +
    kw("تحویل در") +
    ")\\s*[:：]?\\s*$",
  "u",
);
const ROUTE_LINK = /\s*(?:به|تا|-|–|—|←|→|>|\/)\s*/;

function route(text: string) {
  const locs = findEntries(text, LOCATIONS);
  const out: { origin?: Hit<LocationEntry>; destination?: Hit<LocationEntry> } =
    {};
  if (!locs.length) return out;
  let origin: Hit<LocationEntry> | undefined;
  let destination: Hit<LocationEntry> | undefined;
  for (const hit of locs) {
    const before = text.slice(Math.max(0, hit.start - 14), hit.start);
    if (!origin && ORIGIN_CUE.test(before)) origin = hit;
    else if (!destination && DEST_CUE.test(before)) destination = hit;
  }
  for (let i = 0; i < locs.length - 1; i++) {
    const a = locs[i];
    const b = locs[i + 1];
    if (
      new RegExp("^" + ROUTE_LINK.source + "$").test(text.slice(a.end, b.start))
    ) {
      if (!origin && (!destination || destination === b)) {
        origin = a;
        destination = b;
        break;
      }
    }
  }
  if (!origin && !destination) {
    for (let i = 0; i < locs.length - 1; i++) {
      const a = locs[i];
      const b = locs[i + 1];
      const gap = text.slice(a.end, b.start);
      if (gap && gap.trim() === "" && gap.length <= 6) {
        origin = a;
        destination = b;
        break;
      }
    }
  }
  const listDestination =
    !destination && /(?:مقصد ?ها|مقاصد)\s*[:：]/u.exec(text);
  if (listDestination) {
    const offset = listDestination.index + listDestination[0].length;
    const hit = findEntries(text.slice(offset), LOCATIONS)[0];
    if (hit)
      destination = {
        ...hit,
        start: hit.start + offset,
        end: hit.end + offset,
      };
  }
  const listOrigin = !origin && /مبد[أا]ء? ?ها\s*[:：]/u.exec(text);
  if (listOrigin) {
    const offset = listOrigin.index + listOrigin[0].length;
    const hit = findEntries(text.slice(offset), LOCATIONS)[0];
    if (hit)
      origin = { ...hit, start: hit.start + offset, end: hit.end + offset };
  }
  if (origin && destination && origin === destination) destination = undefined;
  out.origin = origin;
  out.destination = destination;
  return out;
}

// Recruitment and service lines are common footers in cargo channels. They must not
// count as a shipper demand, even when they contain words like «نیازمندیم» or «خدمات حمل».
const PROMO_LINE =
  /استخدام|جذب نیرو|به همکاری دعوت|منشی|کارمند|کارشناس|حسابدار|کارآموز|بازاریاب|جهت دفتر|تضمین درآمد|حقوق و مزایا|سابقه کار|تمام وقت|پاره وقت|کلیه خدمات|انجام کلیه (?:امور|خدمات)|خدمات (?:حمل|ترخیص|فورواردری|گمرکی|صادرات|واردات|باربری|بازرگانی)|صدور (?:بارنامه|بیمه)|بیمه بار|خرید و فروش|ثبت سفارش|مشاوره (?:صادرات|واردات|ترخیص|گمرکی)|فروش اقساطی/;
const LOAD_DETAIL =
  /بار داریم|نیازمند حمل|نیازمند بار|درخواست حمل|استعلام|مبد[أا]|مقصد|بارگیری|تخلیه|نوع بار|وزن بار/;

/** Drop recruitment/service lines so they cannot create a demand signal. */
export function withoutPromoLines(text: string): string {
  return text
    .split("\n")
    .filter((line) => !(PROMO_LINE.test(line) && !LOAD_DETAIL.test(line)))
    .join("\n")
    .trim();
}

const MULTI_HEADER = /مقاصد|مقصد ?ها|مبد[أا]ء? ?ها/u;
const NUMBERED_ITEM = /^\s*[0-9\u06f0-\u06f9]+\s*[-–—.):]/;
const ROUTE_STOP =
  /مقصد|نوع (?:بار|ماشین|خودرو)|وزن|زمان|آدرس|تماس|کرایه|ناوگان/;

/** True when a post lists more than one route (several origins or several destinations). */
export function hasMultipleRoutes(text: string): boolean {
  const origins = new Set<string>();
  const destinations = new Set<string>();
  for (const hit of findEntries(text, LOCATIONS)) {
    const before = text.slice(Math.max(0, hit.start - 14), hit.start);
    if (ORIGIN_CUE.test(before)) origins.add(hit.entry.id);
    else if (DEST_CUE.test(before)) destinations.add(hit.entry.id);
  }
  if (origins.size > 1 || destinations.size > 1) return true;
  const header = MULTI_HEADER.exec(text);
  if (!header) return false;
  const lines = text
    .slice(header.index + header[0].length)
    .split("\n")
    .slice(0, 14);
  const items: string[][] = [];
  for (const line of lines) {
    if (NUMBERED_ITEM.test(line)) {
      items.push(findEntries(line, LOCATIONS).map((hit) => hit.entry.id));
    } else if (items.length && ROUTE_STOP.test(line)) break;
  }
  if (items.length < 2) return false;
  const ids = new Set(items.flat());
  const sameDestination =
    ids.size === 1 && items.every((item) => item.length === 1);
  return !sameDestination;
}

function issuer(text: string): string {
  const rx = new RegExp(
    WB_L + "(?:" + ORG_HEADS.map(kw).join("|") + ")" + WB_R,
    "gu",
  );
  let match: RegExpExecArray | null;
  while ((match = rx.exec(text))) {
    const segment = text
      .slice(match.index + match[0].length, match.index + match[0].length + 80)
      .split(/[()،,.:؛;\[\]\n]/)[0];
    let end = 0;
    let count = 0;
    for (const token of segment.matchAll(/\S+/g)) {
      if (ORG_STOP.has(token[0]) || count >= 5) break;
      end = (token.index || 0) + token[0].length;
      count++;
    }
    if (count >= 1)
      return text
        .slice(match.index, match.index + match[0].length + end)
        .trim();
  }
  return "";
}

function parseNumber(value: string): number | null {
  const clean = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(value)
    ? value.replace(/,/g, "")
    : value.replace(/,/g, ".");
  const num = Number(clean);
  return Number.isFinite(num) ? num : null;
}

function findDate(text: string, published: Date | null): string {
  const ref =
    published && Number.isFinite(published.getTime()) ? published : new Date();
  const numeric = text.match(
    /(?<!\d)(1[34]\d{2}|20\d{2}|19\d{2})[/\-.](\d{1,2})[/\-.](\d{1,2})(?!\d)/,
  );
  if (numeric) {
    if (+numeric[1] < 1700)
      return `${numeric[1]}-${numeric[2].padStart(2, "0")}-${numeric[3].padStart(2, "0")} (jalali)`;
    const date = new Date(Date.UTC(+numeric[1], +numeric[2] - 1, +numeric[3]));
    if (Number.isFinite(date.getTime())) return date.toISOString().slice(0, 10);
  }
  const word = text.match(
    new RegExp(
      "(?<!\\d)(\\d{1,2})\\s*(" +
        FA_MONTHS.join("|") +
        ")(?:\\s*(?:ماه)?\\s*(1[34]\\d{2}))?",
    ),
  );
  if (word)
    return `${word[3] || ref.getFullYear()}/${FA_MONTHS.indexOf(word[2]) + 1}/${word[1]}`;
  const relative: Record<string, number> = {
    "پس فردا": 2,
    پسفردا: 2,
    فردا: 1,
    امروز: 0,
    "هفته آینده": 7,
    "هفته بعد": 7,
    "ماه آینده": 30,
  };
  for (const [phrase, days] of Object.entries(relative)) {
    if (wordRe(phrase).test(text))
      return new Date(ref.getTime() + days * 86400000)
        .toISOString()
        .slice(0, 10);
  }
  return "";
}

export function extractFields(raw: string): ExtractedFields {
  const text = normalizeRules(raw);
  const fields: ExtractedFields = {
    origin: "",
    originText: "",
    originCountry: "",
    destination: "",
    destinationText: "",
    destinationCountry: "",
    commodity: "",
    commodityText: "",
    quantityT: null,
    volumeCbm: null,
    containers: null,
    containerSize: "",
    vehicles: null,
    vehicleType: "",
    mode: "",
    incoterm: "",
    hsCode: "",
    phones: [],
    international: false,
    internationalReason: "",
    issuerName: "",
    readyDate: "",
  };
  const phones = new Set<string>();
  for (const match of text.matchAll(
    /(?<![\d+])(?:\+98|0098|0)?\s?(9\d{2})[\s-]?(\d{3})[\s-]?(\d{4})(?!\d)/g,
  ))
    phones.add("0" + match[1] + match[2] + match[3]);
  for (const match of text.matchAll(/(?<!\d)(0[1-8]\d)[\s-]?(\d{8})(?!\d)/g))
    phones.add(match[1] + "-" + match[2]);
  fields.phones = [...phones];

  const hs = text.match(
    /(?:(?:کد[\s\u200c]*(?:تعرفه|HS))|HS\s*code|HS|تعرفه)\s*[:：]?\s*(\d{4}(?:[.\s]?\d{2}){0,3})(?!\d)/i,
  );
  if (hs) fields.hsCode = hs[1].replace(/\D/g, "");
  const incoterm = new RegExp(
    "(?<![A-Za-z])(" + INCOTERMS.join("|") + ")(?![A-Za-z])",
    "i",
  ).exec(text);
  if (incoterm) fields.incoterm = incoterm[1].toUpperCase();

  const mass = text.match(
    /(?<![\d.])(\d+(?:[.,]\d+)?)\s*(تن|ton(?:ne)?s?|MT|کیلوگرم|کیلو|kg)(?:ی)?(?![\p{L}])/iu,
  );
  if (mass) {
    const value = parseNumber(mass[1]);
    if (value !== null)
      fields.quantityT = /کیلو|kg/i.test(mass[2])
        ? Math.round(value) / 1000
        : value;
  }
  const volume = text.match(
    /(?<![\d.])(\d+(?:[.,]\d+)?)\s*(متر[\s\u200c]*مکعب|CBM|cbm)(?![\p{L}])/iu,
  );
  if (volume) fields.volumeCbm = parseNumber(volume[1]);
  const container = text.match(
    /(?<!\d)(\d{1,3})\s*(?:[x×]\s*)?(?:دستگاه[\s\u200c]*)?(?:کانتینر[\s\u200c]*)?(20|40|45)\s*(?:فوت|فیت|ft|FT|')\s*(HC|hc|های[\s\u200c]*کیوب)?/,
  );
  if (container) {
    fields.containers = Number(container[1]);
    fields.containerSize = container[2] + (container[3] ? "HC" : "");
  } else {
    const plain = text.match(
      /(?<![\d.])(\d{1,3})\s*(?:دستگاه[\s\u200c]*)?کانتینر/,
    );
    if (plain) fields.containers = Number(plain[1]);
  }
  const vehicle = text.match(
    /(?<![\d.])(\d{1,3})\s*(?:دستگاه[\s\u200c]*)?(کامیون|تریلی|تریلر|واگن)/,
  );
  if (vehicle) {
    fields.vehicles = Number(vehicle[1]);
    fields.vehicleType = vehicle[2];
  }

  const { origin, destination } = route(text);
  if (origin) {
    fields.origin = origin.entry.id;
    fields.originText = origin.text;
    fields.originCountry = origin.entry.country;
  }
  if (destination) {
    fields.destination = destination.entry.id;
    fields.destinationText = destination.text;
    fields.destinationCountry = destination.entry.country;
  }

  const commodity = findEntries(text, COMMODITIES)[0];
  if (commodity) {
    fields.commodity = commodity.entry.id;
    fields.commodityText = commodity.text;
  }

  let bestMode = "";
  let bestCount = 0;
  for (const [mode, words] of Object.entries(MODE_KEYWORDS)) {
    const count = words.reduce(
      (total, word) => total + (wordRe(word).test(text) ? 1 : 0),
      0,
    );
    if (count > bestCount) {
      bestMode = mode;
      bestCount = count;
    }
  }
  if (bestMode) fields.mode = bestMode;
  else if (fields.containers) fields.mode = "sea";

  fields.issuerName = issuer(text);
  fields.readyDate = findDate(text, null); // kept in the summary for Telegram tables

  // International test from freightmvp/classify.py: location countries first, then keywords.
  const foreignLocation = [origin, destination].some(
    (hit) => hit && hit.entry.country && hit.entry.country !== "IR",
  );
  const countries = new Set<string>();
  for (const hit of [origin, destination]) {
    if (!hit) continue;
    if (hit.entry.country) countries.add(hit.entry.country);
    if (hit.entry.type === "border" && hit.entry.neighbor)
      countries.add(hit.entry.neighbor);
  }
  const anyForeign = [...countries].some((country) => country !== "IR");
  const body = withoutFleetLines(text);
  if (foreignLocation || (anyForeign && (origin || destination))) {
    fields.international = true;
    fields.internationalReason = "مکان خارج از ایران";
  } else if (fields.incoterm) {
    fields.international = true;
    fields.internationalReason = "اینکوترمز";
  } else {
    const keyword = INTL_WORDS.find((word) => wordRe(word).test(body));
    if (keyword) {
      fields.international = true;
      fields.internationalReason = `کلیدواژه «${keyword}»`;
    } else if (wordRe("کانتینر").test(body)) {
      if (body.includes("بندر")) {
        fields.international = true;
        fields.internationalReason = "کانتینر + بندر";
      } else {
        const gateway = GATEWAY_WORDS.find((word) => wordRe(word).test(body));
        if (gateway) {
          fields.international = true;
          fields.internationalReason = `کانتینر + ${gateway}`;
        }
      }
    }
  }
  return fields;
}

// ------------------------------------------------------------------ classification
type Rule = [string, number];
// Demand rules need a freight request phrase. Generic words like «نیازمندیم»,
// «جهت حمل» or «قیمت پیشنهادی» alone are not a shipper demand.
const DEMAND: Rule[] = [
  ["نیازمند (?:حمل|بار|باربری|بارگیری|ترابری|محموله|سرویس حمل)", 2.0],
  [
    "نیازمند (?:کامیون|تریلی|تریلر|خاور|نیسان|وانت|ماشین|کامیونت|کشنده|واگن|تانکر|کانتینر) (?:برای|جهت) (?:حمل|بار)",
    2.0,
  ],
  ["نیاز به (?:حمل|بار|کامیون|تریلی|تریلر|خاور|نیسان|وانت|ماشین|واگن)", 2.0],
  ["استعلام (?:نرخ|قیمت|حمل)", 2.0],
  ["دعوت به مناقصه", 2.0],
  ["مناقصه", 1.5],
  ["فراخوان (?:حمل|بار|مناقصه|استعلام)", 1.5],
  ["درخواست حمل", 2.0],
  ["بار (?:داریم|موجود است|آماده است)", 1.0],
  ["حمل (?:می خواهیم|میخواهیم)", 2.0],
  ["ارسال بار", 1.0],
];
const SUPPLY: Rule[] = [
  ["پذیرش بار", 2.5],
  ["قبول بار", 2.5],
  ["ناوگان آماده", 2.0],
  ["کامیون خالی", 2.5],
  ["ظرفیت خالی", 2.0],
  ["بار برگشت", 1.5],
  ["اعلام آمادگی", 1.0],
  ["آماده حمل بار شما", 2.5],
  ["انجام کلیه امور", 1.5],
  ["خدمات (?:ترخیص|حمل|فورواردری|گمرکی|صادرات|واردات|باربری)", 1.5],
  ["با بهترین نرخ", 1.5],
  ["همه مسیرها", 1.0],
  ["نمایندگی (?:حمل|کشتیرانی)", 1.0],
  ["رزرو (?:فضا|کانتینر) (?:برای|جهت) شما", 2.0],
  ["استخدام|جذب نیرو|به همکاری دعوت", 2.0],
];
const BROKER: Rule[] = [
  ["کمیسیون", 2.0],
  ["واسطه", 1.5],
  ["دلال", 2.0],
  ["پورسانت", 2.0],
];
const VEHICLE = /(?:کامیون|تریلی|تریلر|ناوگان|ماشین|کشنده|واگن)/;

function score(text: string, table: Rule[]): [number, string[]] {
  let total = 0;
  const why: string[] = [];
  for (const [pattern, weight] of table) {
    if (wordRe(pattern).test(text)) {
      total += weight;
      why.push(pattern);
    }
  }
  return [total, why];
}

export function classifyRules(raw: string): Classification {
  const text = normalizeRules(raw);
  if (!text)
    return {
      klass: null,
      confidence: null,
      reasons: { demand: [], supply: [], broker: [] },
      fields: null,
    };
  const letters = text.match(/\p{L}/gu) || [];
  const arabic = letters.filter((letter) =>
    /[\u0600-\u06ff]/.test(letter),
  ).length;
  if (letters.length && arabic / letters.length < 0.3) {
    return {
      klass: "NON_FA",
      confidence: null,
      reasons: { demand: [], supply: [], broker: [] },
      fields: null,
    };
  }
  const fields = extractFields(raw);
  const body = withoutPromoLines(text);
  const multi = hasMultipleRoutes(text);
  let [d, whyD] = score(body, DEMAND);
  let [s, whyS] = score(body, SUPPLY);
  const [b, whyB] = score(body, BROKER);
  const readyRx = new RegExp(WB_L + kw("آماده بارگیری") + WB_R, "giu");
  let match: RegExpExecArray | null;
  while ((match = readyRx.exec(body))) {
    const before = body.slice(Math.max(0, match.index - 25), match.index);
    if (VEHICLE.test(before)) {
      s += 2.5;
      whyS.push("وسیله نقلیه آماده بارگیری");
    } else if (/(?<![\p{L}\p{N}_])بار(?![\p{L}\p{N}_])/u.test(before)) {
      d += 1;
      whyD.push("بار آماده بارگیری");
    }
  }
  if (
    !multi &&
    d === 0 &&
    s === 0 &&
    fields.origin &&
    fields.destination &&
    (fields.quantityT ||
      fields.vehicles ||
      fields.containers ||
      fields.volumeCbm)
  ) {
    d += 1.5;
    whyD.push("مسیر و مقدار بدون نشانه عرضه");
  }
  if (multi) {
    whyS.push("پیام چند مسیر دارد و تقاضای یک مسیر نیست");
    return {
      klass: "SUPPLY_OR_OTHER",
      confidence: Math.round((1 / (1 + Math.exp(-0.6))) * 1000) / 1000,
      reasons: { demand: [], supply: whyS, broker: whyB },
      fields,
    };
  }
  const reasons = { demand: whyD, supply: whyS, broker: whyB };
  if (s - d >= 1 || (d === 0 && s > 0)) {
    return {
      klass: "SUPPLY_OR_OTHER",
      confidence:
        Math.round((1 / (1 + Math.exp(-1.2 * (s - d)))) * 1000) / 1000,
      reasons,
      fields,
    };
  }
  if (d > 0) {
    const klass: TgClass =
      b >= 2 && !fields.issuerName ? "DEMAND_BROKER" : "DEMAND_SHIPPER";
    return {
      klass,
      confidence:
        Math.round((1 / (1 + Math.exp(-1.2 * (d - s)))) * 1000) / 1000,
      reasons,
      fields,
    };
  }
  return {
    klass: "SUPPLY_OR_OTHER",
    confidence: Math.round((1 / (1 + Math.exp(-0.6))) * 1000) / 1000,
    reasons,
    fields,
  };
}
