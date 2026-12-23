import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { zodIsJitless } from './zodConfig'

describe('zod without runtime code generation', () => {
  it('is switched off once the start-up file has been loaded, so a strict policy sees no eval', () => {
    expect(zodIsJitless()).toBe(true)
  })
  it('never builds code at run time while checking a form', () => {
    const makeFunction = vi.spyOn(globalThis, 'Function')
    const schema = z.object({ name: z.string().min(1), phone: z.string().regex(/^\d+$/) })
    expect(schema.safeParse({ name: 'Mehul', phone: '9876543210' }).success).toBe(true)
    expect(schema.safeParse({ name: '', phone: 'x' }).success).toBe(false)
    expect(makeFunction).not.toHaveBeenCalled()
  })
})
