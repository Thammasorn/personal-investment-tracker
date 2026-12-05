import type { BuyPlanStatus } from '@/db/schema/core'
import type { PastelName } from '@/theme/tokens'

/** Status chip colour of a buy plan (shared by server and client components). */
export const PLAN_STATUS_TONE: Record<BuyPlanStatus, PastelName> = {
  WATCHING: 'sky',
  READY: 'mint',
  BOUGHT: 'lavender',
  PAUSED: 'grey',
  EXPIRED: 'grey',
  DROPPED: 'grey',
}
