import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '@/services/api/client'
import type { ManagedRoom, PartnerHotel } from '@/types/domain'
import { PartnerRoomFormPage, PartnerRoomsPage } from './rooms'

const hotels = [
  { id: 'beach', name: 'Khách sạn Biển Xanh', status: 'ACTIVE' },
  { id: 'city', name: 'Khách sạn Phố Núi', status: 'ACTIVE' },
  { id: 'empty', name: 'Khách sạn Mới', status: 'ACTIVE' },
] as PartnerHotel[]
const rooms: ManagedRoom[] = [
  { id: 'source', hotelId: 'beach', roomNumber: '101', roomType: 'Deluxe' },
  { id: 'same-type', hotelId: 'beach', roomNumber: '102', roomType: 'deluxe' },
  { id: 'standard', hotelId: 'beach', roomNumber: '103', roomType: 'Standard' },
  { id: 'suite', hotelId: 'city', roomNumber: '301', roomType: 'Suite' },
].map(room => ({
  ...room, maxOccupancy: 2, areaM2: 28, pricePerNight: 800000, currency: 'VND',
  description: null, operationalStatus: 'AVAILABLE', amenities: [], createdAt: '', updatedAt: '',
}))

function show(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/partner/rooms" element={<PartnerRoomsPage />} />
    <Route path="/partner/rooms/new" element={<PartnerRoomFormPage />} />
  </Routes></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  vi.spyOn(api, 'myHotels').mockResolvedValue({ data: hotels, meta: { total: hotels.length, page: 1, limit: 100 } })
  vi.spyOn(api, 'managedRoomPage').mockImplementation(async ({ hotelId, page, limit }) => {
    const data = rooms.filter(room => !hotelId || hotelId === room.hotelId)
    return { data, meta: { total: data.length, page, limit } }
  })
  vi.spyOn(api, 'roomGuestPolicies').mockResolvedValue([])
  vi.spyOn(api, 'amenities').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 100 } })
  vi.spyOn(api, 'hotelAmenities').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 100 } })
  vi.spyOn(api, 'saveRoomGuestPolicy').mockRejectedValue(new Error('Batch writes rules on the server'))
  vi.spyOn(api, 'copyManagedRooms').mockResolvedValue([])
  vi.spyOn(api, 'createManagedRoomBatch').mockResolvedValue([])
})

afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('filters grouped rooms by type or hotel only after submitting the search', async () => {
  const user = userEvent.setup()
  show('/partner/rooms?view=groups')
  const field = await screen.findByRole('searchbox', { name: 'Từ khóa' })

  await user.type(field, 'dELUxE')
  expect(screen.getByRole('row', { name: /Standard.*Biển Xanh/ })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Tìm kiếm' }))
  expect(screen.getByRole('row', { name: /Deluxe.*Biển Xanh.*2/ })).toBeVisible()
  expect(screen.queryByRole('row', { name: /Standard/ })).not.toBeInTheDocument()

  await user.clear(field)
  await user.type(field, 'BIỂN XANH{Enter}')
  expect(screen.getByRole('row', { name: /Standard.*Biển Xanh/ })).toBeVisible()
  expect(screen.queryByRole('row', { name: /Suite/ })).not.toBeInTheDocument()

  await user.selectOptions(screen.getByLabelText('Khách sạn'), 'city')
  expect(screen.getByRole('row', { name: /Standard.*Biển Xanh/ })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Tìm kiếm' }))
  expect(await screen.findByText('Không tìm thấy loại phòng phù hợp')).toBeVisible()
  const scopedField = screen.getByRole('searchbox', { name: 'Từ khóa' })
  await user.clear(scopedField)
  await user.type(scopedField, '{Enter}')
  expect(screen.getByRole('row', { name: /Suite.*Phố Núi/ })).toBeVisible()
  expect(screen.queryByRole('row', { name: /Standard/ })).not.toBeInTheDocument()
})

it('opens a selected type directly and adds room codes using its existing configuration', async () => {
  const user = userEvent.setup()
  show('/partner/rooms')
  await user.click(await screen.findByRole('link', { name: 'Theo loại phòng' }))
  const row = await screen.findByRole('row', { name: /Deluxe.*Biển Xanh.*2/ })
  await user.click(within(row).getByRole('link', { name: 'Thêm phòng vào Deluxe' }))
  expect(await screen.findByRole('button', { name: 'Loại phòng Deluxe' })).toBeVisible()
  expect(screen.getByText('Cấu hình từ phòng 101')).toBeVisible()
  fireEvent.change(screen.getByRole('textbox', { name: /Số \/ mã phòng/ }), { target: { value: 'a201, 202\n203' } })
  await user.click(screen.getByRole('button', { name: 'Thêm phòng vào Deluxe' }))
  await waitFor(() => expect(api.copyManagedRooms).toHaveBeenCalledWith('source', {
    hotelId: 'beach', roomNumbers: ['A201', '202', '203'], roomType: 'Deluxe', operationalStatus: 'AVAILABLE',
  }))
  expect(api.saveRoomGuestPolicy).not.toHaveBeenCalled()
})

it('loads the selected hotel’s types and selects new type mode for an empty hotel', async () => {
  const user = userEvent.setup()
  show('/partner/rooms/new?hotelId=beach')
  const types = await screen.findByRole('button', { name: 'Loại phòng Chọn loại phòng' })
  await user.click(types)
  const options = screen.getByRole('listbox', { name: 'Loại phòng của khách sạn' })
  expect(within(options).getByRole('option', { name: 'Deluxe 2 phòng' })).toBeVisible()
  expect(within(options).queryByRole('option', { name: /Suite/ })).not.toBeInTheDocument()
  await user.selectOptions(screen.getByRole('combobox', { name: 'Khách sạn' }), 'empty')
  await user.type(await screen.findByRole('textbox', { name: 'Loại phòng' }), 'Deluxe')
  await user.type(screen.getByRole('textbox', { name: /Số \/ mã phòng/ }), 'A01, A02')
  await user.click(screen.getByRole('button', { name: 'Tạo loại và thêm phòng' }))
  await waitFor(() => expect(api.createManagedRoomBatch).toHaveBeenCalledWith(expect.objectContaining({
    hotelId: 'empty', roomType: 'Deluxe', roomNumbers: ['A01', 'A02'],
    guestPolicy: { maxAdults: 2, maxChildren: 2, adultAgeFrom: 12 },
  })))
})

it('filters options in a separate field inside the room type dropdown', async () => {
  const user = userEvent.setup()
  show('/partner/rooms/new?hotelId=beach&roomType=Deluxe')
  const picker = await screen.findByRole('button', { name: 'Loại phòng Deluxe' })
  expect(screen.queryByLabelText('Tìm kiếm loại phòng')).not.toBeInTheDocument()

  await user.click(picker)
  const panel = screen.getByRole('dialog', { name: 'Loại phòng' })
  const search = within(panel).getByRole('combobox', { name: 'Tìm kiếm loại phòng' })
  expect(search).toHaveFocus()
  expect(within(panel).getAllByRole('option', { name: /phòng$/ })).toHaveLength(2)
  await user.type(search, 'không có{Enter}')
  expect(screen.getByText('Không tìm thấy loại phòng phù hợp.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Loại phòng Deluxe' })).toBeVisible()
  expect(api.copyManagedRooms).not.toHaveBeenCalled()

  await user.clear(search)
  await user.type(search, 'sTaN')
  expect(screen.getByRole('option', { name: 'Standard 1 phòng' })).toBeVisible()
  expect(screen.queryByRole('option', { name: /Deluxe/ })).not.toBeInTheDocument()
  await user.keyboard('{ArrowDown}{Enter}')

  const selected = screen.getByRole('button', { name: 'Loại phòng Standard' })
  expect(selected).toHaveFocus()
  expect(selected).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText('Cấu hình từ phòng 103')).toBeVisible()

  await user.click(selected)
  expect(screen.getByLabelText('Tìm kiếm loại phòng')).toHaveValue('')
  await user.keyboard('{Escape}')
  expect(selected).toHaveFocus()
  expect(selected).toHaveAttribute('aria-expanded', 'false')
})

