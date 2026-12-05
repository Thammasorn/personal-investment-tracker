#!/usr/bin/env node
/**
 * Prints a fresh VAPID key pair for Web Push (D-08) as the three lines to paste into `.env`:
 *
 *   node scripts/gen-vapid.mjs [mailto:you@example.com]
 *
 * Restart the server afterwards. Changing the keys invalidates existing device subscriptions
 * (each device just has to switch notifications on again in แจ้งเตือน → ช่องทาง & เวลา).
 */
import { generateVAPIDKeys } from 'web-push'

const subject = process.argv[2] ?? 'mailto:owner@example.com'
const { publicKey, privateKey } = generateVAPIDKeys()
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKey}`)
console.log(`VAPID_PRIVATE_KEY=${privateKey}`)
console.log(`VAPID_SUBJECT=${subject}`)
