import type { Job, JobChange } from './api'

export type JobEdit = { technicianId: string; date: string; notes: string }

/**
 * Only what changed. A technician or a date is sent only when one is chosen and it differs (the server refuses to
 * clear either); the notes are sent trimmed, and an emptied note is sent as null, which clears it.
 */
export function buildJobPatch(original: Job, typed: JobEdit): JobChange {
  const patch: JobChange = {}
  if (typed.technicianId !== '' && Number(typed.technicianId) !== original.technician?.id) patch.technician_id = Number(typed.technicianId)
  if (typed.date !== '' && typed.date !== original.scheduled_date) patch.scheduled_date = typed.date
  const notes = typed.notes.trim()
  if (notes !== (original.notes ?? '').trim()) patch.notes = notes === '' ? null : notes
  return patch
}
