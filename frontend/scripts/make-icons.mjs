// Makes the app's PNG icons from public/icon.svg, using the browser that the tests already use (nothing else to install).
//   node scripts/make-icons.mjs
// Run it again only when public/icon.svg changes, and commit the PNGs it writes to public/icons/.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { chromium } from '@playwright/test'

const ROOT = join(import.meta.dirname, '..', 'public')
const svg = readFileSync(join(ROOT, 'icon.svg'), 'utf8')
const GREEN = '#086733'

// "any": the rounded icon as drawn. "maskable": the phone cuts its own shape (circle, squircle...) out of a full square,
// so the artwork must be on a full green square with the shield kept inside the middle 80%.
const maskable = svg.replace('<rect width="512" height="512" rx="112" fill="' + GREEN + '"/>', '<rect width="512" height="512" fill="' + GREEN + '"/>')
  .replace('translate(96 96) scale(13.333)', 'translate(128 128) scale(10)')
if (maskable === svg) throw new Error('the maskable version was not made: icon.svg changed shape')
// "apple": iPhones round the corners themselves, so it too is a full square.
const apple = maskable.replace('translate(128 128) scale(10)', 'translate(106 106) scale(12)')

const jobs = [
  ['icons/icon-192.png', svg, 192],
  ['icons/icon-512.png', svg, 512],
  ['icons/icon-maskable-512.png', maskable, 512],
  ['icons/apple-touch-icon.png', apple, 180],
]

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
for (const [file, source, size] of jobs) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${source.replace('<svg ', '<svg width="100%" height="100%" ')}`)
  writeFileSync(join(ROOT, file), await page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }))
  console.log('wrote', file, `${size}x${size}`)
}
await browser.close()
