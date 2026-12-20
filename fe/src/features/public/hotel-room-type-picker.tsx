import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PaginatedList } from '@/components/paginated-list'
import { Card, EmptyState } from '@/components/common'
import { PublicRoomGallery } from '@/components/room-images'
import { currency, nights } from '@/lib/utils'
import type { Hotel, RoomGuestPolicy } from '@/types/domain'
import { allocateGuestsToRooms, type MatchingRoomGroup } from '@/lib/room-occupancy'

const roomAreaFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })

type Props = {
  hotel: Hotel
  groups: MatchingRoomGroup[]
  checkIn: string
  checkOut: string
  adults: number
  children: number
  childAges: number[]
  guestPolicies: RoomGuestPolicy[]
}

export function HotelRoomTypePicker({ hotel, groups, checkIn, checkOut, adults, children, childAges, guestPolicies }: Props) {
  const navigate = useNavigate()
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const stayNights = nights(checkIn, checkOut)
  if (!groups.length) return <EmptyState title="Không có phòng phù hợp"
    description="Thử tăng số phòng hoặc đổi ngày lưu trú." />

  const selectedRoomEntries = groups.flatMap(group => {
    const roomIds = group.availableRoomIds.slice(0, quantities[group.key] ?? 0)
    return roomIds.map(roomId => ({ group, roomId }))
  })
  const selectedCount = selectedRoomEntries.length
  const guestAllocation = selectedCount > 0
    ? allocateGuestsToRooms(selectedRoomEntries.map(item => item.group.room), adults, childAges, guestPolicies)
    : null
  const hasSufficientCapacity = selectedCount > 0 && Boolean(guestAllocation)
  const nightlyTotal = selectedRoomEntries.reduce((sum, item) => sum + item.group.room.basePrice, 0)
  const stayTotal = nightlyTotal * stayNights
  const maxRoomsPerBooking = 10

  const handleQuantityChange = (group: MatchingRoomGroup, delta: number) => {
    setQuantities(current => {
      const currentQuantity = Math.min(current[group.key] ?? 0, group.availableRoomIds.length)
      const maxQuantity = Math.min(group.availableRoomIds.length, maxRoomsPerBooking - (selectedCount - currentQuantity))
      const nextQuantity = Math.max(0, Math.min(maxQuantity, currentQuantity + delta))
      return { ...current, [group.key]: nextQuantity }
    })
  }

  const handleProceedToCheckout = () => {
    if (!hasSufficientCapacity || stayNights <= 0 || selectedCount > maxRoomsPerBooking) return
    const query = new URLSearchParams({
      hotelId: hotel.id,
      roomId: selectedRoomEntries[0]?.roomId ?? '',
      roomIds: JSON.stringify(selectedRoomEntries.map(item => item.roomId)),
      checkIn,
      checkOut,
      rooms: String(selectedCount),
      adults: String(adults),
      children: String(children),
      childAges: childAges.join(','),
    })
    navigate('/bookings/new?' + query.toString())
  }

  return <div className="grid gap-5">
    <PaginatedList items={groups} label="Phân trang loại phòng">{visible => visible.map(group => {
      const availableCount = group.availableRoomIds.length
      const quantity = Math.min(quantities[group.key] ?? 0, availableCount)
      const room = group.room
      const { maxAdults, maxChildren, adultAgeFrom } = group.limits
      return <Card key={group.key} className="grid gap-4 p-4 sm:grid-cols-[220px_1fr_auto]">
        <PublicRoomGallery roomId={room.id} name={room.name} fallback={room.image} />
        <div className="min-w-0 py-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-lg font-semibold">{room.name}</h3>
            <span className="text-sm text-slate-500">Tối đa {maxAdults} người lớn · Tối đa {maxChildren} trẻ em</span>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {room.area > 0 ? `${roomAreaFormatter.format(room.area)} m²` : 'Chưa cập nhật diện tích'}
            {room.bed && ` · ${room.bed}`}
          </p>
          <p className="mt-1 text-xs text-slate-500">Tính là người lớn từ {adultAgeFrom} tuổi</p>
          <p className="mt-2 text-sm leading-6 text-slate-600">{room.description}</p>
          <p className="mt-2 text-xs text-slate-500">{room.amenities.join(' · ')}</p>
          <p className="mt-3 text-xs font-medium text-slate-500">Còn {availableCount} phòng</p>
        </div>
        <div className="flex min-w-36 flex-row items-center justify-between gap-3 border-t border-slate-100 pt-3 sm:flex-col sm:items-end sm:justify-center sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
          <p className="text-lg font-semibold text-[#1E3A5F]">{currency(room.basePrice)}<span className="ml-1 text-xs font-normal text-slate-500">/ đêm</span></p>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="icon" aria-label={`Giảm ${room.name}`} disabled={!quantity} onClick={() => handleQuantityChange(group, -1)}><Minus size={16} /></Button>
            <span className="w-6 text-center text-sm font-semibold" aria-live="polite">{quantity}</span>
            <Button type="button" variant="secondary" size="icon" aria-label={`Tăng ${room.name}`} disabled={availableCount <= quantity || selectedCount >= maxRoomsPerBooking} onClick={() => handleQuantityChange(group, 1)}><Plus size={16} /></Button>
          </div>
        </div>
      </Card>
    })}</PaginatedList>
    <Card className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-4 border-[#cbd8e6] p-4 shadow-lg sm:p-5">
      <div>
        <p className="font-semibold">{selectedCount} phòng · {stayNights} đêm</p>
        <p className="mt-1 text-sm text-slate-500">Tạm tính {currency(stayTotal)}</p>
        {selectedCount > 0 && !hasSufficientCapacity && <p className="mt-1 text-sm text-red-700">Cấu hình phòng chưa đáp ứng {adults} người lớn{children ? ` và trẻ ${childAges.map(age => `${age} tuổi`).join(', ')}` : ''}. Hãy chọn thêm phòng hoặc loại phòng khác.</p>}
      </div>
      <Button disabled={!hasSufficientCapacity || stayNights <= 0} onClick={handleProceedToCheckout}>Tiếp tục đặt phòng</Button>
    </Card>
  </div>
}
