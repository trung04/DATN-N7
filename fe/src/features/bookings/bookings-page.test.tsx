import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '@/services/api/client'
import { useSession } from '@/stores/session'
import type { Booking, Hotel, RoomType } from '@/types/domain'
import { BookingCheckoutPage } from './BookingCheckoutPage'
import { BookingsPage } from './pages'

vi.mock('@/services', () => ({ isMock: false, repo: { publicData: vi.fn() } }))

function show(element: React.ReactNode, initialEntry = '/bookings') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/bookings" element={element} />
          <Route path="/bookings/new" element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  useSession.setState({
    user: { id: 'tourist-1', name: 'Lan Anh', email: 'lan@example.com', role: 'tourist', verified: true },
    authReady: true,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useSession.setState({ user: null, authReady: false })
})

it('requests one scoped page on BookingsPage, renders hotelName and roomTypes, and never calls publicData', async () => {
  const user = userEvent.setup()
  const publicDataSpy = vi.spyOn(api, 'publicData')
  const bookingsSpy = vi.spyOn(api, 'touristBookingsPage').mockImplementation(async query => ({
    data: [{
      id: `booking-${query.page}`,
      bookingCode: `BK-PAGE-${query.page}`,
      userId: 'tourist-1',
      hotelId: 'hotel-1',
      hotelName: 'Khách sạn Biển Xanh',
      roomId: 'room-1',
      roomTypes: ['Deluxe Sea View'],
      checkIn: '2026-12-20',
      checkOut: '2026-12-22',
      rooms: 1,
      adults: 2,
      children: 0,
      guestName: 'Lan Anh',
      guestEmail: 'lan@example.com',
      guestPhone: '0912345678',
      specialRequest: '',
      total: 2_400_000,
      nightlyPrices: [1_200_000, 1_200_000],
      status: 'CONFIRMED',
      holdExpiresAt: '2026-12-20T00:00:00.000Z',
      createdAt: '2026-12-10T00:00:00.000Z',
      policySnapshot: '',
      policyTermsSnapshot: { freeUntilHours: 0, lateFeeRate: 0, checkInHour: 14 },
    } as Booking],
    meta: { page: query.page, limit: query.limit, total: 25 },
  }))

  show(<BookingsPage />)

  await screen.findByText('Khách sạn Biển Xanh')
  expect(screen.getByText(/BK-PAGE-1/)).toBeVisible()
  expect(screen.getByText(/1 phòng · Deluxe Sea View/)).toBeVisible()
  expect(publicDataSpy).not.toHaveBeenCalled()
  expect(bookingsSpy).toHaveBeenCalledWith(
    expect.objectContaining({ page: 1, limit: 12, sortBy: 'createdAt', sortOrder: 'DESC' }),
    expect.any(AbortSignal),
  )

  await user.click(screen.getByRole('button', { name: 'Sau' }))
  await screen.findByText(/BK-PAGE-2/)
  expect(bookingsSpy).toHaveBeenLastCalledWith(
    expect.objectContaining({ page: 2, limit: 12 }),
    expect.any(AbortSignal),
  )

  await user.type(screen.getByRole('searchbox', { name: 'Tìm mã hoặc khách sạn' }), 'Biển Xanh')
  await user.selectOptions(screen.getByLabelText('Trạng thái'), 'PENDING_PAYMENT')
  await user.click(screen.getByRole('button', { name: 'Tìm kiếm' }))

  await waitFor(() => expect(bookingsSpy).toHaveBeenLastCalledWith(
    expect.objectContaining({ page: 1, limit: 12, search: 'Biển Xanh', status: 'PENDING_PAYMENT' }),
    expect.any(AbortSignal),
  ))
  expect(publicDataSpy).not.toHaveBeenCalled()
})

it('loads only target hotel and hotel rooms on BookingCheckoutPage without calling publicData', async () => {
  const publicDataSpy = vi.spyOn(api, 'publicData')
  const hotelSpy = vi.spyOn(api, 'publicHotel').mockResolvedValue({
    id: 'hotel-1',
    name: 'Khách sạn Sông Hàn',
    city: 'Đà Nẵng',
    area: 'Hải Châu',
    address: '10 Bạch Đằng, Hải Châu, Đà Nẵng',
    description: '',
    stars: 4,
    amenities: [],
    partnerId: '',
    cancellationPolicy: '',
    cancellationTerms: { freeUntilHours: 0, lateFeeRate: 0, checkInHour: 14 },
  } as Hotel)
  const roomsSpy = vi.spyOn(api, 'publicHotelRooms').mockResolvedValue([{
    id: 'room-1',
    hotelId: 'hotel-1',
    name: 'Superior River',
    description: '',
    capacity: 2,
    area: 28,
    bed: '',
    basePrice: 900_000,
    amenities: [],
    operationalStatus: 'AVAILABLE',
  } as RoomType])
  vi.spyOn(api, 'searchRoomAvailability').mockResolvedValue({
    hotelId: 'hotel-1',
    checkInDate: '2099-01-10',
    checkOutDate: '2099-01-12',
    availableRoomIds: ['room-1'],
  })
  vi.spyOn(api, 'cancellationPolicySchedule').mockResolvedValue({
    hotelId: 'hotel-1',
    version: 'v1',
    complete: true,
    issue: null,
    rules: [],
  })
  vi.spyOn(api, 'roomGuestPolicies').mockResolvedValue([])

  show(
    <BookingCheckoutPage />,
    '/bookings/new?hotelId=hotel-1&roomIds=%5B%22room-1%22%5D&checkIn=2099-01-10&checkOut=2099-01-12&adults=2&rooms=1',
  )

  await screen.findByText('Khách sạn Sông Hàn')
  expect(screen.getAllByText('Superior River').length).toBeGreaterThan(0)
  expect(hotelSpy).toHaveBeenCalledWith('hotel-1', expect.any(AbortSignal))
  expect(roomsSpy).toHaveBeenCalledWith('hotel-1', expect.any(AbortSignal))
  expect(publicDataSpy).not.toHaveBeenCalled()
})
