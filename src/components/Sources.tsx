import { useState } from "react";
import {
  ExternalLink,
  FileUp,
  Globe,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
} from "lucide-react";
import { ago, fa, normalize, type Source } from "../lib/freight";

type Props = {
  list: Source[];
  now: number;
  busy: boolean;
  enable: (source: Source) => void;
  add: () => void;
  sync: (id: string) => void;
  signals: () => void;
  discover?: () => void;
  discovered?: { username: string; mentions: number }[];
  addDiscovered?: (username: string) => void;
};
export function Sources({
  list,
  now,
  busy,
  enable,
  add,
  sync,
  signals,
  discover,
  discovered,
  addDiscovered,
}: Props) {
  const [search, setSearch] = useState("");
  const [state, setState] = useState("all");
  const [section, setSection] = useState("all");
  const [newChannel, setNewChannel] = useState("");
  const [invalid, setInvalid] = useState(false);
  const sections = [
    ...new Set(list.map((source) => source.section).filter(Boolean)),
  ] as string[];
  const filtered = list.filter(
    (source) =>
      normalize(
        source.name +
          " " +
          source.id +
          " " +
          (source.category || "") +
          " " +
          (source.section || ""),
      ).includes(normalize(search)) &&
      (state === "all" ||
        (state === "on"
          ? source.enabled
          : state === "off"
            ? !source.enabled
            : source.error)) &&
      (section === "all" || source.section === section),
  );
  const telegramCount = list.filter((source) =>
    source.id.startsWith("tg:"),
  ).length;
  return (
    <>
      <section className="panel setup">
        <div>
          <h2>
            <Radio />
            پایش کانال عمومی تلگرام
          </h2>
          <p>
            فقط کانال‌های مجاز را فعال کنید. استخراج با پیش‌نمایش عمومی وب انجام
            می‌شود و صفحات قدیمی‌تر به‌تدریج و بدون فشار به تلگرام خوانده
            می‌شوند.
          </p>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const name = newChannel
              .trim()
              .toLowerCase()
              .replace(/^(?:https?:\/\/)?t\.me\/(?:s\/)?|^@/, "")
              .replace(/\/$/, "");
            if (
              !/^[a-z][a-z0-9_]{4,31}$/.test(name) ||
              name.endsWith("bot") ||
              list.some((entry) => entry.id === "tg:" + name && entry.enabled)
            ) {
              setInvalid(true);
              return;
            }
            enable({
              id: "tg:" + name,
              name: "@" + name,
              checked: null,
              enabled: false,
              error: "",
              count: 0,
            });
            setNewChannel("");
            setInvalid(false);
          }}
        >
          <input
            dir="ltr"
            placeholder="@channel"
            aria-label="شناسه کانال"
            value={newChannel}
            onChange={(event) => setNewChannel(event.target.value)}
          />
          <button className="primary" disabled={busy}>
            <Plus />
            افزودن کانال
          </button>
        </form>
        {invalid && (
          <p role="alert">شناسهٔ کانال نامعتبر یا از قبل فعال است.</p>
        )}
      </section>
      {discovered && discovered.length > 0 && (
        <section className="panel discovered-channels">
          <div className="panel-heading">
            <h2>کانال‌های کشف‌شده</h2>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>شناسه</th>
                  <th>تعداد اشاره</th>
                  <th>افزودن</th>
                </tr>
              </thead>
              <tbody>
                {discovered
                  .filter(
                    (candidate) =>
                      !list.some(
                        (source) => source.id === "tg:" + candidate.username,
                      ),
                  )
                  .map((candidate) => (
                    <tr key={candidate.username}>
                      <td dir="ltr">@{candidate.username}</td>
                      <td>{fa(candidate.mentions)}</td>
                      <td>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            addDiscovered && addDiscovered(candidate.username)
                          }
                        >
                          <Plus />
                          افزودن و فعال‌سازی
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {discovered.filter(
            (candidate) =>
              !list.some((source) => source.id === "tg:" + candidate.username),
          ).length === 0 && (
            <div className="empty">همهٔ کانال‌های کشف‌شده اضافه شده‌اند.</div>
          )}
        </section>
      )}
      <section className="panel sources">
        <div className="panel-heading">
          <h2>
            منابع پایش{" "}
            <small>
              {fa(list.filter((source) => source.enabled).length)} فعال از{" "}
              {fa(list.length)} · {fa(telegramCount)} کانال فهرست کشف‌بار در{" "}
              {fa(sections.length)} بخش
            </small>
          </h2>
          <button className="text-button" onClick={signals}>
            نشانه‌های بازار <ExternalLink />
          </button>
        </div>
        <div className="filters">
          <label className="search">
            <Search />
            <input
              placeholder="جستجو در نام، شناسه، دسته یا بخش"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <select
            aria-label="بخش کانال‌ها"
            value={section}
            onChange={(event) => setSection(event.target.value)}
          >
            <option value="all">همه بخش‌ها</option>
            {sections.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <select
            aria-label="وضعیت منبع"
            value={state}
            onChange={(event) => setState(event.target.value)}
          >
            <option value="all">همه منابع</option>
            <option value="on">فعال</option>
            <option value="off">غیرفعال</option>
            <option value="error">دارای خطا</option>
          </select>
          <button className="outline" onClick={add}>
            <FileUp />
            ورود پیام یا فایل
          </button>
          {discover && (
            <button className="outline" onClick={discover} disabled={busy}>
              <Search />
              کشف کانال‌های جدید
            </button>
          )}
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>نام منبع و دسته</th>
                <th>نوع</th>
                <th>پست استخراج‌شده / تقاضا</th>
                <th>آخرین پست</th>
                <th>آخرین بررسی</th>
                <th>وضعیت</th>
                <th>پایش</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((source) => {
                const telegram = source.id.startsWith("tg:");
                const archive =
                  telegram && (source.posts || 0) > 0
                    ? source.backfillDone
                      ? " · آرشیو کامل"
                      : " · آرشیو ادامه دارد"
                    : "";
                return (
                  <tr key={source.id}>
                    <td>
                      <div className="source-label">
                        {telegram ? (
                          <span className="telegram">
                            <Send />
                          </span>
                        ) : (
                          <Globe />
                        )}
                        <div>
                          <bdi>{source.name}</bdi>
                          {telegram && (
                            <a
                              dir="ltr"
                              href={`https://t.me/${source.id.slice(3)}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              @{source.id.slice(3)}
                            </a>
                          )}
                          {(source.category || source.section) && (
                            <div className="source-meta">
                              {[
                                source.category,
                                source.section,
                                source.subscribers
                                  ? `${fa(source.subscribers)} عضو`
                                  : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                              {archive}
                              {source.reliability != null && (
                                <span className="reliability">
                                  اعتماد: {fa(source.reliability)}
                                </span>
                              )}
                              {source.discovered && (
                                <span className="discovered">کشف‌شده</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>{telegram ? "تلگرام" : "خوراک خبری"}</td>
                    <td>
                      {telegram
                        ? source.posts
                          ? `${fa(source.posts)} / ${fa(source.demand || 0)}`
                          : source.checked
                            ? fa(source.count)
                            : "—"
                        : source.checked
                          ? fa(source.count)
                          : "—"}
                    </td>
                    <td className="muted">
                      {telegram
                        ? source.lastPost
                          ? ago(now, source.lastPost)
                          : "—"
                        : "—"}
                    </td>
                    <td>{source.checked ? ago(now, source.checked) : "—"}</td>
                    <td
                      className={
                        source.enabled && source.error ? "problem" : ""
                      }
                    >
                      {!source.enabled
                        ? "غیرفعال"
                        : source.error ||
                          (source.checked ? "بررسی شد" : "در انتظار بررسی")}
                    </td>
                    <td>
                      <div className="actions">
                        <button
                          className="toggle"
                          role="switch"
                          aria-label={`پایش ${source.name}`}
                          aria-checked={source.enabled}
                          disabled={busy}
                          onClick={() => enable(source)}
                        >
                          <i />
                        </button>
                        {source.enabled && (
                          <button
                            className="bare"
                            disabled={busy}
                            aria-label="بررسی منبع"
                            onClick={() => sync(source.id)}
                          >
                            <RefreshCw />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!filtered.length && <div className="empty">منبعی یافت نشد.</div>}
      </section>
    </>
  );
}
