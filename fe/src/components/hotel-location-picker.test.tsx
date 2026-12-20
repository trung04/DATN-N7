import { useState } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HotelLocationPicker } from './hotel-location-picker'
import { searchHotelLocations } from '@/lib/hotel-location-search'
import { reverseGeocodeMapboxAddress, searchMapboxAddresses } from '@/lib/mapbox-geocoding'
import type { HotelCoordinates } from '@/lib/coordinates'

const mocks = vi.hoisted(() => ({
  mapEvents: {} as Record<string, (event: { lngLat: { wrap: () => { lat: number; lng: number } } }) => void>,
}))

vi.mock('mapbox-gl', () => ({
  default: {
    supported: () => true,
    Map: class {
      addControl() {} resize() {} remove() {} easeTo() {} flyTo() {}
      getZoom() { return 4 }
      getCenter() { return { lng: 108, lat: 16 } }
      once(_event: string, callback: () => void) { callback() }
      on(event: string, callback: typeof mocks.mapEvents[string]) { mocks.mapEvents[event] = callback }
    },
    Marker: class { setLngLat() { return this } addTo() { return this } remove() {} on() {} },
    NavigationControl: class {},
  },
}))
vi.mock('@/lib/hotel-location-search', () => ({ searchHotelLocations: vi.fn() }))
vi.mock('@/lib/mapbox-geocoding', async () => {
  const actual = await vi.importActual<typeof import('@/lib/mapbox-geocoding')>('@/lib/mapbox-geocoding')
  return {
    ...actual,
    searchMapboxAddresses: vi.fn(),
    reverseGeocodeMapboxAddress: vi.fn(),
  }
})
vi.mock('@/lib/use-mapbox-token', () => ({ useMapboxToken: () => import.meta.env.VITE_MAPBOX_ACCESS_TOKEN?.trim() }))

function Form({ disabled = false, initialAddress = '1 Beach Road' }: { disabled?: boolean; initialAddress?: string }) {
  const [point, setPoint] = useState<HotelCoordinates>({ latitude: null, longitude: null })
  const [address, setAddress] = useState(initialAddress)
  return (
    <HotelLocationPicker
      {...point}
      address={address}
      disabled={disabled}
      required
      onChange={setPoint}
      onAddressChange={setAddress}
    />
  )
}

