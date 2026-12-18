import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '@/services/api/client'
import { useSession } from '@/stores/session'
import type { Destination, Hotel, RoomType } from '@/types/domain'
import { FavoritesPage } from './account/favorites-page'
import { HomePage } from './home'
import { HotelDetailPage } from './pages/hotel-detail-page'

vi.mock('@/services', () => ({ isMock: false, repo: { publicData: vi.fn() } }))
vi.mock('./destination-map', () => ({
  DestinationMap: ({ place }: { place: { name: string } }) => <div data-testid="destination-map">{place.name}</div>,
}))

function show(element: React.ReactNode, initialEntry = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/" element={element} />
          <Route path="/hotels/:id" element={element} />
          <Route path="/favorites" element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const sampleHotel: Hotel = {
  id: 'hotel-1',
  name: 'Khách sạn Biển Xanh',
  city: 'Đà Nẵng',
  area: 'Sơn Trà',
  address: '68 Võ Nguyên Giáp, Sơn Trà, Đà Nẵng',
  description: 'Khách sạn sát biển.',
  stars: 4,
  rating: 4.7,
  minPrice: 1_200_000,
  amenities: ['Hồ bơi', 'Wi-Fi'],
  partnerId: '',
  cancellationPolicy: '',
  cancellationTerms: { lateFeeRate: 0, freeUntilHours: 0, checkInHour: 14 },
}

const samplePlace: Destination = {
  id: 'place-1',
  name: 'Bán đảo Sơn Trà',
  city: 'Đà Nẵng',
  region: 'Sơn Trà, Đà Nẵng',
  category: 'Điểm tham quan',
  description: 'Thắng cảnh tự nhiên.',
  tags: ['Biển'],
  price: 0,
  rating: 4.8,
}

beforeEach(() => {
  useSession.setState({ user: null, authReady: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useSession.setState({ user: null, authReady: false })
})

it('renders HomePage using cityCounts and featured limit=4 without calling publicData, and loads hotel options lazily on focus', async () => {
  const user = userEvent.setup()
  const publicDataSpy = vi.spyOn(api, 'publicData')
  vi.spyOn(api, 'publicPlaceOptions').mockResolvedValue({
    cities: ['Đà Nẵng', 'Huế'],
    cityCounts: { 'Đà Nẵng': 42, 'Đà Lạt': 18, 'Huế': 11, 'Quảng Nam': 9 },
    categories: [],
    topics: [],
  })
  const hotelsPageSpy = vi.spyOn(api, 'publicHotelsPage').mockImplementation(async query => ({
    data: query.view === 'options'
      ? [{ ...sampleHotel, minPrice: undefined, amenities: [] }]
      : [sampleHotel],
    meta: { page: 1, limit: query.limit, total: 1 },
  }))
  const placesSpy = vi.spyOn(api, 'publicPlaces').mockResolvedValue({
    data: [samplePlace],
    meta: { page: 1, limit: 4, total: 1 },
  })
  vi.spyOn(api, 'amenities').mockResolvedValue({
    data: [{ id: 'a1', code: 'WIFI', name: 'Wi-Fi' }],
    meta: { page: 1, limit: 100, total: 1 },
  })

  show(<HomePage />)

  await screen.findByText('42 địa điểm trong danh mục')
  expect(screen.getByText('Khách sạn Biển Xanh')).toBeVisible()
  expect(screen.getByText('Bán đảo Sơn Trà')).toBeVisible()
  expect(publicDataSpy).not.toHaveBeenCalled()
  expect(placesSpy).toHaveBeenCalledWith(
    expect.objectContaining({ page: 1, limit: 4, sortBy: 'averageRating', sortOrder: 'DESC' }),
    expect.any(AbortSignal),
  )
  expect(hotelsPageSpy).toHaveBeenCalledTimes(1)

  const combobox = screen.getByRole('combobox', { name: /Thành phố, địa điểm hoặc tên khách sạn/i })
  await user.click(combobox)
  await screen.findByRole('listbox', { name: 'Gợi ý điểm đến và khách sạn' })
  expect(hotelsPageSpy).toHaveBeenCalledWith(
    expect.objectContaining({ page: 1, limit: 100, view: 'options' }),
    expect.any(AbortSignal),
  )
  expect(publicDataSpy).not.toHaveBeenCalled()
})

it('loads HotelDetailPage with targeted hotel and rooms endpoints without calling publicData', async () => {
  const publicDataSpy = vi.spyOn(api, 'publicData')
  const hotelSpy = vi.spyOn(api, 'publicHotel').mockResolvedValue({ ...sampleHotel, amenities: [] })
  const roomsSpy = vi.spyOn(api, 'publicHotelRooms').mockResolvedValue([{
    id: 'room-1',
    hotelId: 'hotel-1',
    name: 'Deluxe Ocean',
    description: '',
    capacity: 2,
    area: 30,
    bed: '',
    basePrice: 1_200_000,
    amenities: ['Ban công hướng biển'],
    operationalStatus: 'AVAILABLE',
  } as RoomType])
  vi.spyOn(api, 'publicReviewSummary').mockResolvedValue({ hotelId: 'hotel-1', averageRating: 4.8, visibleCount: 12 })
  vi.spyOn(api, 'publicReviewPage').mockResolvedValue({ data: [], meta: { page: 1, limit: 10, total: 0 } })
  vi.spyOn(api, 'searchRoomAvailability').mockResolvedValue({
    hotelId: 'hotel-1',
    checkInDate: '2099-01-10',
    checkOutDate: '2099-01-12',
    availableRoomIds: ['room-1'],
  })
  vi.spyOn(api, 'roomGuestPolicies').mockResolvedValue([])
  vi.spyOn(api, 'cancellationPolicySchedule').mockResolvedValue({
    hotelId: 'hotel-1',
    version: 'v1',
    complete: true,
    issue: null,
    rules: [],
  })

  show(
    <HotelDetailPage />,
    '/hotels/hotel-1?checkIn=2099-01-10&checkOut=2099-01-12&adults=2&rooms=1',
  )

  await screen.findByRole('heading', { name: 'Khách sạn Biển Xanh' })
  expect(screen.getAllByText('Ban công hướng biển').length).toBeGreaterThan(0)
  expect(hotelSpy).toHaveBeenCalledWith('hotel-1', expect.any(AbortSignal))
  expect(roomsSpy).toHaveBeenCalledWith('hotel-1', expect.any(AbortSignal))
  expect(publicDataSpy).not.toHaveBeenCalled()
})

it('hydrates FavoritesPage by batch IDs without calling publicData', async () => {
  useSession.setState({
    user: { id: 'tourist-1', name: 'Lan Anh', email: 'lan@example.com', role: 'tourist', verified: true },
    authReady: true,
  })
  const publicDataSpy = vi.spyOn(api, 'publicData')
  vi.spyOn(api, 'myFavorites').mockResolvedValue([
    { targetType: 'PLACE', targetId: 'place-1', createdAt: '2026-12-01T00:00:00.000Z' },
    { targetType: 'HOTEL', targetId: 'hotel-1', createdAt: '2026-12-01T00:00:00.000Z' },
  ])
  const placesByIdsSpy = vi.spyOn(api, 'publicPlacesByIds').mockResolvedValue([samplePlace])
  const hotelsByIdsSpy = vi.spyOn(api, 'publicHotelsByIds').mockResolvedValue([sampleHotel])

  show(<FavoritesPage />, '/favorites')

  await screen.findByText('Bán đảo Sơn Trà')
  expect(screen.getByText('Khách sạn Biển Xanh')).toBeVisible()
  expect(placesByIdsSpy).toHaveBeenCalledWith(['place-1'], expect.any(AbortSignal))
  expect(hotelsByIdsSpy).toHaveBeenCalledWith(['hotel-1'], expect.any(AbortSignal))
  expect(publicDataSpy).not.toHaveBeenCalled()
})
