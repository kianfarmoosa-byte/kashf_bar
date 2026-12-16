import { pgTable, text, integer, bigint, boolean, jsonb, index, serial } from 'drizzle-orm/pg-core'
import type { Analysis, Verdict } from '../src/lib/freight'

const millis = (name: string) => bigint(name, { mode: 'number' })

export const sources = pgTable('sources', {
  id: text().primaryKey(), name: text().notNull(), enabled: boolean().notNull().default(false),
  checked: millis('checked'), due: millis('due').notNull().default(0),
  error: text().notNull().default(''), count: integer().notNull().default(0),
})

export const messages = pgTable('messages', {
  id: text().primaryKey(), source: text().notNull(), text: text().notNull(), url: text().notNull(),
  published: millis('published').notNull(), analysis: jsonb().$type<Analysis>().notNull(),
  saved: boolean().notNull().default(false), verdict: text().$type<Verdict>(),
  reviewed: millis('reviewed'), note: text().notNull().default(''),
}, table => [index('publication_idx').on(table.published)])

export const events = pgTable('freight_events', {
  id: serial().primaryKey(), message: text().notNull(), at: millis('at').notNull(),
  action: text().notNull(), detail: text().notNull(),
}, table => [index('history_idx').on(table.message)])
