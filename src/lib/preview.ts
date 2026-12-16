import { hour, type Analysis, type Freight } from "./freight";

const routes = [
  ["تهران", "اصفهان", "ورق فولادی", "تریلی کفی", "۲۴", "اعلام بار تهران"],
  ["بندرعباس", "تهران", "لوازم خانگی", "تریلی چادری", "۲۲", "بار جنوب"],
  ["تبریز", "باکو", "مواد غذایی", "یخچالی", "۱۸", "ترانزیت آذربایجان"],
  ["مشهد", "تهران", "زعفران", "خاور مسقف", "۴", "اعلام بار خراسان"],
  ["اصفهان", "شیراز", "میلگرد", "کفی", "۲۵", "بار اصفهان"],
  ["اهواز", "بغداد", "سیمان", "تریلی چادری", "۲۴", "بار غرب"],
  ["تهران", "تبریز", "قطعات خودرو", "کامیون جفت", "۱۵", "بار سراسری"],
  ["شیراز", "بندرعباس", "میوه", "یخچالی", "۲۰", "بار فارس"],
  ["مشهد", "هرات", "کاشی", "کفی", "۲۱", "بار شرق"],
  ["تهران", "اهواز", "تجهیزات صنعتی", "چادری", "۱۹", "کانون بار"],
  ["کرمان", "مشهد", "پسته", "کامیون تک", "۱۰", "اعلام بار کرمان"],
  ["کرمان", "بندرعباس", "سنگ آهن", "کمپرسی", "۲۲", "بار جنوب"],
  ["رشت", "تهران", "برنج", "مسقف", "۱۵", "اعلام بار شمال"],
  ["یزد", "تهران", "سرامیک", "تریلی کفی", "۲۳", "بار کویر"],
  ["اصفهان", "مشهد", "آهن", "کفی", "۲۲", "بار اصفهان"],
  ["تبریز", "اربیل", "مواد غذایی", "یخچالی", "۱۶", "بار مرزی"],
];

export function preview(now: number): Freight[] {
  const cadence = [26, 37, 28, 50, 43, 32, 38, 24, 18, 25, 14, 19];
  const rows: Freight[] = [];
  for (let bin = 0; bin < 84; bin++) {
    const volume = Math.round(
      cadence[bin % 12] * (1 - Math.floor(bin / 12) * 0.053),
    );
    for (let position = 0; position < volume; position++) {
      const serial = rows.length;
      const [origin, destination, product, vehicle, tons, sourceName] =
        routes[(serial + bin * 3) % routes.length];
      const published =
        now - (bin * 120 + 2 + Math.floor((position * 116) / volume)) * 60000;
      const scope = ["باکو", "بغداد", "هرات", "اربیل"].includes(destination)
        ? "international"
        : "domestic";
      const expires = published + (scope === "international" ? 32 : 18) * hour;
      const status =
        expires <= now
          ? "expired"
          : serial % 8 === 3
            ? "review"
            : serial % 7 === 6
              ? "closed"
              : "active";
      const id = `preview:${serial}`;
      const weight = `${tons} تن`;
      const analysis: Analysis = {
        origin,
        destination,
        scope,
        product,
        vehicle,
        weight,
        phone: "",
        expires,
        hardDeadline: false,
        status,
        fingerprint: id,
        score:
          status === "review" ? 59 : [96, 92, 89, 78, 94, 86, 87][serial % 7],
        reasons: [
          "مسیر و مشخصات محموله در متن نمونه آمده است.",
          "مهلت برآوردی است و باید با صاحب بار بررسی شود.",
        ],
      };
      rows.push({
        ...analysis,
        analysis,
        id,
        text: `اعلام بار از ${origin} به ${destination}، ${weight} ${product}، ${vehicle} نیاز داریم.`,
        published,
        source: "preview",
        sourceName,
        url: "",
        saved: false,
        verdict: null,
        reviewed: null,
        confirmed: false,
        copies: 1,
        note: "",
      });
    }
  }
  return rows;
}
