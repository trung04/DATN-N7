import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PartnerHotel } from '@/types/domain'
import { AdminHotelDetailPage, AdminHotelsPage } from './hotels'

const { adminHotels, adminHotel, adminHotelReviewHistory } = vi.hoisted(() => ({
  adminHotels: vi.fn(),
  adminHotel: vi.fn(),
  adminHotelReviewHistory: vi.fn(),
}))

vi.mock('@/services/api/client', () => ({
  api: {
    adminHotels,
    adminHotel,
    adminHotelReviewHistory,
  },
}))
vi.mock('@/components/hotel-images', () => ({ HotelImages: () => null }))
vi.mock('@/components/hotel-document-images', () => ({ HotelDocumentImages: () => null }))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const makeHotel = (overrides: Partial<PartnerHotel> = {}): PartnerHotel => ({
  id: 'hotel-1',
  ownerUserId: 'owner-uuid-1',
  owner: {
    id: 'owner-uuid-1',
    name: 'Nguyễn Văn An',
    username: 'owner_one',
    email: 'owner1@example.com',
  },
  placeId: null,
  name: 'Khách sạn Biển Xanh',
  legalName: 'Công ty Biển Xanh',
  taxCode: '0123456789',
  description: null,
  address: '123 Trần Phú, Nha Trang',
  phoneNumber: '0901234567',
  email: 'hotel@example.com',
  starRating: 4,
  checkInTime: '14:00:00',
  checkOutTime: '12:00:00',
  status: 'PENDING_APPROVAL',
  submittedAt: '2026-12-01T00:00:00.000Z',
  reviewedAt: null,
  reviewedBy: null,
  rejectionReason: null,
  documents: [],
  images: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
})

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/hotels" element={<AdminHotelsPage />} />
          <Route path="/admin/hotels/:id" element={<AdminHotelDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AdminHotelsPage owner column', () => {
  it('displays owner name and email from the paginated admin hotels API', async () => {
    adminHotels.mockResolvedValue({ data: [makeHotel()], meta: { page: 1, limit: 12, total: 1 } })

    renderAt('/admin/hotels')

    expect(await screen.findByText('Nguyễn Văn An')).toBeTruthy()
    expect(screen.getByText('owner1@example.com')).toBeTruthy()
    expect(screen.queryByText('owner-uuid-1')).toBeNull()
  })

  it('falls back to ownerUserId when owner summary is absent', async () => {
    adminHotels.mockResolvedValue({
      data: [makeHotel({ owner: null })],
      meta: { page: 1, limit: 12, total: 1 },
    })

    renderAt('/admin/hotels')

    expect(await screen.findByText('owner-uuid-1')).toBeTruthy()
  })
})

describe('AdminHotelDetailPage owner field', () => {
  it('displays owner name and email from the admin hotel detail API', async () => {
    adminHotel.mockResolvedValue(makeHotel())
    adminHotelReviewHistory.mockResolvedValue([])

    renderAt('/admin/hotels/hotel-1')

    expect(await screen.findByText('Nguyễn Văn An (owner1@example.com)')).toBeTruthy()
    expect(screen.queryByText('owner-uuid-1')).toBeNull()
  })
})
