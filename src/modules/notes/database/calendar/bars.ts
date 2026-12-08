/**
 * Range bars of the database calendar (NOTE-17, ported from planner's plan-calendar lane helper): each DATE range is
 * clipped to every shown Monday-first week and laid out in lanes — greedy by (start, longer first, view order), a
 * range first trying the lane it had in the week above. Lanes ≥ `maxLanes` go to `overflow` ("+N เพิ่มเติม").
 * Pure: ISO date strings compare lexicographically.
 */
import { addDays, diffDays } from '@/domain/dates'
import type { ISODate } from '@/domain/note-db/types'

/** More lanes than this per week row → "+N" on the affected days. */
export const CALENDAR_MAX_LANES = 3

export interface BarRange {
  id: string
  start: ISODate
  end: ISODate
}

export interface BarSegment {
  id: string
  /** 0 = Monday … 6 = Sunday of the week row, inclusive. */
  startCol: number
  endCol: number
  lane: number
  /** ◂ / ▸: the bar goes on in the previous / next row. */
  continuesLeft: boolean
  continuesRight: boolean
}

export interface WeekBars {
  /** Monday of the row. */
  week: ISODate
  /** Segments in lanes 0 … maxLanes − 1. */
  segments: BarSegment[]
  /** Lanes used in this row (≤ maxLanes): the space kept above the day's cards. */
  lanes: number
  /** day → ids of the ranges that did not fit a lane that day (only days that have some). */
  overflow: Map<ISODate, string[]>
}

/** Bars for the weeks starting on the given Mondays; `ranges` in view order. */
export function weekBars(weeks: readonly ISODate[], ranges: readonly BarRange[], maxLanes = CALENDAR_MAX_LANES): WeekBars[] {
  const spans = ranges
    .map((r, rank) => ({ ...r, len: diffDays(r.start, r.end), rank }))
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0) || b.len - a.len || a.rank - b.rank)

  let prevLane = new Map<string, number>()
  return weeks.map((week) => {
    const sunday = addDays(week, 6)
    /** lane → occupied [startCol, endCol] ranges */
    const lanes: [number, number][][] = []
    const free = (lane: number, a: number, b: number) => (lanes[lane] ?? []).every(([x, y]) => b < x || y < a)
    const segments: BarSegment[] = []
    const overflow = new Map<ISODate, string[]>()
    const laneOf = new Map<string, number>()
    for (const s of spans) {
      if (s.end < week || s.start > sunday) continue
      const startCol = s.start < week ? 0 : diffDays(week, s.start)
      const endCol = s.end > sunday ? 6 : diffDays(week, s.end)
      const preferred = prevLane.get(s.id)
      let lane = 0
      if (preferred !== undefined && free(preferred, startCol, endCol)) lane = preferred
      else while (!free(lane, startCol, endCol)) lane++
      ;(lanes[lane] ??= []).push([startCol, endCol])
      laneOf.set(s.id, lane)
      if (lane < maxLanes) {
        segments.push({ id: s.id, startCol, endCol, lane, continuesLeft: s.start < week, continuesRight: s.end > sunday })
      } else {
        for (let c = startCol; c <= endCol; c++) {
          const d = addDays(week, c)
          const list = overflow.get(d)
          if (list) list.push(s.id)
          else overflow.set(d, [s.id])
        }
      }
    }
    prevLane = laneOf
    const used = segments.reduce((n, x) => Math.max(n, x.lane + 1), 0)
    return { week, segments, lanes: used, overflow }
  })
}
