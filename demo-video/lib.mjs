// Tools for recording the demo video: drive the real app on a phone-sized screen, take a picture at each step, put a caption and a ring
// round the thing being tapped, and lay each picture on a 1080x1920 (phone-shaped) frame. encode.swift then turns the frames into an MP4.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '../frontend/node_modules/playwright/index.mjs'

export const BASE = 'http://localhost:4173'
export const PASSWORD = 'Demo-Pest-2026'
export const PEOPLE = { owner: '9000011001', staff: '9000011002', imran: '9000011003', zubin: '9000011004' }
const FRAME = { width: 1080, height: 1920 }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function startBrowser() {
  return chromium.launch({ channel: 'chrome' })
}

const COMPOSER = `<!doctype html><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0}
  body{width:1080px;height:1920px;background:linear-gradient(180deg,#064d26,#04391c);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#fff;overflow:hidden;position:relative}
  .part{position:absolute;left:60px;right:60px;top:44px;font-size:30px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#f4b82e}
  .cap{position:absolute;left:60px;right:60px;top:96px;height:240px;font-size:56px;line-height:1.22;font-weight:800;display:flex;align-items:center}
  .phone{position:absolute;left:180px;top:356px;width:720px;height:1536px;border:10px solid #0b130f;border-radius:44px;overflow:hidden;background:#fff;box-shadow:0 30px 70px rgba(0,0,0,.55)}
  .phone img{display:block;width:700px;height:1516px}
  .card{position:absolute;inset:0;padding:120px 90px;display:none;flex-direction:column;justify-content:center;gap:36px}
  .card h1{font-size:92px;line-height:1.08;letter-spacing:-.02em}
  .card h2{font-size:48px;font-weight:600;color:#cfe5d5;line-height:1.3}
  .card ul{list-style:none;padding:0;display:flex;flex-direction:column;gap:26px}
  .card li{font-size:46px;line-height:1.28;padding-left:64px;position:relative}
  .card li::before{content:"";position:absolute;left:0;top:10px;width:34px;height:34px;border-radius:50%;background:#f4b82e}
  .card .tag{font-size:34px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#f4b82e}
  body.is-card .card{display:flex}body.is-card .cap,body.is-card .phone,body.is-card .part{display:none}
</style>
<div class="part" id="part"></div><div class="cap" id="cap"></div><div class="phone"><img id="shot" alt=""></div>
<div class="card" id="card"><div class="tag" id="ctag"></div><h1 id="ch1"></h1><h2 id="ch2"></h2><ul id="cul"></ul></div>`

export class Reel {
  constructor(browser, outDir, partLabel) {
    this.browser = browser
    this.outDir = outDir
    this.partLabel = partLabel
    this.frames = []
    this.contexts = []
    mkdirSync(outDir, { recursive: true })
  }

  async composer() {
    if (!this._composer) {
      const ctx = await this.browser.newContext({ viewport: FRAME, deviceScaleFactor: 1 })
      this.contexts.push(ctx)
      this._composer = await ctx.newPage()
      await this._composer.setContent(COMPOSER)
    }
    return this._composer
  }

  /** A phone-sized window on the real app. */
  async phone({ offline = false } = {}) {
    const ctx = await this.browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
    this.contexts.push(ctx)
    const page = await ctx.newPage()
    page.setDefaultTimeout(30_000)
    return { ctx, page }
  }

  async signIn(page, phone) {
    await page.goto('/login')
    await page.getByLabel('Phone number').fill(phone)
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    const answered = page.waitForResponse((r) => r.url().endsWith('/api/auth/login'))
    await page.getByRole('button', { name: 'Sign in' }).click()
    await answered
    await page.waitForURL((u) => u.pathname !== '/login')
    await this.settle(page)
  }

  /** Waits until the screen has finished loading (the app shows "Opening…" or "Loading" while it does). */
  async settle(page, ms = 700) {
    await page.waitForLoadState('networkidle').catch(() => {})
    for (let i = 0; i < 40; i += 1) {
      const busy = await page.evaluate(() => /Opening…|Loading|Checking your sign-in|Working|Updating…|Saving…|Sending…/.test(document.querySelector('main')?.innerText ?? '')).catch(() => false)
      if (!busy) break
      await sleep(250)
    }
    await sleep(ms)
  }

