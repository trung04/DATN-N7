import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ActionSuggestions } from './action-suggestions'
import type { SuggestedChatAction } from '@/types/domain'

const actions: SuggestedChatAction[] = [
  {
    id: 'act-1',
    label: '2 ngày',
    kind: 'button',
    options: [],
    minSelections: 1,
    maxSelections: 1,
  },
  {
    id: 'act-2',
    label: 'Chi tiết địa điểm',
    kind: 'select',
    options: [
      { id: 'p-1', label: 'Ngày 1 · Bãi biển Mỹ Khê' },
      { id: 'p-2', label: 'Ngày 1 · Cầu Rồng' },
    ],
    minSelections: 1,
    maxSelections: 1,
  },
]

describe('ActionSuggestions', () => {
  it('triggers button action immediately and submits selected option for select action', async () => {
    const user = userEvent.setup()
    const onAction = vi.fn().mockResolvedValue(undefined)

    render(<ActionSuggestions actions={actions} busy={false} onAction={onAction} />)

    await user.click(screen.getByRole('button', { name: '2 ngày' }))
    expect(onAction).toHaveBeenCalledWith(actions[0], {})

    await user.click(screen.getByRole('button', { name: 'Chi tiết địa điểm' }))
    await user.selectOptions(screen.getByLabelText('Chọn trong lịch hiện tại'), 'p-2')
    await user.click(screen.getByRole('button', { name: 'Thực hiện' }))
    expect(onAction).toHaveBeenLastCalledWith(actions[1], { selectedIds: ['p-2'] })
  })
})
