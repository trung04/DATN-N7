import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ActionSuggestions } from './action-suggestions'
import type { SuggestedChatAction } from '@/types/domain'

const action = (override: Partial<SuggestedChatAction> = {}): SuggestedChatAction => ({
  id: 'issued-action', label: 'Chi tiết địa điểm', kind: 'select', minSelections: 1, maxSelections: 1,
  options: [{ id: 'choice-a', label: 'Ngày 1 · Mỹ Khê' }, { id: 'choice-b', label: 'Ngày 2 · Sơn Trà' }], ...override,
})
afterEach(cleanup)

describe('Contextual AI actions', () => {
  it('executes a selected read with only server-issued identifiers', async () => {
    const user = userEvent.setup(), run = vi.fn()
    render(<ActionSuggestions actions={[action()]} busy={false} onAction={run} />)
    await user.click(screen.getByRole('button', { name: 'Chi tiết địa điểm' }))
    expect(run).not.toHaveBeenCalled()
    await user.selectOptions(screen.getByRole('combobox'), 'choice-a')
    await user.click(screen.getByRole('button', { name: 'Thực hiện' }))
    expect(run).toHaveBeenCalledWith(action(), { selectedIds: ['choice-a'] })
  })
  it('requires two distinct comparison choices', async () => {
    const user = userEvent.setup(), run = vi.fn()
    const compare = action({ kind: 'compare', label: 'So sánh địa điểm', minSelections: 2, maxSelections: 5 })
    render(<ActionSuggestions actions={[compare]} busy={false} onAction={run} />)
    await user.click(screen.getByRole('button', { name: 'So sánh địa điểm' }))
    expect(screen.getByRole('button', { name: 'So sánh', exact: true })).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Địa điểm 1'), 'choice-a')
    await user.selectOptions(screen.getByLabelText('Địa điểm 2'), 'choice-b')
    await user.click(screen.getByRole('button', { name: 'So sánh', exact: true }))
    expect(run).toHaveBeenCalledWith(compare, { selectedIds: ['choice-a', 'choice-b'] })
  })
  it('submits scoped window values and blocks overnight input', async () => {
    const user = userEvent.setup(), run = vi.fn()
    const windowAction = action({ kind: 'window', label: 'Đổi giờ một ngày', start: '09:00', end: '18:00' })
    render(<ActionSuggestions actions={[windowAction]} busy={false} onAction={run} />)
    await user.click(screen.getByRole('button', { name: 'Đổi giờ một ngày' }))
    await user.selectOptions(screen.getByRole('combobox'), 'choice-b')
    await user.click(screen.getByRole('button', { name: 'Áp dụng giờ mới' }))
    expect(run).toHaveBeenCalledWith(windowAction, { selectedIds: ['choice-b'], start: '09:00', end: '18:00' })
  })
  it('runs an explicit confirmation immediately and disables all buttons while busy', async () => {
    const user = userEvent.setup(), run = vi.fn(), confirm = action({ kind: 'button', label: 'Áp dụng phương án', options: [] })
    const { rerender } = render(<ActionSuggestions actions={[confirm]} busy={false} onAction={run} />)
    await user.click(screen.getByRole('button', { name: 'Áp dụng phương án' }))
    expect(run).toHaveBeenCalledWith(confirm, {})
    rerender(<ActionSuggestions actions={[confirm]} busy onAction={run} />)
    expect(screen.getByRole('button', { name: 'Áp dụng phương án' })).toBeDisabled()
  })
})
