import { OnboardingFlow } from '@/modules/settings/OnboardingFlow'
import type { RiskLevel } from '@/modules/settings/riskProfile'
import { getProfile } from '@/server/settings'
import { requireUser } from '@/server/session'

export const metadata = { title: 'เริ่มต้นใช้งาน' }

/** First-run tour. The dashboard sends new owners here while `onboardingDone` is false. */
export default async function OnboardingPage() {
  const user = await requireUser()
  const profile = await getProfile(user.id)
  const level = profile.riskLevel && profile.riskLevel >= 1 && profile.riskLevel <= 5 ? (profile.riskLevel as RiskLevel) : null
  return <OnboardingFlow name={profile.name} riskLevel={level} />
}
