import { describe, expect, it } from 'vitest'
import type { RoomGuestPolicy, RoomType } from '@/types/domain'
import { allocateGuestsToRooms, lowestBookableRoomPrice } from './room-occupancy'

const room: RoomType = {
  id: 'deluxe', hotelId: 'hotel', name: 'Deluxe Twin', description: '', capacity: 1,
  area: 0, bed: '', basePrice: 500_000, amenities: [],
}
const policy: RoomGuestPolicy = {
  id: 'policy', hotelId: room.hotelId, roomType: ' Deluxe  Twin ',
  maxAdults: 2, maxChildren: 1, adultAgeFrom: 12, createdAt: '', updatedAt: '',
}

describe('phân bổ khách theo chính sách phòng', () => {
  it('tìm và xếp 2 người lớn, 1 trẻ em khi chính sách cho phép cả hai nhóm', () => {
    expect(lowestBookableRoomPrice([{ room, count: 1 }], 1, 2, [7], [policy])).toBe(room.basePrice)
    expect(allocateGuestsToRooms([room], 2, [7], [policy])).toEqual([
      { roomId: room.id, adultCount: 2, childAges: [7] },
    ])
  })

  it('từ chối khi vượt giới hạn của một nhóm dù nhóm kia còn chỗ', () => {
    const options = [{ room, count: 1 }]
    expect(lowestBookableRoomPrice(options, 1, 1, [5, 7], [policy])).toBeNull()
    expect(lowestBookableRoomPrice(options, 1, 2, [12], [policy])).toBeNull()
    expect(lowestBookableRoomPrice(options, 1, 1, [5], [{ ...policy, maxChildren: 0 }])).toBeNull()
  })

  it('tính khách đúng mốc tuổi là người lớn và cần thêm phòng khi hết chỗ người lớn', () => {
    const options = [{ room, count: 2 }]
    const customPolicy = { ...policy, adultAgeFrom: 14 }
    expect(lowestBookableRoomPrice(options, 1, 2, [13], [customPolicy])).toBe(room.basePrice)
    expect(lowestBookableRoomPrice(options, 1, 2, [14], [customPolicy])).toBeNull()
    expect(lowestBookableRoomPrice(options, 2, 2, [14], [customPolicy])).toBe(room.basePrice)
    expect(allocateGuestsToRooms([room, room], 2, [14], [customPolicy])).toEqual([
      { roomId: room.id, adultCount: 2, childAges: [] },
      { roomId: room.id, adultCount: 1, childAges: [] },
    ])
  })
})