beforeEach(() => {
  vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', 'test-token')
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  mocks.mapEvents = {}
  vi.mocked(reverseGeocodeMapboxAddress).mockResolvedValue(null)
})

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Hotel location picker', () => {
  it('renders a single address input, accepts a real map click, reverse-geocodes when empty, and clears both coordinates together', async () => {
    vi.mocked(reverseGeocodeMapboxAddress).mockResolvedValueOnce({
      id: 'rev-1',
      name: '16 Võ Nguyên Giáp',
      address: '16 Võ Nguyên Giáp, Sơn Trà, Đà Nẵng',
      featureType: 'address',
      coordinates: [108.2468, 16.0614],
    })
    const user = userEvent.setup()
    render(<Form initialAddress="" />)

    expect(screen.getAllByRole('combobox', { name: 'Địa chỉ' })).toHaveLength(1)
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(null)
    expect(screen.getByLabelText('Kinh độ khách sạn')).toHaveValue(null)

    await act(async () => {
      mocks.mapEvents.click!({ lngLat: { wrap: () => ({ lat: 16.0614, lng: 108.2468 }) } })
    })

    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(16.0614)
    expect(screen.getByLabelText('Kinh độ khách sạn')).toHaveValue(108.2468)
    expect(await screen.findByLabelText('Địa chỉ')).toHaveValue('16 Võ Nguyên Giáp, Sơn Trà, Đà Nẵng')
    expect(reverseGeocodeMapboxAddress).toHaveBeenCalledWith([108.2468, 16.0614], 'test-token', expect.any(AbortSignal))

    await user.click(screen.getByRole('button', { name: 'Xóa vị trí' }))
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(null)
    expect(screen.getByLabelText('Kinh độ khách sạn')).toHaveValue(null)
  })

  it('offers a one-click address suggestion instead of overwriting an existing address on map click', async () => {
    vi.mocked(reverseGeocodeMapboxAddress).mockResolvedValueOnce({
      id: 'rev-2',
      name: '78 Thợ Nhuộm',
      address: '78 Thợ Nhuộm, Hoàn Kiếm, Hà Nội',
      featureType: 'address',
      coordinates: [105.8446, 21.0273],
    })
    const user = userEvent.setup()
    render(<Form initialAddress="Số 78 phố Thợ Nhuộm" />)

    await act(async () => {
      mocks.mapEvents.click!({ lngLat: { wrap: () => ({ lat: 21.0273, lng: 105.8446 }) } })
    })

    expect(screen.getByLabelText('Địa chỉ')).toHaveValue('Số 78 phố Thợ Nhuộm')
    expect(await screen.findByText('78 Thợ Nhuộm, Hoàn Kiếm, Hà Nội')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dùng địa chỉ này' }))
    expect(screen.getByLabelText('Địa chỉ')).toHaveValue('78 Thợ Nhuộm, Hoàn Kiếm, Hà Nội')
  })

  it('requires a complete coordinate pair and preserves valid zero values', async () => {
    const user = userEvent.setup()
    render(<Form />)
    await user.type(screen.getByLabelText('Vĩ độ khách sạn'), '0')
    expect(screen.getByRole('alert')).toHaveTextContent('Nhập đủ vĩ độ')
    await user.type(screen.getByLabelText('Kinh độ khách sạn'), '0')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(0)
  })

  it('uses Mapbox forward geocoding and fills both address and coordinates only when selected', async () => {
    vi.mocked(searchMapboxAddresses).mockResolvedValue([
      {
        id: 'mb-1',
        name: '1 Beach Road',
        address: '1 Beach Road, Đà Nẵng, Việt Nam',
        featureType: 'address',
        coordinates: [108.24, 16.06],
      },
    ])
    const user = userEvent.setup()
    render(<Form />)

    await user.click(screen.getByRole('button', { name: 'Tìm trên bản đồ' }))
    await screen.findByText('Chọn địa chỉ phù hợp với khách sạn')
    expect(searchMapboxAddresses).toHaveBeenCalledWith('1 Beach Road', 'test-token', [108, 16], expect.any(AbortSignal))
    expect(searchHotelLocations).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(null)

    await user.click(screen.getByRole('option', { name: 'Chọn vị trí: 1 Beach Road, Đà Nẵng, Việt Nam' }))
    expect(screen.getByLabelText('Địa chỉ')).toHaveValue('1 Beach Road, Đà Nẵng, Việt Nam')
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(16.06)
    expect(screen.getByLabelText('Kinh độ khách sạn')).toHaveValue(108.24)
  })

  it('searches with Enter without submitting the hotel form', async () => {
    vi.mocked(searchMapboxAddresses).mockResolvedValue([
      { id: 'first', name: 'Đà Nẵng', address: 'Đà Nẵng, Việt Nam', featureType: 'place', coordinates: [108.24, 16.06] },
      { id: 'second', name: 'Sơn Trà', address: 'Sơn Trà, Đà Nẵng', featureType: 'locality', coordinates: [108.25, 16.1] },
    ])
    const user = userEvent.setup()
    const submit = vi.fn(event => event.preventDefault())
    render(<form onSubmit={submit}><Form initialAddress="" /></form>)

    const input = screen.getByRole('combobox', { name: 'Địa chỉ' })
    await user.type(input, 'Đà Nẵng{Enter}')
    await screen.findByText('Sơn Trà, Đà Nẵng')
    expect(submit).not.toHaveBeenCalled()
    expect(searchMapboxAddresses).toHaveBeenCalledWith('Đà Nẵng', 'test-token', [108, 16], expect.any(AbortSignal))
    await user.click(screen.getByRole('option', { name: 'Chọn vị trí: Sơn Trà, Đà Nẵng' }))
    expect(screen.getByLabelText('Địa chỉ')).toHaveValue('Sơn Trà, Đà Nẵng')
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(16.1)
    expect(screen.getByLabelText('Kinh độ khách sạn')).toHaveValue(108.25)
  })

  it('validates an empty query and reports empty results and rate limiting', async () => {
    const user = userEvent.setup()
    render(<Form initialAddress="" />)
    const input = screen.getByRole('combobox', { name: 'Địa chỉ' })
    const button = screen.getByRole('button', { name: 'Tìm trên bản đồ' })

    await user.click(button)
    expect(screen.getByRole('alert')).toHaveTextContent('3 đến 200')
    expect(searchMapboxAddresses).not.toHaveBeenCalled()

    vi.mocked(searchMapboxAddresses).mockResolvedValueOnce([])
    await user.type(input, 'Unknown address')
    await user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('Không tìm thấy địa chỉ')

    vi.mocked(searchMapboxAddresses).mockRejectedValueOnce({ status: 429 })
    await user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('đang bận')
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(null)
  })

  it('ignores stale results after editing the address', async () => {
    let resolve!: (value: Awaited<ReturnType<typeof searchMapboxAddresses>>) => void
    vi.mocked(searchMapboxAddresses).mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const user = userEvent.setup()
    render(<Form />)

    await user.click(screen.getByRole('button', { name: 'Tìm trên bản đồ' }))
    expect(screen.getByRole('button', { name: 'Tìm trên bản đồ' })).toBeDisabled()
    await user.type(screen.getByRole('combobox', { name: 'Địa chỉ' }), ' new')
    await act(async () => resolve([{ id: 'stale', name: 'Stale result', address: 'Stale result', featureType: 'address', coordinates: [2, 1] }]))

    expect(screen.queryByText('Stale result')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tìm trên bản đồ' })).toBeEnabled()
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toHaveValue(null)
  })

  it('falls back to backend hotel location search when no Mapbox token is configured', async () => {
    vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', '')
    vi.mocked(searchHotelLocations).mockResolvedValueOnce([{ id: 'result', address: 'Đà Nẵng', latitude: 16.06, longitude: 108.24 }])
    const user = userEvent.setup()
    render(<Form initialAddress="Đà Nẵng" />)

    await user.click(screen.getByRole('button', { name: 'Tìm trên bản đồ' }))
    await user.click(await screen.findByRole('option', { name: 'Chọn vị trí: Đà Nẵng' }))
    expect(searchHotelLocations).toHaveBeenCalledWith('Đà Nẵng', expect.any(AbortSignal))
    expect(searchMapboxAddresses).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Kinh độ khách sạn')).toHaveValue(108.24)
  })

  it('keeps location editing locked while the hotel awaits approval', () => {
    render(<Form disabled />)
    expect(screen.getByRole('combobox', { name: 'Địa chỉ' })).toBeDisabled()
    expect(screen.getByLabelText('Vĩ độ khách sạn')).toBeDisabled()
    expect(screen.getByLabelText('Kinh độ khách sạn')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Dùng vị trí hiện tại' })).toBeDisabled()
    expect(mocks.mapEvents.click).toBeUndefined()
  })

  it('still permits manual coordinates when the map is not configured', async () => {
    vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', '')
    const user = userEvent.setup()
    render(<Form />)
    await user.type(screen.getByLabelText('Vĩ độ khách sạn'), '16.06')
    await user.type(screen.getByLabelText('Kinh độ khách sạn'), '108.24')
    expect(screen.getByLabelText('Kinh độ khách sạn')).toHaveValue(108.24)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
