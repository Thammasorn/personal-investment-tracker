/**
 * Stock-ideas schema (IDEA-01…09 proposed): company fundamentals as stored facts and the ideas
 * Claude's weekly scout proposes. The strategy-lens scorecards themselves are NOT stored — they
 * are derived on read from prices, dividends and these fundamentals (`@/domain/lenses`).
 */
import { date, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import type { Market } from '@/domain/enums'
import type { Fundamentals } from '@/domain/fundamentals'
import type { Lens } from '@/domain/lenses'
import type { StockIdeaStatus } from '@/domain/stock-ideas'
import { createdAt, instruments, pk, updatedAt, userRef } from './core'
import { notePages } from './notes'
import { aiReports } from './planning'

/** One row per instrument (global, like prices): the latest statements the provider returned. */
export const instrumentFundamentals = pgTable('instrument_fundamentals', {
  instrumentId: uuid('instrument_id')
    .primaryKey()
    .references(() => instruments.id, { onDelete: 'cascade' }),
  source: text('source').notNull().default('yahoo'),
  /** last attempt — a failing symbol is not retried on every run */
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
  /** last successful fetch (MKT-07: shown as "ข้อมูล ณ") */
  fetchedAt: timestamp('fetched_at', { withTimezone: true }),
  error: text('error'),
  /** latest annual period end */
  periodEnd: date('period_end', { mode: 'string' }),
  quarterEnd: date('quarter_end', { mode: 'string' }),
  /** reporting currency — may differ from the trading currency */
  currency: text('currency'),
  data: jsonb('data').$type<Fundamentals>().notNull(),
})

/** An idea from a STOCK_IDEAS report. The owner follows it, keeps it as a note, or dismisses it. */
export const stockIdeas = pgTable(
  'stock_ideas',
  {
    id: pk(),
    userId: userRef(),
    aiReportId: uuid('ai_report_id')
      .notNull()
      .references(() => aiReports.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    /** upper-case, without the ".BK" suffix */
    symbol: text('symbol').notNull(),
    market: text('market').$type<Market>().notNull(),
    name: text('name'),
    /** linked when the instrument already exists; otherwise resolved when the owner follows it */
    instrumentId: uuid('instrument_id').references(() => instruments.id, { onDelete: 'set null' }),
    lenses: jsonb('lenses').$type<Lens[]>().notNull().default([]),
    headline: text('headline').notNull(),
    why: text('why'),
    risks: text('risks'),
    whatToCheck: text('what_to_check'),
    entryNote: text('entry_note'),
    conviction: integer('conviction'), // 1–5
    sources: jsonb('sources').$type<string[]>().notNull().default([]),
    priceAtIdea: numeric('price_at_idea', { precision: 20, scale: 6 }),
    status: text('status').$type<StockIdeaStatus>().notNull().default('NEW'),
    notePageId: uuid('note_page_id').references(() => notePages.id, { onDelete: 'set null' }),
    followedAt: timestamp('followed_at', { withTimezone: true }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('stock_ideas_report_pos_uq').on(t.aiReportId, t.position),
    index('stock_ideas_status_idx').on(t.userId, t.status, t.createdAt),
    index('stock_ideas_symbol_idx').on(t.userId, t.symbol, t.market),
  ],
)
