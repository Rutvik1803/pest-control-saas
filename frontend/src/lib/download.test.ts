import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { downloadJson } from './download'

describe('downloadJson', () => {
  const created: Blob[] = []
  beforeEach(() => {
    created.length = 0
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      created.push(blob as Blob)
      return 'blob:test-1'
    })
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('offers the data as a named file, written readably, and nothing else', async () => {
    const clicked: { name: string; href: string }[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ name: this.download, href: this.href })
    })
    downloadJson('customer-7-data.json', { customer: { name: 'Mehul Shah' }, jobs: [] })
    expect(clicked).toEqual([{ name: 'customer-7-data.json', href: 'blob:test-1' }])
    expect(created[0]!.type).toBe('application/json')
    expect(await created[0]!.text()).toBe('{\n  "customer": {\n    "name": "Mehul Shah"\n  },\n  "jobs": []\n}')
  })

  it('removes the link and releases the in-memory copy straight away', () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    downloadJson('x.json', {})
    expect(document.querySelector('a[download]')).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1')
  })

  it('keeps text from the data as text in the file (nothing is run or interpreted)', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    downloadJson('x.json', { name: '<script>alert(1)</script>' })
    expect(await created[0]!.text()).toContain('"<script>alert(1)</script>"')
  })
})
