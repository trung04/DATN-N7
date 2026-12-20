import type { ManagedRoom } from '@/types/domain'
import { useQuery } from '@tanstack/react-query'
import { fetchAllPages } from '@/lib/pagination'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'

export const roomBatchLimit = 50

export function parseRoomNumbers(value: string) {
  return value.split(/[,\r\n]+/).map(number => number.trim().toUpperCase()).filter(Boolean)
}

export function roomTypeKey(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN')
}

export type RoomGroup = { hotelId: string; roomType: string; rooms: ManagedRoom[] }

export function groupManagedRooms(rooms: ManagedRoom[]): RoomGroup[] {
  const groups = new Map<string, RoomGroup>()
  for (const room of rooms) {
    const key = JSON.stringify([room.hotelId, roomTypeKey(room.roomType)])
    const group = groups.get(key)
    if (group) group.rooms.push(room)
    else groups.set(key, { hotelId: room.hotelId, roomType: room.roomType.trim().replace(/\s+/g, ' '), rooms: [room] })
  }
  return Array.from(groups.values()).sort((a, b) => a.roomType.localeCompare(b.roomType, 'vi-VN'))
}

export function useManagedRoomsForGrouping(hotelId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.partner.roomsGrouping(hotelId),
    queryFn: () => fetchAllPages(page => api.managedRoomPage({ page, limit: 100, ...(hotelId ? { hotelId } : {}) })),
    enabled,
  })
}

export function roomPrice(room: Pick<ManagedRoom, 'pricePerNight' | 'currency'>) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: room.currency }).format(room.pricePerNight)
}

export function roomArea(area: number) {
  return new Intl.NumberFormat('vi-VN').format(area) + ' m²'
}
