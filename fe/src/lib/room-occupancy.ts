import type { RoomGuestAllocation, RoomGuestPolicy, RoomType } from '@/types/domain'
import { stayDays } from './utils'

type GuestPolicyLimits = Pick<RoomGuestPolicy, 'maxAdults' | 'maxChildren' | 'adultAgeFrom'>
type RoomAvailability = { roomIds: readonly string[] } | {
  checkIn: string
  checkOut: string
  inventory: readonly { roomId: string; date: string; available: number }[]
}

export type MatchingRoomGroup = {
  key: string
  room: RoomType
  limits: GuestPolicyLimits
  availableRoomIds: string[]
}

export function findRoomGuestPolicy(room: Pick<RoomType, 'hotelId' | 'name'>, policies: readonly RoomGuestPolicy[]) {
  const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN')
  const roomType = normalize(room.name)
  return policies.find(policy => policy.hotelId === room.hotelId && normalize(policy.roomType) === roomType)
}

export function readChildAges(value: string | null, count: number, defaultAge = 5): number[] {
  const ages = (value ?? '').split(',').map(item => item.trim() ? Number(item) : Number.NaN)
  return Array.from({ length: Math.max(0, Math.min(10, count)) }, (_, index) => {
    const age = ages[index]
    return Number.isInteger(age) && age! >= 0 && age! <= 17 ? age! : defaultAge
  })
}

export function readRequestedRoomCount(value: string | null): number {
  return Math.max(1, Math.min(5, Math.trunc(Number(value)) || 1))
}

export function roomGuestLimits(room: RoomType, policies: readonly RoomGuestPolicy[]): GuestPolicyLimits {
  const policy = findRoomGuestPolicy(room, policies)
  return {
    maxAdults: policy?.maxAdults ?? room.capacity,
    maxChildren: policy?.maxChildren ?? room.capacity,
    adultAgeFrom: policy?.adultAgeFrom ?? 12,
  }
}

/** Allocate the requested guests to the selected rooms using each room type's age rules. */
export function allocateGuestsToRooms(
  rooms: RoomType[],
  adults: number,
  childAges: number[],
  policies: RoomGuestPolicy[] = [],
): RoomGuestAllocation[] | null {
  if (!rooms.length || adults < 0 || childAges.some(age => !Number.isInteger(age) || age < 0 || age > 17)) return null

  const states = rooms.map(room => ({
    room,
    limits: roomGuestLimits(room, policies),
    adults: 0,
    children: [] as number[],
  }))
  const guests = [
    ...Array.from({ length: adults }, () => ({ age: null as number | null })),
    ...childAges.map(age => ({ age })),
  ].sort((a, b) => {
    const choices = (guest: { age: number | null }) => states.filter(state => {
      const isAdult = guest.age === null || guest.age >= state.limits.adultAgeFrom
      return isAdult ? state.limits.maxAdults > 0 : state.limits.maxChildren > 0
    }).length
    return choices(a) - choices(b) || (b.age ?? 99) - (a.age ?? 99)
  })

  const placeGuest = (index: number): boolean => {
    if (index >= guests.length) return true
    const guest = guests[index]
    if (!guest) return false
    const tried = new Set<string>()
    for (const state of states) {
      const isAdult = guest.age === null || guest.age >= state.limits.adultAgeFrom
      const signature = [state.limits.maxAdults, state.limits.maxChildren, state.limits.adultAgeFrom, state.adults, state.children.length].join(':')
      if (tried.has(signature)) continue
      tried.add(signature)
      if (isAdult && state.adults >= state.limits.maxAdults) continue
      if (!isAdult && state.children.length >= state.limits.maxChildren) continue

      if (isAdult) state.adults += 1
      else state.children.push(guest.age!)
      if (placeGuest(index + 1)) return true
      if (isAdult) state.adults -= 1
      else state.children.pop()
    }
    return false
  }

  if (!placeGuest(0)) return null
  return states.map(({ room, adults: adultCount, children }) => ({ roomId: room.id, adultCount, childAges: children }))
}

export function findMatchingRoomGroups(
  rooms: readonly RoomType[],
  availability: RoomAvailability,
  { requestedRooms, adults, childAges }: { requestedRooms: number; adults: number; childAges: readonly number[] },
  policies: readonly RoomGuestPolicy[] = [],
): MatchingRoomGroup[] {
  const grouped = new Map<string, MatchingRoomGroup>()
  const availableCounts = new Map<string, number>()
  if ('roomIds' in availability) {
    for (const id of availability.roomIds) availableCounts.set(id, 1)
  } else {
    const dates = stayDays(availability.checkIn, availability.checkOut)
    if (!dates.length) return []
    const countsByRoom = new Map<string, Map<string, number>>()
    for (const { roomId, date, available } of availability.inventory) {
      const countsByDate = countsByRoom.get(roomId) ?? new Map<string, number>()
      countsByDate.set(date, available)
      countsByRoom.set(roomId, countsByDate)
    }
    for (const [roomId, countsByDate] of countsByRoom) {
      availableCounts.set(roomId, Math.min(...dates.map(date => countsByDate.get(date) ?? 0)))
    }
  }

  for (const room of rooms) {
    if ('roomIds' in availability && room.operationalStatus !== 'AVAILABLE') continue
    const count = availableCounts.get(room.id) ?? 0
    if (count < 1) continue
    const limits = roomGuestLimits(room, policies)
    const { maxAdults, maxChildren, adultAgeFrom } = limits
    const children = childAges.filter(age => age < adultAgeFrom).length
    if (adults + childAges.length - children > requestedRooms * maxAdults
      || children > requestedRooms * maxChildren) continue

    const key = JSON.stringify([room.hotelId, room.name, maxAdults, maxChildren, adultAgeFrom, room.basePrice, room.area, room.bed])
    const group: MatchingRoomGroup = grouped.get(key) ?? { key, room, limits, availableRoomIds: [] }
    // Demo inventory stores one ID per room category. The API supplies physical room IDs.
    group.availableRoomIds.push(...Array.from({ length: count }, () => room.id))
    grouped.set(key, group)
  }
  return [...grouped.values()].filter(group => group.availableRoomIds.length >= requestedRooms)
}
