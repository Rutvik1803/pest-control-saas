/*
 * Pest Control service worker.
 *
 * What it does: keeps the app's OWN files (the page that starts it, its scripts, styles and fonts) on the phone, so the app
 * opens at once, even with a weak or no signal.
 *
 * What it never does: keep or answer anything from /api. Customers, prices, bills, photos and everything else that is data
 * always comes from the server and is never written to the phone's cache. (A lost or shared phone must not hold a copy of
 * the business, and a stale price or bill must never be shown as if it were current.) Pages the server makes for printing
 * (bills, reports, receipts) are under /api too, so they are never touched either.
 *
 * Updates: a new version installs quietly and WAITS. The app shows "A new version is ready" and only switches when the person
 * taps Update, so nothing reloads while somebody is typing.
 *
 * This file is plain JavaScript on purpose (it is served as it is, and tested by running it). The build id below is replaced at
 * build time by a fingerprint of the build; that is what makes the browser notice that there is a new version.
 */
const BUILD = '__BUILD_ID__'
// Every built script and stylesheet, written in by the build. The app is split into pieces that load when a screen is first opened;
// they are not named in the start page, so they are saved too, or a screen not yet visited would not open without a signal.
const FILES = JSON.parse('__PRECACHE_LIST__')
const CACHE = `app-${BUILD}`
const SHELL = '/index.html'
// Looked up ignoring "Vary": servers often say `Vary: Origin`, and a page's script request carries an Origin header that the request made
// at install time did not, so without this a saved file would be reported as missing. These are the app's own files, the same for everyone.
const LOOKUP = { ignoreVary: true }

/** The built files an index.html asks for, such as /assets/index-ab12cd34.js. */
function assetsIn(html) {
  const found = new Set()
  for (const match of html.matchAll(/(?:src|href)="(\/assets\/[^"#?]+)"/g)) found.add(match[1])
  return [...found]
}

const OFFLINE_PAGE =
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Pest Control</title><body style="font:18px system-ui;margin:2rem;max-width:30rem">' +
  '<h1>You are offline</h1><p>The app has not been saved on this phone yet. Connect to the internet once and open it again.</p></body></html>'

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      const shell = await fetch(SHELL, { cache: 'no-store' })
      if (!shell.ok) throw new Error('The app page could not be fetched')
      const html = await shell.clone().text()
      await cache.put(SHELL, shell)
      for (const url of new Set([...assetsIn(html), ...FILES])) {
        const response = await fetch(url)
        if (!response.ok) throw new Error(`${url} could not be fetched`) // the install fails as a whole: the old version stays in charge
        await cache.put(url, response)
      }
    })(),
  )
})

// The new version waits. Only when the person agrees, the app sends this message.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith('app-') && name !== CACHE) await caches.delete(name) // older versions' files
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return // not ours: the browser does what it always does
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return // never: this is data
  if (request.mode === 'navigate') {
    event.respondWith(openApp())
    return
  }
  if (url.pathname.startsWith('/assets/')) event.respondWith(builtFile(request))
})

/** Every address of the app is the same page (the app decides what to show), so any address opens the saved one. */
async function openApp() {
  const cache = await caches.open(CACHE)
  const saved = await cache.match(SHELL, LOOKUP)
  if (saved) return saved
  try {
    return await fetch(SHELL)
  } catch {
    return new Response(OFFLINE_PAGE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
}

/** The built files have fingerprints in their names, so a saved one is always the right one. Anything not saved yet (a font) is saved the first time. */
async function builtFile(request) {
  const cache = await caches.open(CACHE)
  const saved = await cache.match(request, LOOKUP)
  if (saved) return saved
  const response = await fetch(request)
  if (response.ok) await cache.put(request, response.clone())
  return response
}
