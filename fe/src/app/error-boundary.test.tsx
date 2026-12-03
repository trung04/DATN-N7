import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AppErrorBoundary } from './error-boundary'

function CrashOnce({ shouldCrash }: { shouldCrash: boolean }) {
  if (shouldCrash) throw new Error('Render boom')
  return <p>Nội dung bình thường</p>
}

describe('AppErrorBoundary', () => {
  it('renders fallback on render error and recovers when clicking retry', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()

    const { rerender } = render(
      <AppErrorBoundary>
        <CrashOnce shouldCrash />
      </AppErrorBoundary>,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('Đã xảy ra lỗi không mong muốn')

    rerender(
      <AppErrorBoundary>
        <CrashOnce shouldCrash={false} />
      </AppErrorBoundary>,
    )
    await user.click(screen.getByRole('button', { name: 'Thử lại' }))

    expect(screen.getByText('Nội dung bình thường')).toBeInTheDocument()
    consoleSpy.mockRestore()
  })
})
