import { and, asc, desc, eq, gt, inArray, lte, or } from 'drizzle-orm'
import { load } from 'cheerio'
import { db } from '../../db/index'
import { events, messages, sources } from '../../db/schema'
import { day, hour, type RecordItem, type Source } from '../lib/freight'
import { directory } from './channels'
import { analyze, consolidate, hash } from './detection'

const feeds: Record<string, string> = {
  mehr: 'https://www.mehrnews.com/rss/tp/25',
  times: 'https://www.tehrantimes.com/rss/tp/697',
}
export const channelId = /^tg:[a-z0-9_]{5,32}$/
export class InputError extends Error {}
export type Entry = Pick<RecordItem, 'source' | 'id' | 'url' | 'published' | 'text'>

export async function initialize() {
  const [existing] = await db.select({ id: sources.id }).from(sources).where(eq(sources.id, 'mehr'))
  if (!existing) await db.insert(sources).values([
    { id: 'mehr', name: 'خبرگزاری مهر • اقتصاد', enabled: true },
    { id: 'times', name: 'تهران تایمز • اقتصاد', enabled: true },
    ...Object.entries(directory).map(([name, title]) => ({ id: `tg:${name}`, name: title })),
  ]).onConflictDoNothing()
}

export async function snapshot() {
  await initialize()
  const now = Date.now()
  const [list, records] = await Promise.all([
    db.select().from(sources).orderBy(desc(sources.enabled), desc(sources.checked), asc(sources.name)),
    db.select().from(messages).where(or(gt(messages.published, now - 31 * day), eq(messages.saved, true))).orderBy(desc(messages.saved), desc(messages.published)).limit(3001),
  ])
  return { now, sources: list, items: consolidate(records.slice(0, 3000), list, now), truncated: records.length > 3000 }
}

export async function ingest(entries: Entry[], news = false) {
  const now = Date.now()
  const eligible = entries.filter(entry => entry.text.trim() && entry.published <= now + 60000 && entry.published > now - 31 * day)
  const batch = [...new Map(eligible.map(entry => [entry.id, entry])).values()]
  if (!batch.length) return 0
  const known = await db.select({ id: messages.id, text: messages.text }).from(messages).where(inArray(messages.id, batch.map(entry => entry.id)))
  const existing = new Map(known.map(entry => [entry.id, entry.text]))
  const changed = batch.filter(entry => existing.get(entry.id) !== entry.text).map(entry => ({ ...entry, analysis: analyze(entry.text, entry.published, news) }))
  if (!changed.length) return 0
  const fresh = changed.filter(row => !existing.has(row.id))
  if (fresh.length) await db.insert(messages).values(fresh).onConflictDoNothing()
  for (const entry of changed.filter(row => existing.has(row.id))) {
    await db.transaction(async transaction => {
      await transaction.insert(events).values({ message: entry.id, at: now, action: 'edit', detail: existing.get(entry.id)! })
      await transaction.update(messages).set({ text: entry.text, analysis: entry.analysis, verdict: null, reviewed: null, note: '' }).where(eq(messages.id, entry.id))
    })
  }
  return changed.length
}

function telegram(html: string, source: string) {
  const page = load(html)
  const rows: Entry[] = []
  const username = source.slice(3)
  page('.tgme_widget_message[data-post]').each((_, node) => {
    const element = page(node)
    const id = element.attr('data-post')?.split('/').pop()
    if (!id || !/^\d+$/.test(id)) return
    const content = element.find('.tgme_widget_message_text').not('.js-message_reply_text').first().clone()
    content.find('br').replaceWith('\n')
    const text = content.text().trim().slice(0, 5000)
    const published = Date.parse(element.find('.tgme_widget_message_date time').attr('datetime') || '')
    if (text && Number.isFinite(published)) rows.push({ id: `${source}:${id}`, text, published, source, url: `https://t.me/${username}/${id}` })
  })
  if (!rows.length) throw new InputError('پیش‌نمایش عمومی با پیام متنی و تاریخ معتبر در دسترس نیست.')
  return rows
}

function headlines(xml: string, source: string) {
  const feed = load(xml, { xml: true })
  const rows: Entry[] = []
  if (!feed('item').length) throw new InputError('ساختار خوراک خبری قابل خواندن نیست.')
  feed('item').each((_, node) => {
    const entry = feed(node)
    const text = load(entry.find('title').text() + ' — ' + entry.find('description').text()).text().trim().slice(0, 1500)
    const url = entry.find('link').text().trim()
    const published = Date.parse(entry.find('pubDate').text())
    if (!/^https?:\/\/(?:www\.)?(?:mehrnews|tehrantimes)\.com\//i.test(url) || !Number.isFinite(published)) return
    if (/صادرات|ترانزیت|بارگیری|حمل.ونقل|حمل و نقل|واردات|گمرک|محموله|بندر|ناوگان|freight|export|import\b|transport|transit|logistics|cargo|shipping/i.test(text)) {
      rows.push({ source, text, published, url, id: `${source}:${hash(url)}` })
    }
  })
  return rows
}

async function collect(source: Source) {
  const isTelegram = channelId.test(source.id)
  const url = isTelegram ? `https://t.me/s/${source.id.slice(3)}` : feeds[source.id]
  if (!url) throw new InputError('منبع ناشناخته است.')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8500), headers: { 'User-Agent': 'KashfBar/1.0' } })
  if (!response.ok) throw new InputError(`دریافت ناموفق (HTTP ${response.status})`)
  const body = await response.text()
  if (body.length > 2500000) throw new InputError('اندازهٔ پاسخ بیش از حد مجاز است.')
  const rows = isTelegram ? telegram(body, source.id) : headlines(body, source.id)
  const count = await ingest(rows, !isTelegram)
  return { count, seen: rows.length }
}

export async function synchronize(id?: string, scheduled = false) {
  await initialize()
  const now = Date.now()
  const due = scheduled ? lte(sources.due, now) : or(lte(sources.checked, now - 60000), eq(sources.due, 0))
  const list = await db.select().from(sources).where(and(eq(sources.enabled, true), id ? eq(sources.id, id) : undefined, due)).orderBy(asc(sources.due)).limit(5)
  const results = await Promise.all(list.map(async source => {
    const [lease] = await db.update(sources).set({ due: now + 2 * 60000 }).where(and(eq(sources.id, source.id), eq(sources.due, source.due))).returning({ id: sources.id })
    if (!lease) return { count: 0, error: '' }
    let count = 0; let error = ''; let seen = 0
    try {
      const result = await collect(source)
      count = result.count; seen = result.seen
    } catch (failure) {
      error = failure instanceof InputError ? failure.message : 'دریافت یا پردازش منبع ناموفق بود. دوباره تلاش کنید.'
    }
    const next = error ? hour : channelId.test(source.id) ? 15 * 60000 : 45 * 60000
    await db.update(sources).set({ checked: now, due: now + next, error, count: seen }).where(eq(sources.id, source.id))
    return { count, error }
  }))
  return { checked: results.length, errors: results.filter(result => result.error).length, count: results.reduce((total, result) => result.count + total, 0) }
}
