import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { DomainError } from '@/lib/errors'
import { api } from '@/services/api/client'
import type { CancellationPreview } from '@/types/domain'
import { BookingCancellationDialog } from './booking-cancellation-dialog'

vi.mock('@/services/api/client', () => ({
  api: { previewBookingCancellation: vi.fn(), cancelBooking: vi.fn() },
}))

it('shows the applicable policy and requires a second click after the refund changes', async () => {
  const first: CancellationPreview = {
    version: 'before', currency: 'VND', policyName: 'Chính sách linh hoạt', policyDescription: 'Hủy theo mốc giờ đã xác nhận.',
    feeRate: 25, paidAmount: 2_000_000, feeAmount: 500_000, refundAmount: 1_500_000, refundMethod: 'ORIGINAL_BANK_ACCOUNT',
  }
  vi.mocked(api.previewBookingCancellation).mockResolvedValueOnce(first).mockResolvedValueOnce({
    ...first, version: 'after', feeRate: 50, feeAmount: 1_000_000, refundAmount: 1_000_000,
  })
  vi.mocked(api.cancelBooking)
    .mockRejectedValueOnce(new DomainError('BOOKING_CANCELLATION_PREVIEW_CHANGED', 'Changed', 409))
    .mockResolvedValueOnce({ status: 'CANCELLED' } as Awaited<ReturnType<typeof api.cancelBooking>>)
  const onCancelled = vi.fn().mockResolvedValue(undefined)

  render(<QueryClientProvider client={new QueryClient()}>
    <BookingCancellationDialog bookingId="booking-1" bookingCode="BK001" hotelName="Sea Garden Hotel" userId="guest-1" onClose={vi.fn()} onCancelled={onCancelled} />
  </QueryClientProvider>)

  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByRole('button', { name: 'Xác nhận hủy' })).toBeDisabled()
  expect(await dialog.findByText('Chính sách linh hoạt')).toBeInTheDocument()
  expect(dialog.getByText(/1\.500\.000/)).toBeInTheDocument()
  expect(dialog.getByText('Chuyển khoản về tài khoản đã thanh toán.')).toBeInTheDocument()

  fireEvent.click(dialog.getByRole('button', { name: 'Xác nhận hủy' }))
  expect(await dialog.findByText(/Vui lòng kiểm tra số tiền mới/)).toBeInTheDocument()
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Xác nhận hủy' })).toBeEnabled())
  expect(dialog.getByText('Phí hủy tại thời điểm này là 50%.')).toBeInTheDocument()
  expect(api.cancelBooking).toHaveBeenCalledExactlyOnceWith('guest-1', 'booking-1', 'before')
  expect(onCancelled).not.toHaveBeenCalled()

  fireEvent.click(dialog.getByRole('button', { name: 'Xác nhận hủy' }))
  await waitFor(() => expect(onCancelled).toHaveBeenCalledTimes(1))
  expect(api.cancelBooking).toHaveBeenLastCalledWith('guest-1', 'booking-1', 'after')
})
