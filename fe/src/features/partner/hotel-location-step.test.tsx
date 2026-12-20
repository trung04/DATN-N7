import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/services/api/client'
import type { PartnerHotel } from '@/types/domain'
import { PartnerHotelFormPage } from './hotels'

const mocks = vi.hoisted(() => ({
  mapEvents: {} as Record<string, (event: { lngLat: { wrap: () => { lat: number; lng: number } } }) => void>,
}))

vi.mock('mapbox-gl', () => ({
  default: {
    supported: () => true,
    Map: class {
      addControl() {} resize() {} remove() {} easeTo() {} flyTo() {}
      getZoom() { return 15 }
      getCenter() { return { lng: 105.8446162, lat: 21.0273111 } }
      once(_event: string, callback: () => void) { callback() }
      on(event: string, callback: typeof mocks.mapEvents[string]) { mocks.mapEvents[event] = callback }
    },
    Marker: class { setLngLat() { return this } addTo() { return this } remove() {} on() {} },
    NavigationControl: class {},
  },
}))
vi.mock('@/lib/use-mapbox-token', () => ({ useMapboxToken: () => 'test-token' }))
vi.mock('@/lib/mapbox-geocoding', async () => {
  const actual = await vi.importActual<typeof import('@/lib/mapbox-geocoding')>('@/lib/mapbox-geocoding')
  return {
    ...actual,
    searchMapboxAddresses: vi.fn().mockResolvedValue([]),
    reverseGeocodeMapboxAddress: vi.fn().mockResolvedValue(null),
  }
})

const sampleHotel: PartnerHotel = {
  id: 'bdcee652-3860-4f7e-82d3-918c77088976',
  ownerUserId: 'owner-1',
  placeId: null,
  name: 'Khách sạn Thợ Nhuộm',
  legalName: 'Công ty TNHH Khách sạn Thợ Nhuộm',
  taxCode: '0101234567',
  description: 'Khách sạn trung tâm Hoàn Kiếm',
  address: '78 Tho Nhuom, Hoan Kiem, Quận Hoàn Kiếm, Hà Nội, Việt Nam',
  latitude: 21.0273111,
  longitude: 105.8446162,
  phoneNumber: '+84901234567',
  email: 'contact@thonhuom.vn',
  starRating: 4,
  checkInTime: '14:00:00',
  checkOutTime: '12:00:00',
  status: 'DRAFT',
  submittedAt: null,
  reviewedAt: null,
  reviewedBy: null,
  rejectionReason: null,
  images: [],
  documents: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}

function renderLocationStep(path = `/partner/hotels/${sampleHotel.id}/edit?step=location`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/partner/hotels/:id/edit" element={<PartnerHotelFormPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  mocks.mapEvents = {}
  vi.spyOn(api, 'myHotel').mockResolvedValue(sampleHotel)
  vi.spyOn(api, 'updateHotel').mockImplementation(async (_id, payload) => ({
    ...sampleHotel,
    ...payload,
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('PartnerHotelFormPage location step', () => {
  it('renders inline map and location form directly on step=location without a modal trigger', async () => {
    const user = userEvent.setup()
    renderLocationStep()

    expect(await screen.findByLabelText('Địa chỉ')).toHaveValue(sampleHotel.address)
    expect(screen.getAllByLabelText('Địa chỉ')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /Sửa vị trí|Chọn vị trí/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Bản đồ chọn vị trí khách sạn')).toBeInTheDocument()
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(21.0273111)
    expect(screen.getByLabelText('Kinh độ khách sạn')).toHaveValue(105.8446162)

    act(() => mocks.mapEvents.click!({ lngLat: { wrap: () => ({ lat: 21.0285, lng: 105.8459 }) } }))

    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(21.0285)
    expect(screen.getByLabelText('Kinh độ khách sạn')).toHaveValue(105.8459)

    await user.click(screen.getByRole('button', { name: /Lưu và tiếp tục/ }))

    await waitFor(() => {
      expect(api.updateHotel).toHaveBeenCalledWith(
        sampleHotel.id,
        expect.objectContaining({
          address: sampleHotel.address,
          latitude: 21.0285,
          longitude: 105.8459,
        }),
      )
    })
  })

  it('blocks saving when only one coordinate is filled on step=location', async () => {
    const user = userEvent.setup()
    renderLocationStep()

    const latInput = await screen.findByLabelText('Vĩ độ khách sạn')
    await user.clear(latInput)

    expect(screen.getByRole('alert')).toHaveTextContent('Nhập đủ vĩ độ')
    expect(screen.getByRole('button', { name: /Lưu và tiếp tục/ })).toBeDisabled()
    expect(api.updateHotel).not.toHaveBeenCalled()
  })
})
