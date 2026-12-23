/** What the build writes into the service worker in place of the placeholders. */
export const BUILD_PLACEHOLDER = '__BUILD_ID__'
export const FILES_PLACEHOLDER = '__PRECACHE_LIST__'

/** The only kind of file name the worker may be told to save: a built file in /assets, with a plain name. */
const ASSET_PATH = /^\/assets\/[A-Za-z0-9._-]+\.(js|css)$/

function once(source: string, placeholder: string): void {
  const count = source.split(placeholder).length - 1
  if (count !== 1) throw new Error(`The service worker must contain ${placeholder} exactly once (found ${count})`)
}

/**
 * Writes a fingerprint of the build, and the list of built files to save, into the service worker file.
 *
 * The browser decides whether there is a new version by comparing this file byte for byte, so it must change whenever the app
 * does. The list is needed because the app is split into pieces that load when a screen is first opened: they are not named in
 * the start page, and without the list a piece not yet opened would be missing when the phone is offline.
 *
 * It fails (and so stops the build) if a placeholder is missing or appears more than once, because a worker that was not
 * stamped would never update, and if a file name is anything but a plain built-file name, so nothing odd is ever written into it.
 */
export function stampServiceWorker(source: string, buildId: string, files: string[] = []): string {
  if (!/^[a-f0-9]{8,64}$/.test(buildId)) throw new Error('The build fingerprint must be 8 to 64 hexadecimal characters')
  for (const file of files) if (!ASSET_PATH.test(file)) throw new Error(`Not a plain built file name: ${file}`)
  once(source, BUILD_PLACEHOLDER)
  once(source, FILES_PLACEHOLDER)
  return source.replace(BUILD_PLACEHOLDER, buildId).replace(FILES_PLACEHOLDER, JSON.stringify([...new Set(files)].sort()))
}
