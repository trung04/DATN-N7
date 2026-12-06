import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { SettlementBatchForm } from './settlement-batch-form'

const { adminHotels, previewSettlementBatches, createSettlementBatches, settlementPreviewDetails } = vi.hoisted(() => ({
  adminHotels: vi.fn(), previewSettlementBatches: vi.fn(), createSettlementBatches: vi.fn(), settlementPreviewDetails: vi.fn(),
}))

vi.mock('@/services/api/client', () => ({ api: { adminHotels, previewSettlementBatches, createSettlementBatches, settlementPreviewDetails } }))

afterEach(() => { cleanup(); vi.resetAllMocks() })

const period = { periodStart: '2026-11-01', periodEnd: '2026-11-30' }

function renderForm() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><SettlementBatchForm /></MemoryRouter></QueryClientProvider>)
  fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '01/11/2026' } })
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '30/11/2026' } })
  return userEvent.setup()
}

it('previews the selected hotels and creates only the ready drafts', async () => {
  adminHotels.mockResolvedValue({ data: [{ id: 'first', name: 'Biển Xanh' }, { id: 'second', name: 'Lantern House' }], meta: { total: 2 } })
  previewSettlementBatches.mockResolvedValue([
    { hotelId: 'first', hotelName: 'Biển Xanh', status: 'READY', version: 'version', bookingCount: 2, currency: 'VND', grossAmount: 200_000, commissionAmount: 20_000, netAmount: 180_000 },
    { hotelId: 'second', hotelName: 'Lantern House', status: 'EXISTS', batchId: 'old' },
  ])
  createSettlementBatches.mockResolvedValue([{ hotelId: 'first', status: 'CREATED', batchId: 'created-draft' }])

  const user = renderForm()
  await user.click(await screen.findByRole('checkbox', { name: 'Biển Xanh' }))
  await user.click(screen.getByRole('checkbox', { name: 'Lantern House' }))
  await user.click(screen.getByRole('button', { name: 'Xem trước' }))

  expect(previewSettlementBatches).toHaveBeenCalledWith({ ...period, scope: 'SELECTED', hotelIds: ['first', 'second'] })
  expect((await screen.findByRole('link', { name: 'Đã có bảng kê' })).getAttribute('href')).toBe('/admin/settlements/old')
  expect(createSettlementBatches).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Tạo 1 bảng kê' }))
  expect(createSettlementBatches).toHaveBeenCalledWith({ ...period, hotels: [{ hotelId: 'first', version: 'version' }] })
  expect((await screen.findByRole('link', { name: 'Đã tạo bản nháp' })).getAttribute('href')).toBe('/admin/settlements/created-draft')
})

it('submits all without hotel IDs and clears the preview when the period changes', async () => {
  adminHotels.mockResolvedValue({ data: [], meta: { total: 0 } })
  previewSettlementBatches.mockResolvedValue([
    { hotelId: 'outside-list', hotelName: 'Khách sạn khác', status: 'READY', version: 'version', bookingCount: 1, currency: 'VND', grossAmount: 100_000, commissionAmount: 10_000, netAmount: 90_000 },
  ])
  const user = renderForm()
  await user.click(screen.getByRole('radio', { name: 'Tất cả có đơn đủ điều kiện' }))
  await user.click(screen.getByRole('button', { name: 'Xem trước' }))
  expect(previewSettlementBatches).toHaveBeenCalledWith({ ...period, scope: 'ALL' })
  await screen.findByRole('button', { name: 'Tạo 1 bảng kê' })
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '29/11/2026' } })
  expect(screen.queryByRole('button', { name: 'Tạo 1 bảng kê' })).toBeNull()
})

it('loads and paginates a hotel booking breakdown on demand before creating drafts', async () => {
  adminHotels.mockResolvedValue({ data: [], meta: { total: 0 } })
  previewSettlementBatches.mockResolvedValue([
    { hotelId: 'first', hotelName: 'Biển Xanh', status: 'READY', version: 'test-version', bookingCount: 13, currency: 'VND', grossAmount: 1_300_000, commissionAmount: 195_000, netAmount: 1_105_000 },
  ])
  settlementPreviewDetails.mockResolvedValue(Array.from({ length: 13 }, (_, index) => ({
    bookingCode: `DEMO-${index + 1}`, checkOutDate: '2026-11-03', grossAmount: 100_000, commissionRate: 15, commissionAmount: 15_000, netAmount: 85_000,
  })))

  const user = renderForm()
  await user.click(screen.getByRole('radio', { name: 'Tất cả có đơn đủ điều kiện' }))
  await user.click(screen.getByRole('button', { name: 'Xem trước' }))
  const details = await screen.findByRole('button', { name: 'Xem chi tiết Biển Xanh' })
  expect(settlementPreviewDetails).not.toHaveBeenCalled()

  await user.click(details)
  const dialog = within(await screen.findByRole('dialog', { name: 'Chi tiết bảng kê xem trước' }))
  expect(settlementPreviewDetails).toHaveBeenCalledWith('first', { ...period, version: 'test-version' })
  expect(await dialog.findByText('DEMO-1')).toBeTruthy()
  expect(dialog.queryByText('DEMO-13')).toBeNull()
  await user.click(dialog.getByRole('button', { name: 'Sau' }))
  expect(await dialog.findByText('DEMO-13')).toBeTruthy()

  await user.click(dialog.getByRole('button', { name: 'Quay lại bảng xem trước' }))
  expect(screen.getByRole('button', { name: 'Tạo 1 bảng kê' })).toBeTruthy()
  expect(createSettlementBatches).not.toHaveBeenCalled()
})
