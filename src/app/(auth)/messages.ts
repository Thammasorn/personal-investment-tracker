import { defineMessages } from '@/i18n'

/** Sign-in and first-run owner setup (ACC-01, D-03). */
export const authMessages = defineMessages({
  th: {
    login: { title: 'ยินดีต้อนรับกลับมา', sub: 'เข้าสู่ระบบเพื่อดูพอร์ตของคุณ', submit: 'เข้าสู่ระบบ' },
    setup: { title: 'เริ่มต้นใช้งาน Portracker', sub: 'สร้างบัญชีเจ้าของระบบ (มีได้บัญชีเดียว)', submit: 'สร้างบัญชีและเริ่มใช้งาน' },
    name: 'ชื่อที่ใช้แสดง',
    email: 'อีเมล',
    password: 'รหัสผ่าน',
    confirmPassword: 'พิมพ์รหัสผ่านอีกครั้ง',
    showPassword: 'แสดงรหัสผ่าน',
    hidePassword: 'ซ่อนรหัสผ่าน',
    passwordHint: 'อย่างน้อย 8 ตัวอักษร',
    mismatch: 'รหัสผ่านสองช่องไม่ตรงกัน',
    wrongLogin: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    passwordTooShort: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร',
    setupFailed: 'สร้างบัญชีไม่สำเร็จ ลองใหม่อีกครั้ง',
    offline: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่',
    errors: {
      tooMany: 'ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่',
      passwordTooLong: 'รหัสผ่านยาวเกินไป (ไม่เกิน 128 ตัวอักษร)',
      invalidEmail: 'รูปแบบอีเมลไม่ถูกต้อง',
      exists: 'อีเมลนี้มีบัญชีอยู่แล้ว — ไปที่หน้าเข้าสู่ระบบแทน',
      ownerExists: 'ระบบนี้มีเจ้าของแล้ว — เข้าสู่ระบบด้วยบัญชีเดิม',
      generic: 'เข้าสู่ระบบไม่สำเร็จ ลองใหม่อีกครั้ง',
    },
    recoverLogin: 'ลืมรหัสผ่าน? ระบบนี้ไม่มีการกู้คืนทางอีเมล — ผู้ดูแลเซิร์ฟเวอร์ตั้งรหัสใหม่ได้ด้วยคำสั่ง npx tsx scripts/reset-password.ts',
    recoverSetup: 'จดรหัสผ่านเก็บไว้ให้ดี — ระบบนี้ไม่มีการกู้คืนทางอีเมล ถ้าลืม ต้องให้ผู้ดูแลเซิร์ฟเวอร์ตั้งใหม่ด้วยคำสั่ง npx tsx scripts/reset-password.ts',
  },
  en: {
    login: { title: 'Welcome back', sub: 'Sign in to see your portfolio', submit: 'Sign in' },
    setup: { title: 'Get started with Portracker', sub: 'Create the owner account (there can be only one)', submit: 'Create account and start' },
    name: 'Display name',
    email: 'Email',
    password: 'Password',
    confirmPassword: 'Type the password again',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    passwordHint: 'At least 8 characters',
    mismatch: 'The two passwords do not match',
    wrongLogin: 'Wrong email or password',
    passwordTooShort: 'The password must be at least 8 characters',
    setupFailed: 'Could not create the account — please try again',
    offline: 'Cannot reach the server — please try again',
    errors: {
      tooMany: 'Too many attempts — wait a moment and try again',
      passwordTooLong: 'The password is too long (128 characters max)',
      invalidEmail: 'That email address does not look right',
      exists: 'This email already has an account — sign in instead',
      ownerExists: 'This app already has an owner — sign in with that account',
      generic: 'Could not sign in — please try again',
    },
    recoverLogin: 'Forgot your password? There is no email recovery — the server admin can set a new one with npx tsx scripts/reset-password.ts',
    recoverSetup: 'Keep your password safe — there is no email recovery. If you forget it, the server admin must reset it with npx tsx scripts/reset-password.ts',
  },
})

export type AuthMessages = (typeof authMessages)['th']
