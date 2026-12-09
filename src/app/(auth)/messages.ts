import { defineMessages } from '@/i18n'

/** Sign-in and first-run owner setup (ACC-01, D-03). */
export const authMessages = defineMessages({
  th: {
    login: { title: 'ยินดีต้อนรับกลับมา', sub: 'เข้าสู่ระบบเพื่อดูพอร์ตของคุณ', submit: 'เข้าสู่ระบบ' },
    setup: { title: 'เริ่มต้นใช้งาน Portracker', sub: 'สร้างบัญชีเจ้าของระบบ (มีได้บัญชีเดียว)', submit: 'สร้างบัญชีและเริ่มใช้งาน' },
    name: 'ชื่อที่ใช้แสดง',
    email: 'อีเมล',
    password: 'รหัสผ่าน',
    passwordHint: 'อย่างน้อย 8 ตัวอักษร',
    wrongLogin: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    passwordTooShort: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร',
    setupFailed: 'สร้างบัญชีไม่สำเร็จ',
    offline: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่',
  },
  en: {
    login: { title: 'Welcome back', sub: 'Sign in to see your portfolio', submit: 'Sign in' },
    setup: { title: 'Get started with Portracker', sub: 'Create the owner account (there can be only one)', submit: 'Create account and start' },
    name: 'Display name',
    email: 'Email',
    password: 'Password',
    passwordHint: 'At least 8 characters',
    wrongLogin: 'Wrong email or password',
    passwordTooShort: 'The password must be at least 8 characters',
    setupFailed: 'Could not create the account',
    offline: 'Cannot reach the server — please try again',
  },
})
