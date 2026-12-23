import type { TeamMember } from './api'

export const ROLE_LABEL: Record<TeamMember['role'], string> = { owner: 'Owner', staff: 'Office staff', technician: 'Technician' }