  /** A gold ring (and a small finger dot) round one or more things the viewer should look at or tap. */
  async ring(page, ...targets) {
    const boxes = []
    for (const target of targets.flat()) {
      if (!target) continue
      let box = await target.first().boundingBox({ timeout: 3000 }).catch(() => null)
      // keep what we point at clear of the fixed top bar and the bottom menu: if it is not in the safe middle, scroll it up first
      if (box && (box.y < 70 || box.y + box.height > 844 - 90) && !(await target.first().evaluate((el) => !!el.closest('nav, header')).catch(() => false))) {
        await this.reveal(page, target)
        box = await target.first().boundingBox({ timeout: 3000 }).catch(() => null)
      }
      if (box) boxes.push(box)
    }
    await page.evaluate((list) => {
      document.querySelectorAll('.__ring').forEach((e) => e.remove())
      for (const b of list) {
        const r = document.createElement('div')
        r.className = '__ring'
        r.style.cssText = `position:fixed;left:${b.x - 6}px;top:${b.y - 6}px;width:${b.width + 12}px;height:${b.height + 12}px;border:4px solid #f4b82e;border-radius:16px;box-shadow:0 0 0 7px rgba(244,184,46,.35);pointer-events:none;z-index:2147483646`
        document.body.appendChild(r)
      }
      const b = list[0]
      if (b) {
        const dot = document.createElement('div')
        dot.className = '__ring'
        dot.style.cssText = `position:fixed;left:${b.x + Math.min(b.width - 30, b.width * 0.78)}px;top:${b.y + b.height * 0.5 - 4}px;width:34px;height:34px;border-radius:50%;background:rgba(244,184,46,.7);border:4px solid #fff;pointer-events:none;z-index:2147483647;box-shadow:0 2px 8px rgba(0,0,0,.4)`
        document.body.appendChild(dot)
      }
    }, boxes)
  }

  /** Scrolls so that the thing is near the top of the screen (below the app's top bar), where it is easy to see. */
  async reveal(page, target, top = 150) {
    const y = await target.first().evaluate((el, top) => el.getBoundingClientRect().top + window.scrollY - top, top)
    await page.evaluate((y) => window.scrollTo(0, Math.max(0, y)), y)
    await sleep(250)
  }

  async unring(page) {
    await page.evaluate(() => document.querySelectorAll('.__ring').forEach((e) => e.remove()))
  }

  async compose(shotBuffer, caption) {
    const page = await this.composer()
    await page.evaluate(
      async ({ shot, caption, part }) => {
        document.body.classList.remove('is-card')
        document.getElementById('part').textContent = part
        const cap = document.getElementById('cap')
        cap.textContent = caption
        cap.style.fontSize = (caption.length <= 60 ? 56 : caption.length <= 100 ? 48 : caption.length <= 140 ? 42 : 37) + 'px'
        const img = document.getElementById('shot')
        img.src = `data:image/png;base64,${shot}`
        await img.decode()
      },
      { shot: shotBuffer.toString('base64'), caption, part: this.partLabel },
    )
    return page.screenshot({ type: 'png' })
  }

  push(png, caption, seconds) {
    const n = String(this.frames.length + 1).padStart(3, '0')
    const file = join(this.outDir, `frame-${n}.png`)
    writeFileSync(file, png)
    const reading = 1.8 + caption.length / 14
    this.frames.push({ file, seconds: Math.round((seconds ?? Math.min(Math.max(reading, 3.4), 9)) * 10) / 10, caption })
  }

  /** One step of the film: a picture of the phone screen, with a caption (and an optional ring) laid on the frame. */
  async frame(page, caption, { ring = null, seconds, settle = true } = {}) {
    if (settle) await this.settle(page, 350)
    if (ring) await this.ring(page, ring)
    else await this.unring(page)
    const shot = await page.screenshot({ type: 'png' })
    this.push(await this.compose(shot, caption), caption, seconds)
    await this.unring(page)
  }

  /** A full-screen card of plain words (a title, or an explanation that is not a screen of the app). */
  async card({ tag = '', title, subtitle = '', bullets = [], seconds }) {
    const page = await this.composer()
    await page.evaluate(
      ({ tag, title, subtitle, bullets }) => {
        document.body.classList.add('is-card')
        document.getElementById('ctag').textContent = tag
        document.getElementById('ch1').textContent = title
        document.getElementById('ch2').textContent = subtitle
        document.getElementById('cul').innerHTML = ''
        for (const b of bullets) {
          const li = document.createElement('li')
          li.textContent = b
          document.getElementById('cul').appendChild(li)
        }
      },
      { tag, title, subtitle, bullets },
    )
    const png = await page.screenshot({ type: 'png' })
    const words = [title, subtitle, ...bullets].join(' ').length
    this.push(png, title, seconds ?? Math.min(Math.max(2 + words / 16, 4), 12))
  }

  /** Writes the list the encoder reads. */
  finish(name) {
    const list = join(this.outDir, `${name}.json`)
    writeFileSync(list, JSON.stringify(this.frames.map(({ file, seconds }) => ({ file, seconds })), null, 1))
    const total = this.frames.reduce((s, f) => s + f.seconds, 0)
    console.log(`${name}: ${this.frames.length} frames, about ${Math.round(total)} s`)
    return list
  }

  async close() {
    for (const c of this.contexts) await c.close().catch(() => {})
  }
}
