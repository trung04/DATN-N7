import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlaceEditor } from './place-editor'
import type { PlaceAdminInput, PlaceCatalogOptions } from '@/types/domain'

const mocks = vi.hoisted(() => ({
  mapEvents: {} as Record<string, (event: { lngLat: { wrap: () => { lat: number; lng: number } } }) => void>,
}))

vi.mock('mapbox-gl', () => ({
  default: {
    supported: () => true,
    Map: class {
      addControl() {} resize() {} remove() {} easeTo() {} flyTo() {}
      getZoom() { return 15 }
      getCenter() { return { lng: 108.22, lat: 16.06 } }
      once(_event: string, callback: () => void) { callback() }
      on(event: string, callback: typeof mocks.mapEvents[string]) { mocks.mapEvents[event] = callback }
    },
    Marker: class { setLngLat() { return this } addTo() { return this } remove() {} on() {} },
    NavigationControl: class {},
  },
}))
vi.mock('@/lib/use-mapbox-token', () => ({ useMapboxToken: () => 'test-token' }))

const options: PlaceCatalogOptions = {
  cities: ['Đà Nẵng', 'Hà Nội'],
  categories: [{ code: 'ATTRACTION', name: 'Điểm tham quan' }],
  topics: [
    { code: 'NATURE', name: 'Thiên nhiên' },
    { code: 'CULTURE', name: 'Văn hóa' },
  ],
}

const initial: PlaceAdminInput = {
  name: '',
  city: '',
  description: '',
  address: '',
  countryCode: 'VN',
  provinceCode: '',
  timezone: 'Asia/Ho_Chi_Minh',
  latitude: null,
  longitude: null,
  status: 'ACTIVE',
  openingTime: '',
  categoryCode: '',
  topicCodes: [],
  imageUrl: '',
  imageAltText: '',
  referencePrices: [{
    costType: 'ADMISSION',
    minPrice: 0,
    maxPrice: 0,
    currency: 'VND',
    pricingUnit: 'người',
    description: '',
    priceSource: 'ADMIN',
    confidenceScore: null,
    validFrom: '',
    validUntil: '',
  }],
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:place-preview')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  mocks.mapEvents = {}
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('PlaceEditor flow', () => {
  it('completes all 5 steps with map location, DB topics, reference_prices rows, and local image upload', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue(undefined)

    render(
      <PlaceEditor
        initial={initial}
        editing={false}
        options={options}
        busy={false}
        error=""
        onClose={() => undefined}
        onSave={onSave}
      />,
    )

    // Step 0: Thông tin
    await user.type(screen.getByLabelText('Tên điểm đến'), 'Ngũ Hành Sơn')
    await user.type(screen.getByLabelText('Thành phố'), 'Đà Nẵng')
    await user.selectOptions(screen.getByLabelText('Loại hình'), 'ATTRACTION')
    await user.click(screen.getByRole('button', { name: /Tiếp tục/ }))

    // Step 1: Vị trí (reusing map picker)
    expect(screen.getByLabelText('Bản đồ chọn vị trí điểm đến')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Địa chỉ'), '81 Huyền Trân Công Chúa, Ngũ Hành Sơn')
    act(() => mocks.mapEvents.click!({ lngLat: { wrap: () => ({ lat: 16.0031, lng: 108.2633 }) } }))
    expect(screen.getByLabelText('Vĩ độ điểm đến')).toHaveValue(16.0031)
    expect(screen.getByLabelText('Kinh độ điểm đến')).toHaveValue(108.2633)
    await user.type(screen.getByLabelText('Tỉnh/thành (mã)'), 'DN')
    await user.click(screen.getByRole('button', { name: /Tiếp tục/ }))

    // Step 2: Chủ đề (from DB options)
    await user.click(screen.getByLabelText(/Thiên nhiên/))
    await user.click(screen.getByLabelText(/Văn hóa/))
    await user.click(screen.getByRole('button', { name: /Tiếp tục/ }))

    // Step 3: Giá (reference_prices)
    const minInput = screen.getByLabelText('Giá thấp nhất (VND)')
    const maxInput = screen.getByLabelText('Giá cao nhất (VND)')
    await user.clear(minInput)
    await user.type(minInput, '40000')
    await user.clear(maxInput)
    await user.type(maxInput, '60000')
    await user.type(screen.getByLabelText('Độ tin cậy (0–1)'), '0.95')
    await user.click(screen.getByRole('button', { name: /Thêm mức giá/ }))
    const costSelects = screen.getAllByLabelText('Loại chi phí')
    await user.selectOptions(costSelects[1]!, 'PARKING')
    await user.click(screen.getByRole('button', { name: /Tiếp tục/ }))

    // Step 4: Ảnh (local upload)
    const file = new File(['fake-image'], 'ngu-hanh-son.png', { type: 'image/png' })
    await user.upload(screen.getByLabelText('Chọn ảnh từ máy'), file)
    expect(screen.getByText(/ngu-hanh-son\.png/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Lưu điểm đến' }))

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Ngũ Hành Sơn',
          city: 'Đà Nẵng',
          categoryCode: 'ATTRACTION',
          provinceCode: 'DN',
          latitude: 16.0031,
          longitude: 108.2633,
          topicCodes: ['NATURE', 'CULTURE'],
          referencePrices: [
            expect.objectContaining({
              costType: 'ADMISSION',
              minPrice: 40000,
              maxPrice: 60000,
              currency: 'VND',
              pricingUnit: 'người',
              priceSource: 'ADMIN',
              confidenceScore: 0.95,
            }),
            expect.objectContaining({
              costType: 'PARKING',
              minPrice: 0,
              maxPrice: 0,
              currency: 'VND',
              pricingUnit: 'người',
              priceSource: 'ADMIN',
            }),
          ],
        }),
        file,
      )
    })
  })
})
