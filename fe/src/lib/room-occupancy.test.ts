import { describe, expect, it } from 'vitest'
import type { RoomGuestPolicy, RoomType } from '@/types/domain'
import { allocateGuestsToRooms, findMatchingRoomGroups } from './room-occupancy'

const room: RoomType = {
  id: 'deluxe', hotelId: 'hotel', name: 'Deluxe Twin', description: '', capacity: 1,
  area: 0, bed: '', basePrice: 500_000, amenities: [], operationalStatus: 'AVAILABLE',
}
const policy: RoomGuestPolicy = {
  id: 'policy', hotelId: room.hotelId, roomType: ' Deluxe  Twin ',
  maxAdults: 2, maxChildren: 1, adultAgeFrom: 12, createdAt: '', updatedAt: '',
}

describe('phân bổ khách theo chính sách phòng', () => {
  it('tìm và xếp 2 người lớn, 1 trẻ em khi chính sách cho phép cả hai nhóm', () => {
    expect(findMatchingRoomGroups([room], { roomIds: [room.id] }, {
      requestedRooms: 1, adults: 2, childAges: [7],
    }, [policy]).map(group => group.room.id)).toEqual([room.id])
    expect(allocateGuestsToRooms([room], 2, [7], [policy])).toEqual([
      { roomId: room.id, adultCount: 2, childAges: [7] },
    ])
  })

  it('từ chối khi vượt giới hạn của một nhóm dù nhóm kia còn chỗ', () => {
    const availability = { roomIds: [room.id] }
    expect(findMatchingRoomGroups([room], availability, {
      requestedRooms: 1, adults: 1, childAges: [5, 7],
    }, [policy])).toEqual([])
    expect(findMatchingRoomGroups([room], availability, {
      requestedRooms: 1, adults: 2, childAges: [12],
    }, [policy])).toEqual([])
  })

  it('tính khách đúng mốc tuổi là người lớn khi xếp vào các phòng đã chọn', () => {
    const customPolicy = { ...policy, adultAgeFrom: 14 }
    expect(allocateGuestsToRooms([room, room], 2, [14], [customPolicy])).toEqual([
      { roomId: room.id, adultCount: 2, childAges: [] },
      { roomId: room.id, adultCount: 1, childAges: [] },
    ])
  })

  it('ẩn loại phòng có mốc 12 tuổi và giữ loại có mốc 14 tuổi cho cùng nhóm khách', () => {
    const familyRoom = { ...room, id: 'family-1', name: 'Family' }
    const rooms = [room, familyRoom]
    const policies = [
      { ...policy, maxChildren: 2 },
      { ...policy, id: 'family-policy', roomType: familyRoom.name, adultAgeFrom: 14, maxChildren: 2 },
    ]
    const availability = { roomIds: rooms.map(item => item.id) }
    const guests = { requestedRooms: 1, adults: 2, childAges: [5, 13] }

    expect(findMatchingRoomGroups(rooms, availability, guests, policies).map(group => group.room.id))
      .toEqual([familyRoom.id])
    expect(findMatchingRoomGroups(rooms, availability, { ...guests, childAges: [5, 14] }, policies))
      .toEqual([])
  })

  it('chỉ hiện loại phòng có đủ số phòng trống của loại đó', () => {
    const secondRoom = { ...room, id: 'deluxe-2' }
    const otherType = { ...room, id: 'another', name: 'Another' }
    const rooms = [room, secondRoom, otherType]
    const guests = { requestedRooms: 2, adults: 2, childAges: [5, 13] }

    expect(findMatchingRoomGroups(rooms, { roomIds: [room.id, otherType.id] }, guests, [policy]))
      .toEqual([])
    expect(findMatchingRoomGroups(rooms, { roomIds: rooms.map(item => item.id) }, guests, [policy])
      .map(group => group.availableRoomIds)).toEqual([[room.id, secondRoom.id]])
  })

  it('kiểm tra số phòng demo còn trống ở mọi đêm lưu trú', () => {
    const guests = { requestedRooms: 2, adults: 2, childAges: [5, 13] }
    const availability = {
      checkIn: '2026-12-08',
      checkOut: '2026-12-10',
      inventory: [
        { roomId: room.id, date: '2026-12-08', available: 3 },
        { roomId: room.id, date: '2026-12-09', available: 1 },
      ],
    }

    expect(findMatchingRoomGroups([room], availability, guests, [policy])).toEqual([])
    availability.inventory[1]!.available = 2
    expect(findMatchingRoomGroups([room], availability, guests, [policy])
      .map(group => group.availableRoomIds)).toEqual([[room.id, room.id]])
  })
})
