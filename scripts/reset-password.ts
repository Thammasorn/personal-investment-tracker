/**
 * Reset the owner's password (there is no "forgot password" e-mail flow — single owner, SET-*).
 *
 * Asks for the new password (hidden, typed twice), hashes it exactly like Better Auth does and prints
 * one SQL block on stdout. Pipe it into the database you want to change:
 *
 *   # production (Docker)
 *   npx tsx scripts/reset-password.ts [email] | \
 *     docker compose -f docker/docker-compose.prod.yml --env-file .env.production exec -T db psql -U portracker -d portracker
 *
 * Without an e-mail it changes the only account (and fails if there is more than one). The SQL also
 * deletes the user's sessions, so every signed-in device has to log in again. Nothing is changed
 * when the account is not found.
 */
import { hashPassword } from 'better-auth/crypto'

const MIN = 8
const MAX = 128

/** Reads one line; hidden when stdin is a terminal, plain when piped (for scripted use). */
function ask(prompt: string): Promise<string> {
  process.stderr.write(prompt)
  const stdin = process.stdin
  if (!stdin.isTTY) {
    return new Promise((resolve) => {
      let buf = ''
      const onData = (chunk: Buffer) => {
        buf += chunk.toString('utf8')
        const nl = buf.indexOf('\n')
        if (nl >= 0) {
          stdin.off('data', onData)
          stdin.pause()
          stdin.unshift(Buffer.from(buf.slice(nl + 1)))
          process.stderr.write('\n')
          resolve(buf.slice(0, nl).replace(/\r$/, ''))
        }
      }
      stdin.on('data', onData)
      stdin.resume()
    })
  }
  return new Promise((resolve) => {
    let value = ''
    stdin.setRawMode(true)
    stdin.resume()
    const onData = (chunk: Buffer) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off('data', onData)
          process.stderr.write('\n')
          resolve(value)
          return
        }
        if (ch === '\u0003') {
          stdin.setRawMode(false)
          process.stderr.write('\nยกเลิก\n')
          process.exit(130)
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1)
        else value += ch
      }
    }
    stdin.on('data', onData)
  })
}

const sqlText = (s: string) => `'${s.replace(/'/g, "''")}'`

async function main() {
  const email = process.argv[2]?.trim() || null
  const password = await ask(`รหัสผ่านใหม่${email ? ` ของ ${email}` : ''} (อย่างน้อย ${MIN} ตัวอักษร): `)
  if (password.length < MIN || password.length > MAX) {
    process.stderr.write(`รหัสผ่านต้องยาว ${MIN}–${MAX} ตัวอักษร — ยังไม่ได้เปลี่ยนอะไร\n`)
    process.exit(1)
  }
  const again = await ask('พิมพ์ซ้ำอีกครั้ง: ')
  if (again !== password) {
    process.stderr.write('รหัสผ่านสองครั้งไม่ตรงกัน — ยังไม่ได้เปลี่ยนอะไร\n')
    process.exit(1)
  }
  const hash = await hashPassword(password)
  // a sub-select returning two rows raises an error → no e-mail + several users changes nothing
  const who = email ? `(SELECT id FROM "user" WHERE lower(email) = lower(${sqlText(email)}))` : '(SELECT id FROM "user")'
  process.stdout.write(
    [
      'DO $reset$',
      'DECLARE uid text; n int;',
      'BEGIN',
      `  uid := ${who};`,
      "  IF uid IS NULL THEN RAISE EXCEPTION 'ไม่พบบัญชีนี้ — ยังไม่ได้เปลี่ยนอะไร'; END IF;",
      `  UPDATE account SET password = ${sqlText(hash)}, updated_at = now() WHERE provider_id = 'credential' AND user_id = uid;`,
      '  GET DIAGNOSTICS n = ROW_COUNT;',
      "  IF n <> 1 THEN RAISE EXCEPTION 'บัญชีนี้ไม่มีรหัสผ่านแบบอีเมล — ยังไม่ได้เปลี่ยนอะไร'; END IF;",
      '  DELETE FROM session WHERE user_id = uid;',
      "  RAISE NOTICE 'ตั้งรหัสผ่านใหม่แล้ว (อีเมล: %) — ทุกอุปกรณ์ต้องเข้าสู่ระบบใหม่', (SELECT email FROM \"user\" WHERE id = uid);",
      'END',
      '$reset$;',
      '',
    ].join('\n'),
  )
}

main().catch((e) => {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
  process.exit(1)
})
