import { z } from 'zod'

/**
 * Zod (the form-checking library) can speed itself up by building code with `new Function`, after testing whether the browser
 * allows that. A strict Content-Security-Policy forbids it (and reports a violation on every page load for the test), so it is
 * switched off: the checks run the same, a little slower, which no form here would notice. Imported once, at start-up.
 */
z.config({ jitless: true })

export const zodIsJitless = (): boolean => z.config().jitless === true
