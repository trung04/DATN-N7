import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { AdminSettlementCreatePage } from './settlement-create-page'
import { AdminSettlementsPage } from './settlement-list-page'

const { settlementBatches, adminHotels } = vi.hoisted(() => ({ settlementBatches: vi.fn(), adminHotels: vi.fn() }))
vi.mock('@/services/api/client', () => ({ api: { settlementBatches, adminHotels } }))
afterEach(() => { cleanup(); vi.resetAllMocks() })

const paid = { currency: 'VND', bookingCount: 1, grossAmount: 100, commissionAmount: 15, netAmount: 85, status: 'PAID' }

function renderSettlements() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={['/admin/settlements']}>
      <Routes>
        <Route path="/admin/settlements" element={<AdminSettlementsPage />} />
        <Route path="/admin/settlements/new" element={<AdminSettlementCreatePage />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>)
  return userEvent.setup()
}

it('opens the creation form on a separate page and returns to the list', async () => {
  settlementBatches.mockResolvedValue([{ ...paid, id: 'first', hotelNameSnapshot: 'Biển Xanh', periodStart: '2026-11-01', periodEnd: '2026-11-30' }])
  adminHotels.mockResolvedValue({ data: [], meta: { total: 0 } })
  const user = renderSettlements()

  await screen.findByText('Biển Xanh')
  expect(screen.queryByRole('button', { name: 'Xem trước' })).toBeNull()
  await user.click(screen.getByRole('link', { name: 'Tạo kỳ đối soát' }))
  await screen.findByRole('heading', { name: 'Tạo kỳ đối soát' })
  expect(screen.queryByRole('heading', { name: 'Bảng kê đã tạo' })).toBeNull()
  await user.click(screen.getByRole('link', { name: /Danh sách bảng kê/ }))
  await screen.findByText('Biển Xanh')
})

it('combines name, overlapping dates and visible status, then clears the filters', async () => {
  const november = { periodStart: '2026-11-01', periodEnd: '2026-11-30' }
  settlementBatches.mockResolvedValue([
    { ...paid, ...november, id: 'first', hotelNameSnapshot: 'Biển Xanh' },
    { ...paid, ...november, id: 'simulated', hotelNameSnapshot: 'Biển Mô Phỏng', transferMode: 'LEGACY_SIMULATED' },
    { ...paid, id: 'past', hotelNameSnapshot: 'Biển Mùa Thu', periodStart: '2026-10-01', periodEnd: '2026-10-31' },
    { ...paid, ...november, id: 'other', hotelNameSnapshot: 'Lantern House' },
  ])
  const user = renderSettlements()

  await screen.findByText('Biển Xanh')
  await user.type(screen.getByLabelText('Tên khách sạn'), 'bien')
  fireEvent.change(screen.getByLabelText('Kỳ từ ngày'), { target: { value: '15/11/2026' } })
  fireEvent.change(screen.getByLabelText('Kỳ đến ngày'), { target: { value: '20/11/2026' } })
  await user.selectOptions(screen.getByRole('combobox', { name: 'Trạng thái' }), 'PAID')
  await user.click(screen.getByRole('button', { name: 'Tìm kiếm' }))

  expect(screen.getByText('Biển Xanh')).toBeTruthy()
  expect(screen.queryByText('Biển Mô Phỏng')).toBeNull()
  expect(screen.queryByText('Biển Mùa Thu')).toBeNull()
  expect(screen.queryByText('Lantern House')).toBeNull()
  expect(screen.getByRole('link', { name: 'Chi tiết' }).getAttribute('href')).toContain('q=bien')

  await user.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }))
  await screen.findByText('Lantern House')
  expect(screen.getByText('Biển Mô Phỏng')).toBeTruthy()
})
