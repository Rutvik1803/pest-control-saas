import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PageHeader } from './PageHeader'

describe('PageHeader', () => {
  it('shows the title as the one main heading', () => {
    render(<PageHeader title="Customers" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Customers' })).toBeInTheDocument()
  })

  it('shows the description and action only when given', () => {
    const { rerender } = render(<PageHeader title="Jobs" />)
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<PageHeader title="Jobs" description="Today and tomorrow" action={<button>Add job</button>} />)
    expect(screen.getByText('Today and tomorrow')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add job' })).toBeInTheDocument()
  })

  it('lets the action\'s words wrap, so very large text cannot push the page sideways', () => {
    render(<PageHeader title="Customers" action={<a href="/new">Add customer</a>} />)
    const wrapper = screen.getByRole('link', { name: 'Add customer' }).parentElement!
    expect(wrapper.className).toContain('max-w-full')
    expect(wrapper.className).toContain('[&>*]:whitespace-normal')
  })

  it('treats a title that looks like markup as plain text', () => {
    render(<PageHeader title={'<img src=x onerror=alert(1)>'} />)
    expect(screen.getByRole('heading')).toHaveTextContent('<img src=x onerror=alert(1)>')
    expect(document.querySelector('img')).toBeNull()
  })
})
