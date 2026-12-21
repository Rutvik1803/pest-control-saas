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
  // A (one per browser size) is used to test lockout, B for normal sign-in.
  const accounts = { aPhone: make(), aDesktop: make(), b: make() }
  Object.assign(process.env, {
    REAL_A_PHONE_PHONE: accounts.aPhone.phone, REAL_A_PHONE_PASSWORD: accounts.aPhone.password,
    REAL_A_DESKTOP_PHONE: accounts.aDesktop.phone, REAL_A_DESKTOP_PASSWORD: accounts.aDesktop.password,
    REAL_B_PHONE: accounts.b.phone, REAL_B_PASSWORD: accounts.b.password,
  })
  return () => {
    for (const account of Object.values(accounts)) {
      const left = JSON.parse(script('delete', String(account.business_id))) as { rows_left: number }
      if (left.rows_left !== 0) throw new Error(`Temporary account ${account.business_id} was not fully removed`)
    }
    console.log('Temporary accounts removed; no rows left.')
  }
}

function make(): Account {
  return JSON.parse(script('create')) as Account
}
