/**
 * Monte Carlo of a goal (GOAL-09, proposed): thousands of possible market paths through the same
 * plan as the deterministic projection (`goal-plan.ts`), to tell how likely the goal is and how
 * bad a bad market could be. Pure — no IO; plain floats for speed (like `returns.ts`).
 *
 * Model
 * - one constant mix, rebalanced monthly; the yearly arithmetic return / volatility of the mix
 *   become log-normal monthly returns (with σ = 0 the walk is exactly the deterministic one)
 * - fat tails: one month in ten is a "stressed" month with twice the usual swing (the normal
 *   months are scaled down so the total volatility stays as given)
 * - each month: growth on the opening balance, then the contribution and the events — the
 *   same order as `planProgress`; the balance is not floored at 0 (a dip below 0 is a shortfall)
 * - the end value is a straight line in the base contribution on every path (V = A + c·B), so
 *   "how much a month for an X % chance" is solved per path, not by searching
 * Seeded: the same inputs give the same numbers on the server and in the browser.
 */
import type { ISODate } from './dates'
import type { PlanCashFlows } from './goal-plan'
import { mulberry32, normals } from './random'
import { logParams, portfolioMoments, shiftMix, growthPct, type Assumption, type MixItem } from './risk-model'
import type { RiskGroup } from './enums'

export const DEFAULT_PATHS = 2000
/** cap on paths × months, so a 40-year goal stays fast in the browser */
const WORK_BUDGET = 1_500_000
const MIN_PATHS = 300
const STRESS_PROB = 0.1
const STRESS_SCALE = 2
const CALM_SCALE = 1 / Math.sqrt(1 - STRESS_PROB + STRESS_PROB * STRESS_SCALE * STRESS_SCALE)
export const DEFAULT_SEED = 20_261_209

export type SimulationInput = {
  flows: PlanCashFlows
  /** base monthly contribution (THB) */
  base: number
  target: number
  /** yearly expected (arithmetic) return and volatility of the mix, % */
  returnPct: number
  volPct: number
  paths?: number
  seed?: number
  /** at most this many points in the fan (event months are always kept) */
  maxPoints?: number
}

export type Percentiles = { p10: number; p25: number; p50: number; p75: number; p90: number }
export type FanPoint = Percentiles & { month: number; date: ISODate; deflator: number }

export type GoalSimulation = {
  paths: number
  n: number
  /** % of paths at or above the target on the target date */
  successPct: number
  /** value on the target date */
  terminal: Percentiles
  /** how far the 1-in-10 bad case ends below the target (0 = it still makes it) */
  badCaseGap: number
  /** % of paths on which the money runs out (below 0) before the target date — only events can do that */
  eventShortfallPct: number
  /** worst fall of the market along a path, % (≤ 0): typical (median) and 1-in-10 bad */
  drawdown: { p50: number; p10: number }
  fan: FanPoint[]
  /** per path: the base contribution that just reaches the target, ascending (Infinity = never) */
  requiredSorted: Float64Array
}

/** Linear-interpolated percentile (q in 0…1) of an ascending array. */
export function percentile(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length
  if (n === 0) return 0
  const pos = Math.max(0, Math.min(1, q)) * (n - 1)
  const lo = Math.floor(pos)
  const hi = Math.min(n - 1, lo + 1)
  const a = sorted[lo]!
  const b = sorted[hi]!
  if (!Number.isFinite(a) || !Number.isFinite(b)) return pos - lo < 0.5 ? a : b
  return a + (b - a) * (pos - lo)
}

const pcts = (sorted: ArrayLike<number>): Percentiles => ({
  p10: percentile(sorted, 0.1),
  p25: percentile(sorted, 0.25),
  p50: percentile(sorted, 0.5),
  p75: percentile(sorted, 0.75),
  p90: percentile(sorted, 0.9),
})

/** Months shown in the fan: evenly spaced, plus every event month and the one before it. */
function fanMonths(flows: PlanCashFlows, maxPoints: number): number[] {
  const n = flows.n
  if (n <= maxPoints) return Array.from({ length: n + 1 }, (_, m) => m)
  const stride = Math.ceil(n / maxPoints)
  const keep = new Set<number>([n])
  for (let m = 0; m < n; m += stride) keep.add(m)
  for (const mark of flows.marks) {
    keep.add(mark.month - 1)
    keep.add(mark.month)
  }
  return [...keep].filter((m) => m >= 0 && m <= n).sort((a, b) => a - b)
}

