import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/services/api/client'
import { repo } from '@/services'
import type { Destination, Hotel, RoomType } from '@/types/domain'
import { HotelsPage } from './pages/hotels-page'

vi.mock('@/services', () => ({
  isMock: false,
  repo: { publicData: vi.fn() },
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const hotelFixture: Hotel = {
  id: 'hotel-1',
  name: 'Khách sạn Biển Xanh',
  city: 'Đà Nẵng',
  area: 'Sơn Trà',
  address: '10 Võ Nguyên Giáp, Sơn Trà, Đà Nẵng',
  description: 'Gần biển',
  stars: 4,
  rating: 4.5,
  minPrice: 1_500_000,
  lat: 16.06,
  lng: 108.24,
  amenities: ['Wi-Fi miễn phí', 'Hồ bơi'],
  partnerId: '',
  cancellationPolicy: '',
  cancellationTerms: { freeUntilHours: 24, lateFeeRate: 0.5, checkInHour: 14 },
}

const roomFixture: RoomType = {
  id: 'room-1',
  hotelId: 'hotel-1',
  name: 'Phòng Deluxe',
  capacity: 2,
  basePrice: 1_500_000,
  amenities: ['Wi-Fi miễn phí'],
  bed: 'Queen',
  area: 32,
  description: 'View biển',
  operationalStatus: 'AVAILABLE',
}

const placeFixture: Destination = {
  id: 'place-1',
  name: 'Cầu Rồng',
  city: 'Đà Nẵng',
  region: 'Hải Châu',
  category: 'Điểm tham quan',
  tags: [],
  description: '',
  lat: 16.061,
  lng: 108.227,
  rating: 4.8,
  reviewCount: 100,
  price: 0,
  openingHours: '00:00 - 23:59',
}

function renderHotelsPage(initialEntry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/hotels" element={<HotelsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('HotelsPage catalog decoupling', () => {
  it('loads hotels and rooms without calling repo.publicData or fetching all places', async () => {
    const publicDataSpy = vi.spyOn(repo, 'publicData')
    const hotelsSpy = vi.spyOn(api, 'publicHotelsCatalog').mockResolvedValue([hotelFixture])
    const roomsSpy = vi.spyOn(api, 'publicRoomsCatalog').mockResolvedValue([roomFixture])
    const placeSpy = vi.spyOn(api, 'publicPlace')
    vi.spyOn(api, 'searchRoomAvailability').mockResolvedValue({
      hotelId: null,
      checkInDate: '2026-12-26',
      checkOutDate: '2026-12-28',
      availableRoomIds: ['room-1'],
    })
    vi.spyOn(api, 'roomGuestPolicies').mockResolvedValue([])

    renderHotelsPage('/hotels?city=%C4%90%C3%A0+N%E1%BA%B5ng')

    expect(await screen.findByText('Khách sạn Biển Xanh')).toBeInTheDocument()
    expect(hotelsSpy).toHaveBeenCalledTimes(1)
    expect(roomsSpy).toHaveBeenCalledTimes(1)
    expect(placeSpy).not.toHaveBeenCalled()
    expect(publicDataSpy).not.toHaveBeenCalled()
  })

  it('fetches only the selected place when placeId query param is present', async () => {
    const publicDataSpy = vi.spyOn(repo, 'publicData')
    vi.spyOn(api, 'publicHotelsCatalog').mockResolvedValue([hotelFixture])
    vi.spyOn(api, 'publicRoomsCatalog').mockResolvedValue([roomFixture])
    const placeSpy = vi.spyOn(api, 'publicPlace').mockResolvedValue(placeFixture)
    vi.spyOn(api, 'searchRoomAvailability').mockResolvedValue({
      hotelId: null,
      checkInDate: '2026-12-26',
      checkOutDate: '2026-12-28',
      availableRoomIds: ['room-1'],
    })
    vi.spyOn(api, 'roomGuestPolicies').mockResolvedValue([])

    renderHotelsPage('/hotels?placeId=place-1')

    expect(await screen.findByText('Khách sạn Biển Xanh')).toBeInTheDocument()
    expect(placeSpy).toHaveBeenCalledTimes(1)
    expect(placeSpy.mock.calls[0]?.[0]).toBe('place-1')
    expect(publicDataSpy).not.toHaveBeenCalled()
  })
})
