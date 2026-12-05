#!/usr/bin/env node
/**
 * Generates the PWA icon set in public/icons/ (D-02) from one drawing: the shell logo — a
 * rounded square with the #8E9BF0 → #C3A6F0 → #F2A0BF gradient and a white "P" (drawn as a
 * path, so no font is needed).
 *
 *   node scripts/dev/make-icons.mjs
 *
 * Writes icon.svg (source of truth for browsers), PNGs rendered with Playwright's Chromium
 * (192, 512, maskable 512, apple-touch 180, favicon 32/48, notification badge 96) and
 * public/favicon.ico. Re-run after changing the drawing; the outputs are committed.
 */
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = path.join(root, 'public/icons')
fs.mkdirSync(outDir, { recursive: true })

const GRADIENT = `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8E9BF0"/>
      <stop offset="0.55" stop-color="#C3A6F0"/>
      <stop offset="1" stop-color="#F2A0BF"/>
    </linearGradient>`
/** Bold geometric "P" on a 512 grid: stem + bowl with an even-odd counter, optically centred. */
const GLYPH_PATH = 'M176 136H282a82 82 0 0 1 0 164H232V376H176Z M232 188V248H280a30 30 0 0 0 0-60Z'
const glyph = (fill = '#fff', scale = 1) =>
  `<path transform="translate(256 256) scale(${scale}) translate(-266 -256)" fill="${fill}" fill-rule="evenodd" d="${GLYPH_PATH}"/>`

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">\n  <defs>\n    ${GRADIENT}\n  </defs>\n  ${body}\n</svg>\n`

/** Rounded mark with transparent corners — favicon, manifest "any" icons. */
const rounded = svg(`<rect width="512" height="512" rx="160" fill="url(#g)"/>\n  ${glyph()}`)
/** Full-bleed square — maskable icon and apple-touch icon (the OS applies its own mask). */
const fullBleed = svg(`<rect width="512" height="512" fill="url(#g)"/>\n  ${glyph('#fff', 0.92)}`)
/** Monochrome silhouette for the notification badge (Android status bar). */
const badge = svg(glyph('#fff', 1.7))

fs.writeFileSync(path.join(outDir, 'icon.svg'), rounded)

const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 1 })

async function render(markup, size, file) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${markup.replace('width="512" height="512"', `width="${size}" height="${size}" style="display:block"`)}</body></html>`,
  )
  const buf = await page.screenshot({ omitBackground: true, type: 'png', clip: { x: 0, y: 0, width: size, height: size } })
  if (file) fs.writeFileSync(path.join(outDir, file), buf)
  return buf
}

await render(rounded, 192, 'icon-192.png')
await render(rounded, 512, 'icon-512.png')
await render(fullBleed, 512, 'icon-maskable-512.png')
await render(fullBleed, 192, 'icon-maskable-192.png')
await render(fullBleed, 180, 'apple-touch-icon.png')
await render(badge, 96, 'badge-96.png')
const fav32 = await render(rounded, 32, 'favicon-32.png')
const fav48 = await render(rounded, 48)
await browser.close()

/** ICO container holding PNG images (supported by every current browser). */
function ico(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  const entries = []
  let offset = 6 + 16 * images.length
  for (const { size, data } of images) {
    const e = Buffer.alloc(16)
    e.writeUInt8(size >= 256 ? 0 : size, 0)
    e.writeUInt8(size >= 256 ? 0 : size, 1)
    e.writeUInt8(0, 2)
    e.writeUInt8(0, 3)
    e.writeUInt16LE(1, 4)
    e.writeUInt16LE(32, 6)
    e.writeUInt32LE(data.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += data.length
    entries.push(e)
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)])
}
fs.writeFileSync(path.join(root, 'public/favicon.ico'), ico([{ size: 32, data: fav32 }, { size: 48, data: fav48 }]))

for (const f of [...fs.readdirSync(outDir).map((n) => path.join('public/icons', n)), 'public/favicon.ico']) {
  console.log(`${f}  ${fs.statSync(path.join(root, f)).size} B`)
}
