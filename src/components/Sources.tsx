import { useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  FileUp,
  Globe,
  MessageCircle,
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
  enableCategory?: (category: string, enabled: boolean) => void;
  enableGroup?: (
    origin: string,
    network: string,
    type: string,
    enabled: boolean,
  ) => void;
  renameCategory?: (from: string, to: string) => void;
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
  enableCategory,
  enableGroup,
  renameCategory,
}: Props) {
  const [search, setSearch] = useState("");
  const [state, setState] = useState("all");
  const [section, setSection] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [originFilter, setOriginFilter] = useState("all");
  const [networkFilter, setNetworkFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [renameFrom, setRenameFrom] = useState("");
  const [renameTo, setRenameTo] = useState("");
  const [newChannel, setNewChannel] = useState("");
  const [invalid, setInvalid] = useState(false);
  const sections = [
    ...new Set(list.map((source) => source.section).filter(Boolean)),
  ] as string[];
  function originOf(source: Source) {
    if (source.id === "mehr" || source.id === "times") return "داخلی";
    if (source.id.startsWith("ei:")) return "داخلی";
    if (source.section?.startsWith("۱")) return "داخلی";
    if (source.section?.startsWith("۲") || source.section?.startsWith("۳"))
      return "خارجی";
    return "سایر";
  }
  function networkOf(source: Source) {
    if (source.id.startsWith("tg:")) return "تلگرام";
    if (source.id.startsWith("ble:")) return "بله";
    if (source.id.startsWith("ei:")) return "ایتا";
    return "خوراک خبری";
  }
  function typeOf(source: Source) {
    const declared = (source.declaredType || "").trim();
    if (declared.includes("گروه")) return "گروه";
    if (declared.includes("کانال")) return "کانال";
    if (
      !source.id.startsWith("tg:") &&
      !source.id.startsWith("ble:") &&
      !source.id.startsWith("ei:")
    )
      return "خوراک خبری";
    return "کانال";
  }
  const origins = [...new Set(list.map(originOf))];
  const detailsRefs = useRef<Map<string, HTMLDetailsElement>>(new Map());
  useEffect(() => {
    origins.forEach((origin) => {
      const element = detailsRefs.current.get(origin);
      if (element) element.open = true;
    });
  }, [origins]);
  const networks = [...new Set(list.map(networkOf))];
  const types = [...new Set(list.map(typeOf))];
  const categories = [
    ...new Set(list.map((source) => source.category).filter(Boolean)),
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
      (section === "all" || source.section === section) &&
      (categoryFilter === "all" || source.category === categoryFilter) &&
      (originFilter === "all" || originOf(source) === originFilter) &&
      (networkFilter === "all" || networkOf(source) === networkFilter) &&
      (typeFilter === "all" || typeOf(source) === typeFilter),
  );
  const categoryCount = list.filter(
    (source) => categoryFilter !== "all" && source.category === categoryFilter,
  ).length;
  const channelCount = list.filter(
    (source) => source.id.startsWith("tg:") || source.id.startsWith("ble:"),
  ).length;
  return (
    <>
      <section className="panel setup">
        <div>
          <h2>
            <Radio />
            پایش کانال‌های عمومی تلگرام و بله
          </h2>
          <p>
            فقط کانال‌ها و گروه‌های مجاز را فعال کنید. استخراج با پیش‌نمایش
            عمومی وب و بدون توکن یا حساب کاربری انجام می‌شود و صفحات قدیمی‌تر
            به‌تدریج و بدون فشار به سرویس خوانده می‌شوند. نشانی بله مانند
            ble.ir/channel یا @channel را وارد کنید.
          </p>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const raw = newChannel.trim().toLowerCase();
            const isBale = /(?:^|\/\/|www\.)ble\.ir\//.test(raw);
            const prefix = isBale ? "ble:" : "tg:";
            const name = isBale
              ? raw
                  .replace(/^(?:https?:\/\/)?(?:www\.)?ble\.ir\/(?:s\/)?/, "")
                  .replace(/\/$/, "")
              : raw
                  .replace(/^(?:https?:\/\/)?t\.me\/(?:s\/)?|^@/, "")
                  .replace(/\/$/, "");
            if (
              !/^[a-z][a-z0-9_]{4,31}$/.test(name) ||
              name.endsWith("bot") ||
              list.some((entry) => entry.id === prefix + name && entry.enabled)
            ) {
              setInvalid(true);
              return;
            }
            enable({
              id: prefix + name,
              name: "@" + name,
              section: isBale ? "کانال‌های بله" : undefined,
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
            placeholder="@channel یا ble.ir/channel"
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
      <section className="panel categories">
        <div className="panel-heading">
          <h2>دسته‌بندی منابع</h2>
          <small>
            {fa(categories.length)} دسته ·{" "}
            {categoryFilter === "all"
              ? `${fa(list.length)} منبع`
              : `${fa(categoryCount)} منبع در دستهٔ انتخاب‌شده`}
          </small>
        </div>
        <div className="category-tree" style={{ padding: "0 22px 16px" }}>
          {origins.map((origin) => {
            const originSources = list.filter(
              (source) => originOf(source) === origin,
            );
            const originNetworks = networks.filter((network) =>
              originSources.some((source) => networkOf(source) === network),
            );
            const originKey = origin;
            return (
              <details
                key={origin}
                ref={(element) => {
                  if (element) detailsRefs.current.set(originKey, element);
                }}
                style={{ marginBottom: 8 }}
              >
                <summary
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    className="text-button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setOriginFilter(origin);
                      setNetworkFilter("all");
                      setTypeFilter("all");
                      setCategoryFilter("all");
                      const originElement = detailsRefs.current.get(origin);
                      if (originElement) originElement.open = true;
                      originNetworks.forEach((network) => {
                        const networkElement = detailsRefs.current.get(
                          origin + "::" + network,
                        );
                        if (networkElement) networkElement.open = true;
                      });
                    }}
                  >
                    {origin} ({fa(originSources.length)})
                  </button>
                  {enableGroup && (
                    <>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          enableGroup(origin, "all", "all", true);
                        }}
                      >
                        فعال‌سازی
                      </button>
                      <button
                        className="outline"
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          enableGroup(origin, "all", "all", false);
                        }}
                      >
                        غیرفعال‌سازی
                      </button>
                    </>
                  )}
                </summary>
                {originNetworks.map((network) => {
                  const networkSources = originSources.filter(
                    (source) => networkOf(source) === network,
                  );
                  const networkTypes = types.filter((type) =>
                    networkSources.some((source) => typeOf(source) === type),
                  );
                  const networkKey = origin + "::" + network;
                  return (
                    <details
                      key={networkKey}
                      ref={(element) => {
                        if (element)
                          detailsRefs.current.set(networkKey, element);
                      }}
                      style={{ marginInlineStart: 20, marginTop: 6 }}
                    >
                      <summary
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <button
                          type="button"
                          className="text-button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setOriginFilter(origin);
                            setNetworkFilter(network);
                            setTypeFilter("all");
                            setCategoryFilter("all");
                            const originElement =
                              detailsRefs.current.get(origin);
                            if (originElement) originElement.open = true;
                            const networkElement = detailsRefs.current.get(
                              origin + "::" + network,
                            );
                            if (networkElement) networkElement.open = true;
                          }}
                        >
                          {network} ({fa(networkSources.length)})
                        </button>
                        {enableGroup && (
                          <>
                            <button
                              className="primary"
                              disabled={busy}
                              onClick={(event) => {
                                event.stopPropagation();
                                enableGroup(origin, network, "all", true);
                              }}
                            >
                              فعال‌سازی
                            </button>
                            <button
                              className="outline"
                              disabled={busy}
                              onClick={(event) => {
                                event.stopPropagation();
                                enableGroup(origin, network, "all", false);
                              }}
                            >
                              غیرفعال‌سازی
                            </button>
                          </>
                        )}
                      </summary>
                      {networkTypes.map((type) => {
                        const typeSources = networkSources.filter(
                          (source) => typeOf(source) === type,
                        );
                        return (
                          <div
                            key={origin + network + type}
                            style={{
                              marginInlineStart: 20,
                              marginTop: 4,
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              flexWrap: "wrap",
                            }}
                          >
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => {
                                setOriginFilter(origin);
                                setNetworkFilter(network);
                                setTypeFilter(type);
                                setCategoryFilter("all");
                                const originElement =
                                  detailsRefs.current.get(origin);
                                if (originElement) originElement.open = true;
                                const networkElement = detailsRefs.current.get(
                                  origin + "::" + network,
                                );
                                if (networkElement) networkElement.open = true;
                              }}
                            >
                              {type} ({fa(typeSources.length)})
                            </button>
                            {enableGroup && (
                              <>
                                <button
                                  className="primary"
                                  disabled={busy}
                                  onClick={() =>
                                    enableGroup(origin, network, type, true)
                                  }
                                >
                                  فعال‌سازی
                                </button>
                                <button
                                  className="outline"
                                  disabled={busy}
                                  onClick={() =>
                                    enableGroup(origin, network, type, false)
                                  }
                                >
                                  غیرفعال‌سازی
                                </button>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </details>
                  );
                })}
              </details>
            );
          })}
        </div>
        <div className="filters">
          <select
            aria-label="انتخاب دسته"
            value={categoryFilter}
            onChange={(event) => {
              const next = event.target.value;
              setCategoryFilter(next);
              if (next !== "all") setRenameFrom(next);
            }}
          >
            <option value="all">همه دسته‌ها</option>
            {categories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <button
            className="primary"
            disabled={busy || categoryFilter === "all" || !enableCategory}
            onClick={() =>
              enableCategory && enableCategory(categoryFilter, true)
            }
          >
            فعال‌سازی دسته
          </button>
          <button
            className="outline"
            disabled={busy || categoryFilter === "all" || !enableCategory}
            onClick={() =>
              enableCategory && enableCategory(categoryFilter, false)
            }
          >
            غیرفعال‌سازی دسته
          </button>
        </div>
        <div className="filters">
          <input
            placeholder="دستهٔ فعلی"
            value={renameFrom}
            onChange={(event) => setRenameFrom(event.target.value)}
          />
          <input
            placeholder="نام جدید دسته"
            value={renameTo}
            onChange={(event) => setRenameTo(event.target.value)}
          />
          <button
            className="outline"
            disabled={
              busy || !renameFrom.trim() || !renameTo.trim() || !renameCategory
            }
            onClick={() => {
              if (renameCategory)
                renameCategory(renameFrom.trim(), renameTo.trim());
              setRenameTo("");
            }}
          >
            به‌روزرسانی نام دسته
          </button>
        </div>
      </section>
      <section className="panel sources">
        <div className="panel-heading">
          <h2>
            منابع پایش{" "}
            <small>
              {fa(list.filter((source) => source.enabled).length)} فعال از{" "}
              {fa(list.length)} · {fa(channelCount)} کانال عمومی در{" "}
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
            aria-label="منبع داخلی یا خارجی"
            value={originFilter}
            onChange={(event) => setOriginFilter(event.target.value)}
          >
            <option value="all">همه منابع</option>
            {origins.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <select
            aria-label="شبکه یا سایت"
            value={networkFilter}
            onChange={(event) => setNetworkFilter(event.target.value)}
          >
            <option value="all">همه شبکه‌ها</option>
            {networks.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <select
            aria-label="نوع کانال یا منبع"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
          >
            <option value="all">همه انواع</option>
            {types.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <select
            aria-label="دسته منابع"
            value={categoryFilter}
            onChange={(event) => {
              const next = event.target.value;
              setCategoryFilter(next);
              if (next !== "all") setRenameFrom(next);
            }}
          >
            <option value="all">همه دسته‌ها</option>
            {categories.map((item) => (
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
                const bale = source.id.startsWith("ble:");
                const eitaa = source.id.startsWith("ei:");
                const channel = telegram || bale || eitaa;
                const username = source.id.slice(telegram ? 3 : bale ? 4 : 3);
                const archive =
                  channel && (source.posts || 0) > 0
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
                        ) : bale ? (
                          <span className="telegram">
                            <MessageCircle />
                          </span>
                        ) : (
                          <Globe />
                        )}
                        <div>
                          <bdi>{source.name}</bdi>
                          {channel && (
                            <a
                              dir="ltr"
                              href={
                                telegram
                                  ? `https://t.me/${username}`
                                  : bale
                                    ? `https://ble.ir/${username}`
                                    : `https://eitaa.com/${username}`
                              }
                              target="_blank"
                              rel="noreferrer"
                            >
                              @{username}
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
                    <td>
                      {telegram
                        ? "تلگرام"
                        : bale
                          ? "بله"
                          : eitaa
                            ? "ایتا"
                            : "خوراک خبری"}
                    </td>
                    <td>
                      {channel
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
                      {channel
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
