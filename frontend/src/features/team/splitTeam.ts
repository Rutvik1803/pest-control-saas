import type { TeamMember } from './api'

/** People who can sign in first, then those whose access is switched off. The server's order (by name) is kept inside each group. */
export function splitTeam(team: TeamMember[]): { active: TeamMember[]; off: TeamMember[] } {
  return { active: team.filter((m) => m.is_active), off: team.filter((m) => !m.is_active) }
}
