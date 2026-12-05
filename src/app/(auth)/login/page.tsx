import { redirect } from 'next/navigation'
import { routes } from '@/lib/routes'
import { getSessionUser, hasOwner } from '@/server/session'
import { AuthForm } from '../AuthForm'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'เข้าสู่ระบบ' }

export default async function LoginPage() {
  if (await getSessionUser()) redirect(routes.home())
  if (!(await hasOwner())) redirect(routes.setup())
  return <AuthForm mode="login" />
}
