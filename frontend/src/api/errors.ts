/** Turns anything that can go wrong with a request into one predictable, user-friendly error. */

export class ApiError extends Error {
  /** HTTP status, or 0 when the server could not be reached or did not answer in time. */
  readonly status: number
  /** For a rejected form: the message for each field, e.g. { phone: "String should have at least 5 characters" }. */
  readonly fieldErrors: Record<string, string>
  readonly retryAfterSeconds: number | undefined

  constructor(status: number, message: string, fieldErrors: Record<string, string> = {}, retryAfterSeconds?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
    this.retryAfterSeconds = retryAfterSeconds
  }
}

const NETWORK = "We can't reach the server. Check your internet connection and try again."
const TIMEOUT = 'The server took too long to answer. Please try again.'
const SERVER = 'Something went wrong on our side. Please try again in a moment.'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** The backend answers {"detail": "text"}; a rejected form (422) answers {"detail": [{loc, msg}, ...]}. */
function readDetail(body: unknown): { text: string | undefined; fields: Record<string, string> } {
  const fields: Record<string, string> = {}
  if (!isRecord(body)) return { text: undefined, fields }
  const detail = body['detail']
  if (typeof detail === 'string') return { text: detail, fields }
  if (Array.isArray(detail)) {
    for (const item of detail) {
      if (!isRecord(item) || typeof item['msg'] !== 'string') continue
      const loc = Array.isArray(item['loc']) ? item['loc'] : []
      const name = String(loc[loc.length - 1] ?? 'form')
      if (!(name in fields)) fields[name] = item['msg']
    }
  }
  return { text: undefined, fields }
}

/**
 * Builds the error for a response that was not OK. Only the backend's own plain-text messages for 4xx answers
 * are shown (they are written for people). Server errors (5xx) and anything unexpected get a fixed sentence,
 * so internal detail can never reach the screen.
 */
export function errorFromResponse(status: number, body: unknown, retryAfterHeader?: string | null): ApiError {
  const { text, fields } = readDetail(body)
  const retry = retryAfterHeader && /^\d{1,5}$/.test(retryAfterHeader) ? Number(retryAfterHeader) : undefined

  if (status >= 500) return new ApiError(status, SERVER)
  if (status === 429) {
    const wait = retry ? ` Please wait ${retry} second${retry === 1 ? '' : 's'} and try again.` : ' Please wait a moment and try again.'
    return new ApiError(status, `Too many attempts.${wait}`, {}, retry)
  }
  if (status === 413) return new ApiError(status, 'That is too large to send. Please try something smaller.')
  if (status === 403) return new ApiError(status, "You don't have permission to do that.")
  if (status === 422 && Object.keys(fields).length > 0) {
    return new ApiError(status, 'Please check the highlighted fields.', fields)
  }
  if (status >= 400 && text) return new ApiError(status, text)
  if (status === 401) return new ApiError(status, 'Please sign in to continue.')
  if (status === 404) return new ApiError(status, 'We could not find that.')
  return new ApiError(status, 'That did not work. Please check what you entered and try again.')
}

/** A failure before any answer arrived: no connection, a timeout, or a cancelled request. */
export function errorFromException(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return new ApiError(0, TIMEOUT)
  }
  return new ApiError(0, NETWORK)
}
