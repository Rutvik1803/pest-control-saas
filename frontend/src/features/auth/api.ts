import { ApiError, client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

import type { LoginValues } from './loginSchema'

export type SessionUser = components['schemas']['UserOut']
export type Role = SessionUser['role']

/** Signs in. On success the server sets the session cookie itself; this code never sees or keeps it. */
export function login(values: LoginValues): Promise<SessionUser> {
  return unwrap(client.POST('/auth/login', { body: values }))
}

/** Who is signed in? Resolves to null when nobody is (a normal answer, not an error). */
export async function fetchMe(): Promise<SessionUser | null> {
  try {
    return await unwrap(client.GET('/auth/me'))
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

/** Ends the session on the server (a copied cookie stops working at once) and clears the cookie. */
export async function logout(): Promise<void> {
  await unwrap(client.POST('/auth/logout'))
}

export function changePassword(values: { currentPassword: string; newPassword: string }): Promise<unknown> {
  return unwrap(client.POST('/auth/change-password', { body: { current_password: values.currentPassword, new_password: values.newPassword } }))
}
