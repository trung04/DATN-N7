import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ChatResponse } from './chat-response'

describe('Itinerary response presentation', () => {
  afterEach(cleanup)
  it('renders each day as a heading and a separate paragraph without raw stars', () => {
    const { container } = render(<ChatResponse text={'**Ngày 1**\nBắt đầu tại Mỹ Khê.\n\n**Ngày 2**\nTiếp tục ghé Mân Thái.'} />)
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Ngày 1', 'Ngày 2'])
    expect(container.querySelectorAll('section')).toHaveLength(2)
    expect(container.textContent).not.toContain('**')
  })
  it('supports Markdown day headings and inline emphasis', () => {
    const { container } = render(<ChatResponse text={'### Day 1\nKhởi đầu tại **Mỹ Khê**.'} />)
    expect(screen.getByRole('heading', { name: 'Day 1' })).toBeInTheDocument()
    expect(container.querySelector('strong')).toHaveTextContent('Mỹ Khê')
  })
  it('keeps plain clarification text and escapes untrusted HTML', () => {
    const { container } = render(<ChatResponse text={'Bạn muốn đi mấy ngày?\n<img src=x onerror=alert(1)>'} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('Bạn muốn đi mấy ngày?')
    expect(container.textContent).toContain('<img')
  })
})
