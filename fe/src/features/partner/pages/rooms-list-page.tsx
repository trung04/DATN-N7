import { Link, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Card, EmptyState, ErrorState, FormField, LoadingState, PageHeader, StatusBadge } from '@/components/common'
import { HotelManagementLocked } from '@/components/hotel-management-locked'
import { ManagementSearch, SearchButton } from '@/components/management-search'
import { Pagination } from '@/components/pagination'
import { Button } from '@/components/ui/button'
import { pageItems, readPage, readPageSize } from '@/lib/pagination'
import { usePagination } from '@/lib/use-pagination'
import { useSearchFilters } from '@/lib/use-search-filters'
import { errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { loadHotelOptions } from '@/services/api/management-options'
import { queryKeys } from '@/services/query-keys'
import type { RoomOperationalStatus } from '@/types/domain'
import { groupManagedRooms, roomPrice, roomTypeKey, useManagedRoomsForGrouping } from '../room-fields'
import { RoomGroupTable } from '../room-group-details'

const statusLabels: Record<RoomOperationalStatus, string> = {
  AVAILABLE: 'Đang kinh doanh',
  MAINTENANCE: 'Đang bảo trì',
  OUT_OF_SERVICE: 'Ngừng khai thác',
}

export function PartnerRoomsPage() {
  const [params, setParams] = useSearchParams()
  const selectedHotel = params.get('hotelId') ?? ''
  const isAllRoomsView = params.get('view') !== 'groups'
  const selectedType = isAllRoomsView ? params.get('roomType') ?? '' : ''
  const search = params.get('q')?.trim() ?? ''
  const { filters, changeFilters, applyFilters } = useSearchFilters(params, setParams, {
    hotelId: selectedHotel,
    roomType: selectedType,
    q: search,
  })
  const page = readPage(params)
  const size = readPageSize(params)
  const hotels = useQuery({ queryKey: queryKeys.partner.hotelsRoomPicker, queryFn: () => loadHotelOptions() })
  const hotelOptions = hotels.data ?? []
  const namesByHotel = new Map(hotelOptions.map(hotel => [hotel.id, hotel.name]))
  const hotelName = (id: string) => namesByHotel.get(id) ?? 'Khách sạn'

  const rooms = useQuery({
    queryKey: queryKeys.partner.roomsList(selectedHotel, selectedType, search, page, size),
    enabled: Boolean(hotels.data) && isAllRoomsView,
    queryFn: () => api.managedRoomPage({
      page,
      limit: size,
      ...(selectedHotel ? { hotelId: selectedHotel } : {}),
      ...(selectedType ? { roomType: selectedType } : {}),
      ...(search ? { search } : {}),
    }),
  })
  const groupedRooms = useManagedRoomsForGrouping(selectedHotel, Boolean(hotels.data) && !isAllRoomsView)
  const keyword = roomTypeKey(search)
  const groups = groupManagedRooms(groupedRooms.data ?? []).filter(group =>
    !keyword
    || roomTypeKey(group.roomType).includes(keyword)
    || roomTypeKey(namesByHotel.get(group.hotelId) ?? '').includes(keyword),
  )
  const total = isAllRoomsView ? rooms.data?.meta.total : groupedRooms.data ? groups.length : undefined
  const pagination = usePagination(total)
  const activeQuery = isAllRoomsView ? rooms : groupedRooms

  if (hotels.isError) return <ErrorState message={errorMessage(hotels.error)} retry={() => { void hotels.refetch() }} />
  if (hotels.isPending || activeQuery.isPending) return <LoadingState />
  if (activeQuery.isError) return <ErrorState message={errorMessage(activeQuery.error)} retry={() => { void activeQuery.refetch() }} />

  const selected = hotelOptions.find(hotel => hotel.id === selectedHotel)
  const canAddForHotel = (hotelId: string) => hotelOptions.some(hotel => hotel.id === hotelId && hotel.status === 'ACTIVE')
  const canAddRoom = selectedHotel ? selected?.status === 'ACTIVE' : hotelOptions.some(hotel => hotel.status === 'ACTIVE')
  const addRoom = canAddRoom && (
    <Button asChild>
      <Link to={selectedHotel ? `/partner/rooms/new?hotelId=${selectedHotel}` : '/partner/rooms/new'}>
        <Plus size={16} />
        Thêm phòng
      </Link>
    </Button>
  )
  const buildViewLink = (showAll: boolean) => {
    const next = new URLSearchParams(params)
    if (showAll) next.delete('view')
    else next.set('view', 'groups')
    next.delete('page')
    next.delete('roomType')
    return `/partner/rooms?${next}`
  }

  return (
    <div className="management-list">
      <PageHeader
        title="Quản lý phòng"
        description="Tạo và cập nhật phòng theo khách sạn, giá và trạng thái khai thác."
        actions={addRoom}
      />
      <nav aria-label="Chế độ xem phòng" className="flex w-fit gap-1 rounded-lg bg-slate-100 p-1">
        {([[false, 'Theo loại phòng'], [true, 'Tất cả phòng']] as const).map(([showAll, label]) => (
          <Link
            key={label}
            to={buildViewLink(showAll)}
            aria-current={isAllRoomsView === showAll ? 'page' : undefined}
            className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 aria-[current=page]:bg-white aria-[current=page]:text-[#1E3A5F] aria-[current=page]:shadow-sm"
          >
            {label}
          </Link>
        ))}
      </nav>
      <form
        onSubmit={applyFilters}
        aria-label="Tìm kiếm phòng"
        className="management-filters grid max-w-4xl items-end gap-2 rounded-xl border border-slate-200 bg-white sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]"
      >
        <FormField label="Khách sạn">
          <select value={filters.hotelId} onChange={event => changeFilters({ hotelId: event.target.value, roomType: '' })}>
            <option value="">Tất cả khách sạn</option>
            {hotelOptions.map(hotel => (
              <option key={hotel.id} value={hotel.id}>{hotel.name}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Từ khóa">
          <ManagementSearch
            value={filters.q}
            maxLength={100}
            onChange={event => changeFilters({ q: event.target.value })}
            placeholder={isAllRoomsView ? 'Tên khách sạn, loại phòng hoặc mã phòng' : 'Tên khách sạn hoặc loại phòng'}
          />
        </FormField>
        <SearchButton className="justify-self-start" />
      </form>
      {selectedType && (
        <div className="flex items-center gap-3 text-sm">
          <strong>{selectedType}</strong>
          <Link to={buildViewLink(true)} className="font-medium text-[#1E3A5F] underline">Xem tất cả loại phòng</Link>
        </div>
      )}
      {!canAddRoom && (
        <HotelManagementLocked hotel={selected ?? (hotelOptions.length === 1 ? hotelOptions[0] : undefined)} />
      )}
      {!isAllRoomsView && groups.length > 0 && (
        <RoomGroupTable groups={pageItems(groups, page, size)} hotelName={hotelName} canAdd={canAddForHotel} />
      )}
      {isAllRoomsView && rooms.data?.data.length ? (
        <Card className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Phòng</th>
                <th>Khách sạn</th>
                <th>Giá / đêm</th>
                <th>Tiện nghi</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rooms.data.data.map(room => (
                <tr key={room.id}>
                  <td>
                    <strong>{room.roomNumber}</strong>
                    <span className="block text-xs text-slate-500">{room.roomType}</span>
                  </td>
                  <td>{hotelName(room.hotelId)}</td>
                  <td>{roomPrice(room)}</td>
                  <td>{room.amenities.map(item => item.name).join(', ') || '—'}</td>
                  <td>
                    <StatusBadge status={room.operationalStatus} />
                    <span className="sr-only">{statusLabels[room.operationalStatus]}</span>
                  </td>
                  <td>
                    {canAddForHotel(room.hotelId) ? (
                      <Link className="font-semibold text-[#1E3A5F] hover:underline" to={`/partner/rooms/${room.id}/edit`}>
                        Chi tiết / sửa
                      </Link>
                    ) : (
                      <Link className="font-semibold text-[#1E3A5F] hover:underline" to={`/partner/hotels/${room.hotelId}/edit?step=review`}>
                        Xem hồ sơ
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
      {total === 0 && (
        search
          ? <EmptyState title={isAllRoomsView ? 'Không tìm thấy phòng phù hợp' : 'Không tìm thấy loại phòng phù hợp'} />
          : canAddRoom && <EmptyState title="Chưa có phòng" description="Thêm phòng cho khách sạn để bắt đầu quản lý." action={addRoom} />
      )}
      <Pagination
        page={page}
        total={total ?? 0}
        onPageChange={pagination.setPage}
        size={pagination.size}
        onSizeChange={pagination.setSize}
      />
    </div>
  )
}
