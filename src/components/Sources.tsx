import { useState } from 'react'
import { ExternalLink, FileUp, Globe, Plus, Radio, RefreshCw, Search, Send } from 'lucide-react'
import { ago, fa, normalize, type Source } from '../lib/freight'

type Props = {
  list: Source[]; now: number; busy: boolean; enable: (source: Source) => void; add: () => void
  sync: (id: string) => void; signals: () => void
}
export function Sources({ list, now, busy, enable, add, sync, signals }: Props) {
  const [search, setSearch] = useState('')
  const [state, setState] = useState('all')
  const [newChannel,setNewChannel] = useState('')
  const [invalid,setInvalid] = useState(false)
  const filtered = list.filter(source => normalize(source.name + ' ' + source.id).includes(normalize(search)) && (state === 'all' || (state === 'on' ? source.enabled : state === 'off' ? !source.enabled : source.error)))
  return <><section className="panel setup">
    <div><h2><Radio/>پایش کانال عمومی تلگرام</h2><p>فقط کانال‌های مجاز را فعال کنید. گروه‌های خصوصی را می‌توانید از فایل خروجی مجاز وارد کنید.</p></div>
    <form onSubmit={event => {
      event.preventDefault()
      const name = newChannel.trim().toLowerCase().replace(/^(?:https?:\/\/)?t\.me\/(?:s\/)?|^@/, '').replace(/\/$/, '')
      if (!/^[a-z][a-z0-9_]{4,31}$/.test(name) || name.endsWith('bot') || list.some(entry => entry.id === 'tg:' + name && entry.enabled)) { setInvalid(true); return }
      enable({ id: 'tg:' + name, name: '@' + name, checked: null, enabled: false, error: '', count: 0 })
      setNewChannel(''); setInvalid(false)
    }}><input dir="ltr" placeholder="@channel" aria-label="شناسه کانال" value={newChannel} onChange={event => setNewChannel(event.target.value)}/><button className="primary" disabled={busy}><Plus/>افزودن کانال</button></form>
    {invalid && <p role="alert">شناسهٔ کانال نامعتبر یا از قبل فعال است.</p>}
  </section>
  <section className="panel sources"><div className="panel-heading"><h2>منابع پایش <small>{fa(list.filter(source => source.enabled).length)} فعال از {fa(list.length)}</small></h2><button className="text-button" onClick={signals}>نشانه‌های بازار <ExternalLink/></button></div>
    <div className="filters"><label className="search"><Search/><input placeholder="جستجو در نام یا شناسهٔ منبع" value={search} onChange={event => setSearch(event.target.value)}/></label>
      <select aria-label="وضعیت منبع" value={state} onChange={event => setState(event.target.value)}><option value="all">همه منابع</option><option value="on">فعال</option><option value="off">غیرفعال</option><option value="error">دارای خطا</option></select><button className="outline" onClick={add}><FileUp/>ورود پیام یا فایل</button></div>
    <div className="scroll"><table><thead><tr><th>نام منبع</th><th>نوع</th><th>آخرین بررسی</th><th>تعداد پیام در دریافت آخر</th><th>وضعیت</th><th>پایش</th></tr></thead>
    <tbody>{filtered.map(source => {
      const telegram = source.id.startsWith('tg:')
      return <tr key={source.id}><td><div className="source-label">{telegram ? <span className="telegram"><Send/></span> : <Globe/>}<div><bdi>{source.name}</bdi>{telegram && <a dir="ltr" href={`https://t.me/${source.id.slice(3)}`} target="_blank" rel="noreferrer">@{source.id.slice(3)}</a>}</div></div></td><td>{telegram ? 'تلگرام' : 'خوراک خبری'}</td><td>{source.checked ? ago(now, source.checked) : '—'}</td><td>{source.checked ? fa(source.count) : '—'}</td><td className={source.enabled && source.error ? 'problem' : ''}>{!source.enabled ? 'غیرفعال' : source.error || (source.checked ? 'بررسی شد' : 'در انتظار بررسی')}</td>
        <td><div className="actions"><button className="toggle" role="switch" aria-label={`پایش ${source.name}`} aria-checked={source.enabled} disabled={busy} onClick={() => enable(source)}><i/></button>{source.enabled && <button className="bare" disabled={busy} aria-label="بررسی منبع" onClick={() => sync(source.id)}><RefreshCw/></button>}</div></td></tr>
    })}</tbody></table></div>
    {!filtered.length && <div className="empty">منبعی یافت نشد.</div>}
  </section></>
}
