import { redirect } from 'next/navigation'
import { routes } from '@/lib/routes'
import { getSessionUser, hasOwner } from '@/server/session'
import { AuthForm } from '../AuthForm'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'เริ่มต้นใช้งาน' }

export default async function SetupPage() {
  if (await getSessionUser()) redirect(routes.home())
  if (await hasOwner()) redirect(routes.login())
  return <AuthForm mode="setup" />
}
