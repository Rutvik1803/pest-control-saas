/** What the build writes into the service worker in place of the placeholder. */
export const BUILD_PLACEHOLDER = '__BUILD_ID__'

/**
 * Writes a fingerprint of the build into the service worker file. The browser decides whether there is a new version by
 * comparing this file byte for byte, so it must change whenever the app does. It fails (and so stops the build) if the
 * placeholder is missing or appears more than once, because a worker that was not stamped would never update.
 */
export function stampServiceWorker(source: string, buildId: string): string {
  if (!/^[a-f0-9]{8,64}$/.test(buildId)) throw new Error('The build fingerprint must be 8 to 64 hexadecimal characters')
  const count = source.split(BUILD_PLACEHOLDER).length - 1
  if (count !== 1) throw new Error(`The service worker must contain ${BUILD_PLACEHOLDER} exactly once (found ${count})`)
  return source.replace(BUILD_PLACEHOLDER, buildId)
}