it('uses the same type field to create a type or reuse one without losing the room codes', async () => {
  const user = userEvent.setup()
  show('/partner/rooms/new?hotelId=beach')
  const info = await screen.findByRole('tabpanel', { name: 'Thông tin' })
  const codes = within(info).getByRole('textbox', { name: /Số \/ mã phòng/ })
  await user.type(codes, 'G01, G02')
  expect(screen.queryByRole('group', { name: 'Cách thêm phòng' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Thêm phòng' })).toBeDisabled()

  await user.click(within(info).getByRole('button', { name: 'Loại phòng Chọn loại phòng' }))
  const panel = screen.getByRole('dialog', { name: 'Loại phòng' })
  await user.type(within(panel).getByRole('combobox', { name: 'Tìm kiếm loại phòng' }), 'Garden Suite')
  await user.click(within(panel).getByRole('button', { name: 'Tạo loại phòng mới' }))
  const name = within(info).getByRole('textbox', { name: 'Tên loại phòng' })
  expect(name).toHaveValue('Garden Suite')
  expect(screen.getByRole('tab', { name: 'Quy định khách' })).toBeVisible()

  await user.click(within(info).getByRole('button', { name: 'Loại phòng Tạo loại phòng mới' }))
  await user.click(screen.getByRole('option', { name: 'Deluxe 2 phòng' }))
  expect(within(info).queryByRole('textbox', { name: 'Tên loại phòng' })).not.toBeInTheDocument()
  expect(within(info).getByText('Cấu hình từ phòng 101')).toBeVisible()
  expect(codes).toHaveValue('G01, G02')

  await user.click(within(info).getByRole('button', { name: 'Loại phòng Deluxe' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Loại phòng' })).getByRole('button', { name: 'Tạo loại phòng mới' }))
  expect(within(info).getByRole('textbox', { name: 'Tên loại phòng' })).toHaveValue('Garden Suite')
  await user.click(screen.getByRole('button', { name: 'Tạo loại và thêm phòng' }))
  await waitFor(() => expect(api.createManagedRoomBatch).toHaveBeenCalledWith(expect.objectContaining({
    hotelId: 'beach', roomType: 'Garden Suite', roomNumbers: ['G01', 'G02'],
  })))
  expect(api.copyManagedRooms).not.toHaveBeenCalled()
})

it('keeps the draft visible and rejects duplicate codes in the same hotel', async () => {
  const user = userEvent.setup()
  show('/partner/rooms/new?hotelId=beach&roomType=Deluxe')
  await user.type(await screen.findByRole('textbox', { name: /Số \/ mã phòng/ }), '101, A201, a201')
  await user.click(screen.getByRole('button', { name: 'Thêm phòng vào Deluxe' }))
  expect(await screen.findByText('Mã phòng bị trùng: A201, 101.')).toBeVisible()
  expect(api.copyManagedRooms).not.toHaveBeenCalled()
})

it('selects the cover before saving and retries only the room whose upload failed', async () => {
  const user = userEvent.setup()
  const create = vi.mocked(api.createManagedRoomBatch)
  create.mockResolvedValue([{ ...rooms[0]!, id: 'new-1' }, { ...rooms[1]!, id: 'new-2' }])
  const upload = vi.spyOn(api, 'uploadRoomImages')
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error('Upload failed'))
    .mockResolvedValueOnce([])
  const photos = ['room.png', 'cover.png'].map(name => new File([name], name, { type: 'image/png' }))
  const objectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
  const revokeUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:room-preview' })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  try {
    show('/partner/rooms/new?hotelId=empty')
    await user.type(await screen.findByRole('textbox', { name: 'Loại phòng' }), 'Garden Suite')
    await user.type(screen.getByRole('textbox', { name: /Số \/ mã phòng/ }), 'G01, G02')
    await user.click(screen.getByRole('tab', { name: 'Ảnh phòng' }))
    const panel = screen.getByRole('tabpanel', { name: 'Ảnh phòng' })
    await user.upload(within(panel).getByLabelText('Chọn ảnh phòng'), photos)
    await user.click(within(panel).getByRole('button', { name: 'Xem cover.png' }))
    await user.click(within(panel).getByRole('button', { name: 'Đặt làm ảnh đại diện' }))
    expect(within(panel).getByText('Ảnh đại diện')).toBeVisible()
    expect(create).not.toHaveBeenCalled()
    expect(upload).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Tạo loại và thêm phòng' }))
    const retry = await screen.findByRole('button', { name: 'Thử tải ảnh lại' })
    expect(within(panel).getByText('Đã tải ảnh cho 1/2 phòng.')).toBeVisible()
    const key = upload.mock.calls[0]?.[2]
    expect(key).toMatch(/^[\da-f-]{36}$/)
    expect(upload).toHaveBeenNthCalledWith(1, 'new-1', photos, key, 1)
    expect(upload).toHaveBeenNthCalledWith(2, 'new-2', photos, key, 1)
    await user.click(retry)
    await screen.findByRole('heading', { name: 'Quản lý phòng' })
    expect(upload).toHaveBeenCalledTimes(3)
    expect(upload).toHaveBeenNthCalledWith(3, 'new-2', photos, key, 1)
    expect(create).toHaveBeenCalledTimes(1)
  } finally {
    cleanup()
    if (objectUrl) Object.defineProperty(URL, 'createObjectURL', objectUrl)
    else Reflect.deleteProperty(URL, 'createObjectURL')
    if (revokeUrl) Object.defineProperty(URL, 'revokeObjectURL', revokeUrl)
    else Reflect.deleteProperty(URL, 'revokeObjectURL')
  }
})
