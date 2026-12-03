import { Link } from 'react-router'
import { Plus } from 'lucide-react'
import { Card, Picture } from '@/components/common'
import { Button } from '@/components/ui/button'
import { apiAssetUrl } from '@/services/api/client'
import type { ManagedRoom, RoomGuestPolicy } from '@/types/domain'
import { roomArea, roomPrice, type RoomGroup } from './room-fields'

export function RoomGroupTable({ groups, hotelName, canAdd }: {
  groups: RoomGroup[]
  hotelName: (id: string) => string
  canAdd: (hotelId: string) => boolean
}) {
  return <Card className="table-scroll">
    <table>
      <thead><tr><th>Loại phòng</th><th>Khách sạn</th><th>Số phòng</th><th>Thao tác</th></tr></thead>
      <tbody>{groups.map(group => {
        const params = new URLSearchParams({ hotelId: group.hotelId, roomType: group.roomType })
        return <tr key={params.toString()}>
          <td><strong>{group.roomType}</strong></td>
          <td>{hotelName(group.hotelId)}</td>
          <td>{group.rooms.length}</td>
          <td><div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link className="text-sm font-semibold text-[#1E3A5F] hover:underline" to={`/partner/rooms?view=all&${params}`}>Xem phòng</Link>
            {canAdd(group.hotelId) && <Button size="sm" variant="secondary" asChild>
              <Link to={`/partner/rooms/new?${params}`} aria-label={`Thêm phòng vào ${group.roomType}`}><Plus size={14} />Thêm phòng</Link>
            </Button>}
          </div></td>
        </tr>
      })}</tbody>
    </table>
  </Card>
}

export function RoomGroupProfile({ room, policy }: { room: ManagedRoom; policy?: RoomGuestPolicy }) {
  const facts = [
    ['Giá / đêm', roomPrice(room)],
    ['Diện tích', room.areaM2 != null ? roomArea(room.areaM2) : 'Chưa cập nhật'],
    ['Quy định khách', `${policy?.maxAdults ?? room.maxOccupancy} người lớn · ${policy?.maxChildren ?? room.maxOccupancy} trẻ em`],
  ]
  const amenities = room.amenities.map(item => item.name).join(' · ')

  return <section aria-label="Cấu hình kế thừa" className="grid min-w-0 gap-2 rounded-lg bg-slate-50 p-3" aria-live="polite">
    <div className="flex items-start gap-3">
      {room.imageUrl && <Picture label={room.roomType} src={apiAssetUrl(room.imageUrl)} className="h-14 w-20 shrink-0 rounded-md" />}
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">Cấu hình từ phòng {room.roomNumber}</h2>
        <p className="text-sm text-slate-600">Phòng mới dùng cấu hình, tiện nghi và ảnh của phòng mẫu.</p>
      </div>
    </div>
    <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
      {facts.map(([label, value]) => <div key={label}><dt className="text-slate-600">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
    </dl>
    {amenities && <p className="break-words text-sm text-slate-600">{amenities}</p>}
  </section>
}
