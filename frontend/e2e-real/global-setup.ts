import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const BACKEND = join(import.meta.dirname, '..', '..', 'backend')
const PYTHON = join(BACKEND, '.venv', 'bin', 'python')

function script(...args: string[]): string {
  return execFileSync(PYTHON, ['scripts/test_account.py', ...args], { cwd: BACKEND, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}

type Account = { business_id: number; phone: string; password: string }

/**
 * Creates throwaway owners, each in a throwaway business, and
 * hands them to the tests through environment variables, in memory only. Teardown deletes everything and
 * fails the run if any row is left behind.
 */
export default function globalSetup() {
  // One account per purpose, because some tests change or lock the account they use.
  //   A_*: lockout   B: plain sign-in   C_*: password changes   D_*: an outsider, only ever read from (another business)   T: a technician and S: a staff member, both in B's business
  const accounts: Record<string, Account> = {
    A_PHONE: make(), A_DESKTOP: make(), B: make(), C_PHONE: make(), C_DESKTOP: make(), D_PHONE: make(), D_DESKTOP: make(),
  }
  accounts['T'] = JSON.parse(script('add-user', String(accounts['B']!.business_id), 'technician')) as Account
  accounts['S'] = JSON.parse(script('add-user', String(accounts['B']!.business_id), 'staff')) as Account
  for (const [name, account] of Object.entries(accounts)) {
    process.env[`REAL_${name}_PHONE`] = account.phone
    process.env[`REAL_${name}_PASSWORD`] = account.password
  }
  return () => {
    for (const [name, account] of Object.entries(accounts)) {
      if (name === 'T' || name === 'S') continue // removed together with their business (B)
      const left = JSON.parse(script('delete', String(account.business_id))) as { rows_left: number }
      if (left.rows_left !== 0) throw new Error(`Temporary account ${name} (${account.business_id}) was not fully removed`)
    }
    console.log('Temporary accounts removed; no rows left.')
  }
}

function make(): Account {
  return JSON.parse(script('create')) as Account
}
