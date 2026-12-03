import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { AutomaticSettlementSettings } from './automatic-settlement-settings'

const { loadSchedule, previewSchedule, saveSchedule, adminHotels } = vi.hoisted(() => ({
  loadSchedule: vi.fn(), previewSchedule: vi.fn(), saveSchedule: vi.fn(), adminHotels: vi.fn(),
}))

vi.mock('@/services/api/client', () => ({ api: {
  automaticSettlementSchedule: loadSchedule,
  previewAutomaticSettlementSchedule: previewSchedule,
  saveAutomaticSettlementSchedule: saveSchedule,
  adminHotels,
} }))

afterEach(cleanup)

it('previews the new period and saves only the hotels selected by the administrator', async () => {
  const initial = {
    enabled: false, frequency: 'WEEKLY', day: 1, runTime: '09:00', hotelIds: null, revision: 0,
    timeZone: 'Asia/Ho_Chi_Minh', nextRunAt: null, nextPeriod: null, lastRunAt: null, lastRunIssues: [],
  }
  const next = {
    nextRunAt: '2027-02-28T02:00:00.000Z', nextPeriod: { periodStart: '2027-01-01', periodEnd: '2027-01-31' },
  }
  const saved = { enabled: true, frequency: 'MONTHLY', day: 31, runTime: '09:00', hotelIds: ['hotel-1'], revision: 0 }
  loadSchedule.mockResolvedValue(initial)
  previewSchedule.mockResolvedValue(next)
  saveSchedule.mockResolvedValue({ ...initial, ...saved, ...next, revision: 1 })
  adminHotels.mockResolvedValue({ data: [{ id: 'hotel-1', name: 'Khách sạn Biển' }], meta: { page: 1, total: 1, limit: 100 } })

  const user = userEvent.setup()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={queryClient}><MemoryRouter><AutomaticSettlementSettings /></MemoryRouter></QueryClientProvider>)

  await user.selectOptions(await screen.findByLabelText('Chu kỳ'), 'MONTHLY')
  await user.selectOptions(screen.getByLabelText('Ngày chạy'), '31')
  await user.selectOptions(screen.getByLabelText('Phạm vi áp dụng'), 'selected')
  await user.click(await screen.findByRole('checkbox', { name: 'Khách sạn Biển' }))
  await user.click(screen.getByRole('checkbox', { name: 'Bật chi trả tự động' }))
  await screen.findByText('Đơn trả phòng từ 01/01/2027 đến 31/01/2027')
  expect(previewSchedule).toHaveBeenCalledWith({ frequency: 'MONTHLY', day: 31, runTime: '09:00' })
  expect(saveSchedule).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Lưu cấu hình' }))
  await screen.findByText('Đã lưu lịch chi trả.')
  expect(saveSchedule).toHaveBeenCalledWith(saved, expect.anything())
})
