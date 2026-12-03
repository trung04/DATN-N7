import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './confirm-dialog'

describe('ConfirmDialog', () => {
  it('invokes onConfirm and shows error feedback when open', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()

    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Xóa bản ghi?"
        description="Hành động này không thể hoàn tác."
        confirmLabel="Xóa ngay"
        error="Không thể xóa."
        onConfirm={onConfirm}
      />,
    )

    expect(screen.getByText('Xóa bản ghi?')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Không thể xóa.')
    await user.click(screen.getByRole('button', { name: 'Xóa ngay' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
