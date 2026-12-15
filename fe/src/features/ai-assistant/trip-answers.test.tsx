import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TripAnswers } from './trip-answers'

describe('TripAnswers', () => {
  it('collects single-select and multi-select trip requirements', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<TripAnswers busy={false} onChange={onChange} />)
    expect(screen.queryByRole('button', { name: 'Ô tô' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Đi bộ' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xe đạp' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Đà Nẵng' }))
    await user.click(screen.getByRole('button', { name: '2 ngày' }))
    await user.click(screen.getByRole('button', { name: 'Biển' }))
    await user.click(screen.getByRole('button', { name: 'Ẩm thực, hải sản' }))

    const latest = onChange.mock.calls.at(-1)?.[0]
    expect(latest).toEqual(
      expect.arrayContaining([
        { key: 'city', label: 'Điểm đến', value: 'Đà Nẵng' },
        { key: 'days', label: 'Số ngày đi', value: '2 ngày' },
        { key: 'interests', label: 'Sở thích', value: 'Biển, Ẩm thực, hải sản' },
      ]),
    )
  })
})
