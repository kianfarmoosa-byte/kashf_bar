import { useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ClipboardList,
  ExternalLink,
  FileText,
  Search,
  Send,
  Truck,
} from "lucide-react";
import {
  ago,
  digits,
  fa,
  normalize,
  stateLabels,
  type Freight,
} from "../lib/freight";
import type { Filter } from "./Charts";

export const filters: Record<Filter, string> = {
  all: "همه وضعیت‌ها",
  active: "فعال",
  new: "جدید در ۲۴ ساعت",
  review: "نیازمند بررسی",
  international: "بین‌المللی فعال",
  expired: "منقضی",
  closed: "بسته",
  other: "غیرتقاضا",
  signal: "نشانه بازار",
};

export function Status({ item }: { item: Freight }) {
  return (
    <span className={`state ${item.status}`}>
      <i />
      {item.confirmed ? "تأیید شده" : stateLabels[item.status]}
    </span>
  );
}

export function download(rows: Freight[], sample: boolean) {
  const table = [
    [
      "مبدأ",
      "مقصد",
      "کالا",
      "وزن",
      "ناوگان",
      "وضعیت",
      "امتیاز",
      "منبع",
      "زمان انتشار UTC",
      "پایان اعتبار UTC",
      "پیوند",
      "یادداشت",
    ],
    ...rows.map((item) => [
      item.origin,
      item.destination,
      item.product,
      item.weight,
      item.vehicle,
      stateLabels[item.status],
      String(item.score),
      item.sourceName,
      new Date(item.published).toISOString(),
      new Date(item.expires).toISOString(),
      item.url,
      item.note,
    ]),
  ];
  const csv = table
    .map((row) =>
      row
        .map(
          (field) =>
            `"${field.replace(/^\s*[=+@-]/, (value) => "'" + value).replace(/"/g, '""')}"`,
        )
        .join(","),
    )
    .join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
  );
  link.download = `kashfbar-${sample ? "sample-" : ""}${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

type BoardProps = {
  rows: Freight[];
  now: number;
  compact: boolean;
  open: (item: Freight) => void;
  save: (item: Freight) => void;
  all: () => void;
  filter: Filter;
  change: (value: Filter) => void;
  search: string;
  query: (value: string) => void;
  scope: string;
  region: (scope: string) => void;
  add: () => void;
  saved: boolean;
};
export function Board({
  rows,
  now,
  compact,
  open,
  save,
  all,
  filter,
  change,
  search,
  query,
  scope,
  region,
  add,
  saved,
}: BoardProps) {
  const [limit, setLimit] = useState(30);
  return (
    <section className="panel board">
      <div className="panel-heading">
        <h2>
          <ClipboardList />
          {compact ? "جدیدترین تقاضاها" : "فهرست تقاضاها"}
          {!compact && <small>{fa(rows.length)} مورد</small>}
        </h2>
        {compact ? (
          <button className="text-button" onClick={all}>
            مشاهده همه <ArrowLeft />
          </button>
        ) : (
          <button className="text-button" onClick={add}>
            ورود پیام <FileText />
          </button>
        )}
      </div>
      {!compact && (
        <div className="filters">
          <label className="search">
            <Search />
            <input
              placeholder="جستجوی شهر، نوع بار، ناوگان یا منبع"
              value={search}
              onChange={(event) => query(event.target.value)}
            />
          </label>
          <select
            aria-label="محدوده حمل"
            value={scope}
            onChange={(event) => region(event.target.value)}
          >
            <option value="">همه مسیرها</option>
            <option value="domestic">داخلی</option>
            <option value="international">بین‌المللی</option>
          </select>
          <select
            aria-label="وضعیت"
            value={filter}
            onChange={(event) => change(event.target.value as Filter)}
          >
            {Object.entries(filters).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>مسیر حمل</th>
              <th>نوع بار</th>
              <th>نوع ناوگان</th>
              <th>وزن</th>
              <th>منبع</th>
              <th>زمان انتشار</th>
              <th>امتیاز تشخیص</th>
              <th>وضعیت</th>
              <th aria-label="عملیات" />
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, compact ? 7 : limit).map((item) => (
              <tr key={item.id} onClick={() => open(item)}>
                <td>
                  <button className="route-link">
                    <span>
                      <Truck />
                    </span>
                    {item.origin || "نامشخص"} <ArrowLeft />{" "}
                    {item.destination || "نامشخص"}
                  </button>
                </td>
                <td>{item.product || "—"}</td>
                <td>{item.vehicle || "—"}</td>
                <td>{digits(item.weight) || "—"}</td>
                <td>
                  <span className="source-label">
                    {item.source === "manual" ? (
                      <FileText />
                    ) : (
                      <span className="telegram">
                        <Send />
                      </span>
                    )}
                    <bdi>{item.sourceName}</bdi>
                  </span>
                </td>
                <td className="muted">{ago(now, item.published)}</td>
                <td>
                  <span className={"score " + (item.score < 65 ? "low" : "")}>
                    {fa(item.score)}
                    <span>
                      <i style={{ width: `${item.score}%` }} />
                    </span>
                  </span>
                </td>
                <td>
                  <Status item={item} />
                </td>
                <td>
                  <div className="actions">
                    <button
                      aria-label={item.saved ? "حذف نشان" : "نشان کردن"}
                      aria-pressed={item.saved}
                      className="bare"
                      onClick={(event) => {
                        event.stopPropagation();
                        save(item);
                      }}
                    >
                      <Bookmark fill={item.saved ? "currentColor" : "none"} />
                    </button>
                    <ChevronLeft />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <div className="empty">
          <Truck />
          <strong>
            {saved
              ? "مورد نشان‌شده‌ای با این مشخصات نیست"
              : "تقاضایی با این مشخصات یافت نشد"}
          </strong>
          <p>
            {saved
              ? "از کنار هر تقاضا، نماد نشان را انتخاب کنید."
              : "فیلترها را تغییر دهید یا پیام جدیدی وارد کنید."}
          </p>
          {!saved && (
            <button className="outline" onClick={add}>
              ورود پیام
            </button>
          )}
        </div>
      )}
      {!compact && rows.length > limit && (
        <button className="more" onClick={() => setLimit(limit + 30)}>
          نمایش موارد بیشتر
        </button>
      )}
    </section>
  );
}

export function matchSearch(item: Freight, search: string) {
  return normalize(
    [
      item.origin,
      item.destination,
      item.vehicle,
      item.product,
      item.sourceName,
      item.text,
    ].join(" "),
  ).includes(normalize(search));
}

export function Signals({ rows, now }: { rows: Freight[]; now: number }) {
  const [term, setTerm] = useState("");
  const list = rows.filter((row) => matchSearch(row, term));
  return (
    <section className="panel signals">
      <div className="panel-heading">
        <h2>نشانه‌های بازار</h2>
        <label className="search">
          <Search />
          <input
            placeholder="جستجو در اخبار"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
          />
        </label>
      </div>
      <p className="hint">
        خبر اقتصادی به‌تنهایی به معنای وجود بار فعال نیست و در شمارش تقاضاها
        وارد نمی‌شود.
      </p>
      {list.map((row) => (
        <a href={row.url} key={row.id} target="_blank" rel="noreferrer">
          <div>
            <strong dir="auto">{row.text.split(" — ")[0]}</strong>
            <p>
              {row.sourceName} · {ago(now, row.published)}
            </p>
          </div>
          <ExternalLink />
        </a>
      ))}
      {!list.length && <div className="empty">خبر مرتبطی در دسترس نیست.</div>}
    </section>
  );
}
