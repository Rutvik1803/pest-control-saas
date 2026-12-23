import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type Technician = components['schemas']['TechnicianOut']

/**
 * The business's active technicians, as a name and an id only (no phone, no pay). Owner and staff both use it, to
 * choose who does a job. The full team list, with pay, is the owner's and is a different endpoint.
 */
export function listTechnicians(signal?: AbortSignal): Promise<Technician[]> {
  return unwrap(client.GET('/technicians', { signal }))
}

export type TeamMember = components['schemas']['TeamMemberOut']
export type NewMember = components['schemas']['NewMemberIn']

/** Everyone in the business, access switched off or not. Owner only (it carries pay and phone numbers). */
export function listTeam(signal?: AbortSignal): Promise<TeamMember[]> {
  return unwrap(client.GET('/users', { signal }))
}

export function addMember(body: NewMember): Promise<TeamMember> {
  return unwrap(client.POST('/users', { body }))
}

/** The technician's fixed pay per job. It applies to jobs given to them from now on; existing jobs keep theirs. */
export function setMemberPay(id: number, jobCut: string): Promise<TeamMember> {
  return unwrap(client.PATCH('/users/{user_id}/pay', { params: { path: { user_id: id } }, body: { job_cut: jobCut } }))
}

/** Signs the person out of every device at once and stops them signing in again, until switched back on. */
export function deactivateMember(id: number): Promise<TeamMember> {
  return unwrap(client.POST('/users/{user_id}/deactivate', { params: { path: { user_id: id } } }))
}

/** Lets the person sign in again. It also clears a lock caused by too many wrong passwords. */
export function reactivateMember(id: number): Promise<TeamMember> {
  return unwrap(client.POST('/users/{user_id}/reactivate', { params: { path: { user_id: id } } }))
}

/** The owner sets a new password for a staff member or technician. The person is signed out everywhere. */
export function resetMemberPassword(id: number, newPassword: string): Promise<unknown> {
  return unwrap(client.POST('/users/{user_id}/reset-password', { params: { path: { user_id: id } }, body: { new_password: newPassword } }))
}