export function simulateGoal(input: SimulationInput): GoalSimulation {
  const { flows, base, target } = input
  const n = flows.n
  const paths = Math.max(MIN_PATHS, Math.min(input.paths ?? DEFAULT_PATHS, Math.floor(WORK_BUDGET / Math.max(1, n))))
  const { mu, sigma } = logParams({ returnPct: input.returnPct, volPct: input.volPct })
  const muM = mu / 12
  const sigmaM = sigma / Math.sqrt(12)
  const uniform = mulberry32(input.seed ?? DEFAULT_SEED)
  const normal = normals(uniform)

  const months = fanMonths(flows, input.maxPoints ?? 120)
  const slot = new Map(months.map((m, i) => [m, i]))
  const samples = months.map(() => new Float64Array(paths))
  const terminal = new Float64Array(paths)
  const required = new Float64Array(paths)
  const drawdowns = new Float64Array(paths)
  let reached = 0
  let ranOut = 0

  for (let p = 0; p < paths; p++) {
    let a = flows.start // start + events, with no contribution
    let b = 0 // the contribution stream for a base of 1
    let logIndex = 0
    let peak = 0
    let worst = 0
    let dipped = false
    const s0 = slot.get(0)
    if (s0 !== undefined) samples[s0]![p] = a
    for (let m = 1; m <= n; m++) {
      const z = normal() * (uniform() < STRESS_PROB ? STRESS_SCALE : 1) * CALM_SCALE
      const logR = muM + sigmaM * z
      const g = Math.exp(logR)
      a = a * g + flows.events[m - 1]!
      b = b * g + flows.baseFactor[m - 1]!
      const v = a + base * b
      if (v < 0) dipped = true
      logIndex += logR
      if (logIndex > peak) peak = logIndex
      else if (logIndex - peak < worst) worst = logIndex - peak
      const s = slot.get(m)
      if (s !== undefined) samples[s]![p] = v
    }
    const end = a + base * b
    terminal[p] = end
    if (end >= target - 0.005) reached++
    if (dipped) ranOut++
    drawdowns[p] = (Math.exp(worst) - 1) * 100
    required[p] = b > 0 ? Math.max(0, (target - a) / b) : a >= target ? 0 : Infinity
  }

  terminal.sort()
  required.sort()
  drawdowns.sort()
  const fan = months.map((m, i) => {
    const sorted = samples[i]!.sort()
    return { month: m, date: flows.dates[m]!, deflator: flows.deflators[m]!, ...pcts(sorted) }
  })
  const term = pcts(terminal)
  return {
    paths,
    n,
    successPct: round1((reached / paths) * 100),
    terminal: term,
    badCaseGap: Math.max(0, target - term.p10),
    eventShortfallPct: round1((ranOut / paths) * 100),
    drawdown: { p50: round1(percentile(drawdowns, 0.5)), p10: round1(percentile(drawdowns, 0.1)) },
    fan,
    requiredSorted: required,
  }
}

/**
 * The base monthly contribution that gives at least `confPct` % chance of reaching the target
 * (null = no contribution can, e.g. the target date is today).
 */
export function requiredMonthlyFor(sim: Pick<GoalSimulation, 'requiredSorted'>, confPct: number): number | null {
  const r = sim.requiredSorted
  if (r.length === 0) return null
  const k = Math.min(r.length - 1, Math.max(0, Math.ceil((confPct / 100) * r.length) - 1))
  const v = r[k]!
  return Number.isFinite(v) ? v : null
}

export type MixComparison = Assumption & {
  growthPct: number
  mix: MixItem[]
  successPct: number
  /** the 1-in-10 bad case on the target date */
  p10: number
  current: boolean
}

/**
 * What-if table: the goal's chance with the current mix and with the same mix shifted to
 * 20 / 40 / 60 / 80 % growth assets. Mechanical — it compares mixes, it does not pick holdings.
 */
export function compareMixes(
  input: Omit<SimulationInput, 'returnPct' | 'volPct'>,
  current: readonly MixItem[],
  groups: Record<RiskGroup, Assumption>,
  levels: readonly number[] = [20, 40, 60, 80],
): MixComparison[] {
  const rows: MixComparison[] = []
  const run = (mix: MixItem[], isCurrent: boolean) => {
    const m = portfolioMoments(mix, groups)
    const sim = simulateGoal({ ...input, ...m, paths: input.paths ?? 800, maxPoints: 2 })
    rows.push({ ...m, growthPct: growthPct(mix), mix, successPct: sim.successPct, p10: sim.terminal.p10, current: isCurrent })
  }
  run([...current], true)
  for (const level of levels) if (Math.abs(level - growthPct(current)) >= 5) run(shiftMix(current, level), false)
  return rows.sort((a, b) => a.growthPct - b.growthPct)
}

function round1(x: number): number {
  return Math.round(x * 10) / 10
}
