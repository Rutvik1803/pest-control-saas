import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

import type { LoginValues } from './loginSchema'

export type SessionUser = components['schemas']['UserOut']

/** Signs in. On success the server sets the session cookie itself; this code never sees or keeps it. */
export function login(values: LoginValues): Promise<SessionUser> {
  return unwrap(client.POST('/auth/login', { body: values }))
}
