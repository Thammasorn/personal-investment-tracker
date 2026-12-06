/**
 * Email delivery for the daily digest and urgent alerts (D-08) — only active when `SMTP_URL`
 * is set (e.g. smtps://user:pass@smtp.example.com:465). `SMTP_FROM` is the sender address.
 */
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { user } from '@/db/schema'

export type EmailMessage = { to: string; subject: string; text: string; html?: string }
export type EmailTransport = (message: EmailMessage) => Promise<void>

let testTransport: EmailTransport | null = null

/** Tests replace the SMTP call (and thereby "configure" email). Pass null to restore. */
export function setEmailTransportForTests(t: EmailTransport | null) {
  testTransport = t
}

export function isEmailConfigured(): boolean {
  return !!testTransport || !!process.env.SMTP_URL?.trim()
}

const realTransport: EmailTransport = async (message) => {
  const { createTransport } = await import('nodemailer')
  const transport = createTransport(process.env.SMTP_URL!.trim())
  await transport.sendMail({
    from: process.env.SMTP_FROM?.trim() || 'Portracker <no-reply@portracker.local>',
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  })
}

/** Sends to the user's account email. Never throws; returns whether the message was handed over. */
export async function sendEmailToUser(userId: string, message: Omit<EmailMessage, 'to'>): Promise<boolean> {
  if (!isEmailConfigured()) return false
  try {
    const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId))
    if (!row?.email) return false
    await (testTransport ?? realTransport)({ ...message, to: row.email })
    return true
  } catch (err) {
    console.error('[email] delivery failed', err instanceof Error ? err.message : err)
    return false
  }
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Absolute URL for links inside emails. */
export function appUrl(href: string): string {
  const base = (process.env['NEXT_PUBLIC_APP_URL'] || process.env.BETTER_AUTH_URL || 'http://localhost:3210').replace(/\/$/, '')
  return href.startsWith('http') ? href : `${base}${href.startsWith('/') ? '' : '/'}${href}`
}
