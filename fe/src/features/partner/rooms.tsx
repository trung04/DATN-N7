import { ManagementSearch, SearchButton } from '@/components/management-search'
import { useSearchFilters } from '@/lib/use-search-filters'
import { useRef, useState, type FormEvent } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { RoomImages } from '@/components/room-images'
import { RoomImageDraftPicker, type RoomImageDraft } from '@/components/room-image-draft'
import { HotelManagementLocked } from '@/components/hotel-management-locked'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, BedDouble, Hotel, Images, Plus, Save, Sparkles, Trash2, UsersRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { DialogList } from '@/components/ui/dialog-sections'
import { Card, EmptyState, ErrorState, Feedback, FormField, LoadingState, PageHeader, StatusBadge } from '@/components/common'
import { api } from '@/services/api/client'
import { loadHotelOptions } from '@/services/api/management-options'
import { Pagination } from '@/components/pagination'
import { usePagination } from '@/lib/use-pagination'
import { fetchAllPages, pageItems, readPage, readPageSize } from '@/lib/pagination'
import { errorMessage } from '@/lib/utils'
import { DomainError } from '@/lib/errors'
import { findRoomGuestPolicy } from '@/lib/room-occupancy'
import type { ManagedRoom, ManagedRoomInput, PartnerHotel, RoomOperationalStatus, RoomGuestPolicyInput } from '@/types/domain'
import { groupManagedRooms, parseRoomNumbers, roomBatchLimit, roomPrice, roomTypeKey, useManagedRoomsForGrouping } from './room-fields'
import { RoomGroupProfile, RoomGroupTable } from './room-group-details'
import { RoomTypePicker } from './room-type-picker'

const statusLabels: Record<RoomOperationalStatus, string> = {
  AVAILABLE: 'Đang kinh doanh', MAINTENANCE: 'Đang bảo trì', OUT_OF_SERVICE: 'Ngừng khai thác',
}
const statuses = Object.keys(statusLabels) as RoomOperationalStatus[]

function usePartnerHotels() {
  return useQuery({ queryKey: ['partner-hotels', 'room-picker'], queryFn: () => loadHotelOptions() })
}

export function PartnerOverviewPage() {
  const [params] = useSearchParams()
  const page = readPage(params)
  const size = readPageSize(params)
  const hotels = useQuery({ queryKey: ['partner-hotels', 'overview', page, size], queryFn: () => api.myHotels({ page, limit: size, sortBy: 'name', sortOrder: 'ASC' }) })
  const rooms = useQuery({ queryKey: ['partner-managed-rooms', 'overview'], queryFn: () => api.managedRoomPage({ page: 1, limit: 1 }) })
  const pending = useQuery({ queryKey: ['partner-hotels', 'pending-count'], queryFn: () => api.myHotels({ page: 1, limit: 1, status: 'PENDING_APPROVAL', sortBy: 'name', sortOrder: 'ASC' }) })
  const pagination = usePagination(hotels.data?.meta.total)
  if (hotels.isError) return <ErrorState message={errorMessage(hotels.error)} retry={() => { void hotels.refetch() }} />
  if (hotels.isPending || rooms.isPending) return <LoadingState />
  if (rooms.isError) return <ErrorState message={errorMessage(rooms.error)} retry={() => { void rooms.refetch() }} />
  return <div className="management-list"><PageHeader title="Tổng quan đối tác" description="Theo dõi khách sạn, phòng và tình trạng xét duyệt của bạn." />
    <div className="grid gap-4 sm:grid-cols-2"><Card className="p-5"><div className="flex items-center justify-between text-slate-500"><span>Khách sạn</span><Hotel size={20} /></div><p className="mt-4 text-3xl font-semibold text-[#1E3A5F]">{hotels.data.meta.total}</p></Card><Card className="p-5"><div className="flex items-center justify-between text-slate-500"><span>Phòng</span><BedDouble size={20} /></div><p className="mt-4 text-3xl font-semibold text-[#1E3A5F]">{rooms.data.meta.total}</p></Card></div>
    <Card className="management-results p-3"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Khách sạn của tôi</h2><p className="text-sm text-slate-500">Theo dõi duyệt và mở nhanh quản lý phòng.</p></div><Button asChild size="sm" variant="secondary"><Link to="/partner/hotels">Quản lý khách sạn</Link></Button></div>
      {hotels.data.data.length ? <div className="mt-4 divide-y divide-slate-100">{hotels.data.data.map(hotel => <div key={hotel.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-semibold">{hotel.name}</p><p className="text-sm text-slate-500">{hotel.address}{hotel.rejectionReason ? ` · Lý do: ${hotel.rejectionReason}` : ''}</p></div><div className="flex items-center gap-3"><StatusBadge status={hotel.status} /><Link className="text-sm font-semibold text-[#1E3A5F]" to={`/partner/hotels/${hotel.id}/edit`}>Chi tiết</Link></div></div>)}</div> : <p className="mt-4 text-sm text-slate-500">Chưa có hồ sơ khách sạn.</p>}
    </Card>
    <Pagination page={page} total={hotels.data.meta.total} onPageChange={pagination.setPage} size={pagination.size} onSizeChange={pagination.setSize} />
    {pending.isError && <ErrorState message={errorMessage(pending.error)} retry={() => { void pending.refetch() }} />}
    {(pending.data?.meta.total ?? 0) > 0 && <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Có {pending.data!.meta.total} hồ sơ đang chờ duyệt. Bạn có thể theo dõi trạng thái tại danh sách khách sạn.</p>}
  </div>
}

export function PartnerRoomsPage() {
  const [params, setParams] = useSearchParams()
  const selectedHotel = params.get('hotelId') ?? ''
  const showAll = params.get('view') !== 'groups'
  const selectedType = showAll ? params.get('roomType') ?? '' : ''
  const search = params.get('q')?.trim() ?? ''
  const { filters, changeFilters, applyFilters } = useSearchFilters(params, setParams, {
    hotelId: selectedHotel, roomType: selectedType, q: search,
  })
  const page = readPage(params)
  const size = readPageSize(params)
  const hotels = usePartnerHotels()
  const hotelOptions = hotels.data ?? []
  const namesByHotel = new Map(hotelOptions.map(hotel => [hotel.id, hotel.name]))
  const hotelName = (id: string) => namesByHotel.get(id) ?? 'Khách sạn'
  const rooms = useQuery({
    queryKey: ['partner-managed-rooms', 'list', selectedHotel, selectedType, search, page, size],
    enabled: Boolean(hotels.data) && showAll,
    queryFn: () => api.managedRoomPage({
      page, limit: size,
      ...(selectedHotel ? { hotelId: selectedHotel } : {}),
      ...(selectedType ? { roomType: selectedType } : {}),
      ...(search ? { search } : {}),
    }),
  })
  const groupedRooms = useManagedRoomsForGrouping(selectedHotel, Boolean(hotels.data) && !showAll)
  const keyword = roomTypeKey(search)
  const groups = groupManagedRooms(groupedRooms.data ?? []).filter(group =>
    !keyword || roomTypeKey(group.roomType).includes(keyword) || roomTypeKey(namesByHotel.get(group.hotelId) ?? '').includes(keyword),
  )
  const total = showAll ? rooms.data?.meta.total : groupedRooms.data ? groups.length : undefined
  const pagination = usePagination(total)
  const activeQuery = showAll ? rooms : groupedRooms
  if (hotels.isError) return <ErrorState message={errorMessage(hotels.error)} retry={() => { void hotels.refetch() }} />
  if (hotels.isPending || activeQuery.isPending) return <LoadingState />
  if (activeQuery.isError) return <ErrorState message={errorMessage(activeQuery.error)} retry={() => { void activeQuery.refetch() }} />
  const selected = hotelOptions.find(hotel => hotel.id === selectedHotel)
  const canAddForHotel = (hotelId: string) => hotelOptions.some(hotel => hotel.id === hotelId && hotel.status === 'ACTIVE')
  const canAddRoom = selectedHotel ? selected?.status === 'ACTIVE' : hotelOptions.some(hotel => hotel.status === 'ACTIVE')
  const addRoom = canAddRoom && <Button asChild><Link to={selectedHotel ? `/partner/rooms/new?hotelId=${selectedHotel}` : '/partner/rooms/new'}><Plus size={16} />Thêm phòng</Link></Button>
  const viewLink = (all: boolean) => {
    const next = new URLSearchParams(params)
    if (all) next.delete('view')
    else next.set('view', 'groups')
    next.delete('page')
    next.delete('roomType')
    return `/partner/rooms?${next}`
  }
  return <div className="management-list">
    <PageHeader title="Quản lý phòng" description="Tạo và cập nhật phòng theo khách sạn, giá và trạng thái khai thác." actions={addRoom} />
    <nav aria-label="Chế độ xem phòng" className="flex w-fit gap-1 rounded-lg bg-slate-100 p-1">
      {([[false, 'Theo loại phòng'], [true, 'Tất cả phòng']] as const).map(([all, label]) => <Link key={label}
        to={viewLink(all)} aria-current={showAll === all ? 'page' : undefined}
        className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 aria-[current=page]:bg-white aria-[current=page]:text-[#1E3A5F] aria-[current=page]:shadow-sm">{label}</Link>)}
    </nav>
    <form onSubmit={applyFilters} aria-label="Tìm kiếm phòng" className="management-filters grid max-w-4xl items-end gap-2 rounded-xl border border-slate-200 bg-white sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
      <FormField label="Khách sạn">
        <select value={filters.hotelId} onChange={event => changeFilters({ hotelId: event.target.value, roomType: '' })}>
          <option value="">Tất cả khách sạn</option>
          {hotelOptions.map(hotel => <option key={hotel.id} value={hotel.id}>{hotel.name}</option>)}
        </select>
      </FormField>
      <FormField label="Từ khóa">
        <ManagementSearch value={filters.q} maxLength={100} onChange={event => changeFilters({ q: event.target.value })}
          placeholder={showAll ? 'Tên khách sạn, loại phòng hoặc mã phòng' : 'Tên khách sạn hoặc loại phòng'} />
      </FormField>
      <SearchButton className="justify-self-start" />
    </form>
    {selectedType && <div className="flex items-center gap-3 text-sm"><strong>{selectedType}</strong>
      <Link to={viewLink(true)} className="font-medium text-[#1E3A5F] underline">Xem tất cả loại phòng</Link></div>}
    {!canAddRoom && <HotelManagementLocked hotel={selected ?? (hotelOptions.length === 1 ? hotelOptions[0] : undefined)} />}
    {!showAll && groups.length > 0 && <RoomGroupTable groups={pageItems(groups, page, size)} hotelName={hotelName} canAdd={canAddForHotel} />}
    {showAll && rooms.data?.data.length ? <Card className="table-scroll"><table><thead><tr><th>Phòng</th><th>Khách sạn</th><th>Giá / đêm</th><th>Tiện nghi</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{rooms.data.data.map(room => <tr key={room.id}>
      <td><strong>{room.roomNumber}</strong><span className="block text-xs text-slate-500">{room.roomType}</span></td><td>{hotelName(room.hotelId)}</td><td>{roomPrice(room)}</td><td>{room.amenities.map(item => item.name).join(', ') || '—'}</td><td><StatusBadge status={room.operationalStatus} /><span className="sr-only">{statusLabels[room.operationalStatus]}</span></td><td>{canAddForHotel(room.hotelId) ? <Link className="font-semibold text-[#1E3A5F] hover:underline" to={`/partner/rooms/${room.id}/edit`}>Chi tiết / sửa</Link> : <Link className="font-semibold text-[#1E3A5F] hover:underline" to={`/partner/hotels/${room.hotelId}/edit?step=review`}>Xem hồ sơ</Link>}</td>
    </tr>)}</tbody></table></Card> : null}
    {total === 0 && (search
      ? <EmptyState title={showAll ? 'Không tìm thấy phòng phù hợp' : 'Không tìm thấy loại phòng phù hợp'} />
      : canAddRoom && <EmptyState title="Chưa có phòng" description="Thêm phòng cho khách sạn để bắt đầu quản lý." action={addRoom} />)}
    <Pagination page={page} total={total ?? 0} onPageChange={pagination.setPage} size={pagination.size} onSizeChange={pagination.setSize} />
  </div>
}

type RoomForm = Omit<ManagedRoomInput, 'maxOccupancy'>
type RoomTypeChoice = { kind: 'existing'; key: string } | { kind: 'new' }
type RoomImageUpload = { roomIds: string[]; completed: number }

function initialRoom(room?: ManagedRoom, hotels: PartnerHotel[] = [], hotelId?: string): RoomForm {
  return {
    hotelId: room?.hotelId ?? hotelId ?? hotels.find(hotel => hotel.status === 'ACTIVE')?.id ?? '',
    roomNumber: room?.roomNumber ?? '', areaM2: room?.areaM2 ?? null,
    pricePerNight: room?.pricePerNight ?? 0, currency: room?.currency ?? 'VND',
    description: room?.description ?? '', operationalStatus: room?.operationalStatus ?? 'AVAILABLE',
    roomType: room?.roomType ?? '', amenityIds: room?.amenities.map(item => item.id) ?? [],
  }
}

export function PartnerRoomFormPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const hotels = usePartnerHotels()
  const room = useQuery({ queryKey: ['partner-managed-room', id], queryFn: () => api.managedRoom(id!), enabled: Boolean(id) })
  const [draft, setDraft] = useState<RoomForm | null>(null)
  const [typeChoice, setTypeChoice] = useState<RoomTypeChoice>()
  const [sampleId, setSampleId] = useState('')
  const [error, setError] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [section, setSection] = useState(params.get('section') === 'images' && id ? 'images' : 'room')
  const [guestPolicyDraft, setGuestPolicyDraft] = useState<RoomGuestPolicyInput | null>(null)
  const [imageDraft, setImageDraft] = useState<RoomImageDraft>({ pending: [] })
  const [imageUpload, setImageUpload] = useState<RoomImageUpload>()
  const [canReplaceImages, setCanReplaceImages] = useState(false)
  const uploadRequest = useRef<{ draft: RoomImageDraft; key: string } | undefined>(undefined)
  const fieldsLocked = busy || Boolean(imageUpload)
  const availableHotels = hotels.data ?? []
  const selectableHotels = availableHotels.filter(hotel => hotel.status === 'ACTIVE')
  const initialHotelId = room.data?.hotelId ?? (!id ? params.get('hotelId') || undefined : undefined)
  const initialHotel = availableHotels.find(hotel => hotel.id === initialHotelId)
  const defaultRoom = initialRoom(room.data, selectableHotels, initialHotelId)
  const form = draft ?? defaultRoom
  const canOperate = (!initialHotelId || initialHotel?.status === 'ACTIVE') && selectableHotels.some(hotel => hotel.id === form.hotelId)
  const hotelRooms = useManagedRoomsForGrouping(form.hotelId, !id && canOperate)
  const groups = groupManagedRooms(hotelRooms.data ?? [])
  const creatingType = !id && (Boolean(imageUpload) || typeChoice?.kind === 'new' || (hotelRooms.isSuccess && groups.length === 0))
  const requestedType = form.hotelId === defaultRoom.hotelId ? params.get('roomType') : null
  const selectedType = typeChoice?.kind === 'existing' ? typeChoice.key : roomTypeKey(requestedType ?? (groups.length === 1 ? groups[0]!.roomType : ''))
  const group = !id && !creatingType ? groups.find(candidate => roomTypeKey(candidate.roomType) === selectedType) : undefined
  const sampleRoom = group?.rooms.find(candidate => candidate.id === sampleId) ?? group?.rooms[0]
  const showConfiguration = Boolean(id) || creatingType
  const needsAmenities = canOperate && (id ? Boolean(room.data) : creatingType)
  const amenities = useQuery({ queryKey: ['amenity-options'], queryFn: () => fetchAllPages(page => api.amenities(page)), enabled: needsAmenities })
  const hotelAmenities = useQuery({ queryKey: ['partner-hotel-amenity-options', form.hotelId], queryFn: () => fetchAllPages(page => api.hotelAmenities(form.hotelId, page)), enabled: needsAmenities })
  const guestPolicies = useQuery({ queryKey: ['room-guest-policies', form.hotelId], queryFn: () => api.roomGuestPolicies(form.hotelId), enabled: canOperate && (!id || Boolean(room.data)) })
  const persistedPolicy = findRoomGuestPolicy({ hotelId: form.hotelId, name: form.roomType }, guestPolicies.data ?? [])
  const guestPolicy: RoomGuestPolicyInput = guestPolicyDraft ?? {
    hotelId: form.hotelId,
    roomType: form.roomType,
    maxAdults: persistedPolicy?.maxAdults ?? room.data?.maxOccupancy ?? 2,
    maxChildren: persistedPolicy?.maxChildren ?? room.data?.maxOccupancy ?? 2,
    adultAgeFrom: persistedPolicy?.adultAgeFrom ?? 12,
  }
  const update = <K extends keyof RoomForm>(key: K, value: RoomForm[K]) => {
    if (key === 'hotelId' || key === 'roomType') setGuestPolicyDraft(null)
    setDraft(current => ({ ...(current ?? form), [key]: value }))
  }
  const updateGuestPolicy = <K extends keyof RoomGuestPolicyInput>(key: K, value: RoomGuestPolicyInput[K]) => setGuestPolicyDraft(current => ({ ...(current ?? guestPolicy), [key]: value, hotelId: form.hotelId, roomType: form.roomType }))
  const changeHotel = (hotelId: string) => {
    setDraft({ ...form, hotelId, roomType: '', amenityIds: [] })
    setGuestPolicyDraft(null)
    setTypeChoice(undefined)
    setSampleId('')
    setImageDraft({ pending: [] })
    setSection('room')
    setError('')
  }
  const selectType = (next: RoomTypeChoice) => {
    setTypeChoice(next)
    setSampleId('')
    setSection('room')
    setError('')
  }

  if (hotels.isPending || (id && room.isPending)) return <LoadingState />
  if (hotels.isError) return <ErrorState message={errorMessage(hotels.error)} retry={() => { void hotels.refetch() }} />
  if (id && room.isError) return <ErrorState message={errorMessage(room.error)} retry={() => { void room.refetch() }} />
  if (id && !room.data) return <EmptyState title="Không tìm thấy phòng" />
  if (!canOperate) return <HotelManagementLocked hotel={initialHotel ?? availableHotels.find(hotel => hotel.id === form.hotelId) ?? (availableHotels.length === 1 ? availableHotels[0] : undefined)} />
  const formQuery = !id && !hotelRooms.isSuccess ? hotelRooms : guestPolicies
  const listPath = id ? '/partner/rooms' : `/partner/rooms?view=groups&hotelId=${form.hotelId}`
  const refreshRooms = () => queryClient.invalidateQueries({
    predicate: query => ['partner-managed-rooms', 'partner-managed-room', 'room-guest-policies', 'catalog'].includes(String(query.queryKey[0])),
  })

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || !canOperate || (!id && !creatingType && !sampleRoom)) return
    const invalidField = Array.from(event.currentTarget.elements).find((field): field is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
      (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) &&
      field.willValidate && !field.validity.valid,
    )
    if (invalidField) {
      setError('')
      const panel = invalidField.closest<HTMLElement>('[data-room-section]')
      if (panel?.dataset.roomSection) setSection(panel.dataset.roomSection)
      requestAnimationFrame(() => invalidField.reportValidity())
      return
    }
    const roomNumbers = id ? [] : parseRoomNumbers(form.roomNumber)
    if (!id && !imageUpload) {
      if (!roomNumbers.length || roomNumbers.length > roomBatchLimit || roomNumbers.some(number => number.length > 30)) {
        setSection('room')
        setError(`Nhập từ 1 đến ${roomBatchLimit} mã phòng. Mỗi mã tối đa 30 ký tự.`)
        return
      }
      const duplicates = roomNumbers.filter((number, index) => roomNumbers.indexOf(number) !== index)
      const used = new Set(hotelRooms.data?.map(item => item.roomNumber.trim().toUpperCase()))
      const taken = [...new Set([...duplicates, ...roomNumbers.filter(number => used.has(number))])]
      if (taken.length) {
        setSection('room')
        setError(`Mã phòng bị trùng: ${taken.join(', ')}.`)
        return
      }
      if (creatingType && !form.roomType.trim()) {
        setSection('room')
        setError('Nhập tên loại phòng mới.')
        return
      }
      if (creatingType && groups.some(candidate => roomTypeKey(candidate.roomType) === roomTypeKey(form.roomType))) {
        setSection('room')
        setError('Loại phòng đã có trong khách sạn. Hãy chọn loại đó trong danh sách.')
        return
      }
    }
    let upload = imageUpload
    setBusy(true); setError('')
    try {
      const files = creatingType ? imageDraft.pending.map(image => image.file) : []
      if (files.length && uploadRequest.current?.draft !== imageDraft) {
        uploadRequest.current = { draft: imageDraft, key: crypto.randomUUID() }
      }
      const { roomNumber, ...shared } = form
      const payload = { ...shared, description: form.description?.trim() || null }
      if (id) {
        await api.updateManagedRoom(id, { ...payload, roomNumber })
        await api.saveRoomGuestPolicy({ ...guestPolicy, hotelId: form.hotelId, roomType: form.roomType })
      } else if (sampleRoom) {
        await api.copyManagedRooms(sampleRoom.id, {
          hotelId: form.hotelId, roomNumbers, roomType: sampleRoom.roomType, operationalStatus: form.operationalStatus,
        })
      } else if (!upload) {
        const { maxAdults, maxChildren, adultAgeFrom } = guestPolicy
        const saved = await api.createManagedRoomBatch({ ...payload, roomNumbers, guestPolicy: { maxAdults, maxChildren, adultAgeFrom } })
        if (saved.length && files.length) {
          upload = { roomIds: saved.map(savedRoom => savedRoom.id), completed: 0 }
          setImageUpload(upload)
        }
      }
      if (upload && files.length && uploadRequest.current) {
        setSection('images')
        setCanReplaceImages(false)
        const primaryIndex = imageDraft.pending.findIndex(image => image.id === imageDraft.primaryId)
        const { key } = uploadRequest.current
        for (const roomId of upload.roomIds.slice(upload.completed)) {
          await api.uploadRoomImages(roomId, files, key, primaryIndex >= 0 ? primaryIndex : undefined)
          upload = { ...upload, completed: upload.completed + 1 }
          setImageUpload(upload)
        }
      }
      await refreshRooms()
      navigate(listPath)
    } catch (cause) {
      if (upload) {
        setCanReplaceImages(upload.completed === 0 && cause instanceof DomainError && cause.code === 'ROOM_IMAGE_INVALID')
        setError(`Đã tạo ${upload.roomIds.length} phòng. ${errorMessage(cause)}`)
        void refreshRooms()
      } else {
        setError(errorMessage(cause))
        if (!id && cause instanceof DomainError && [404, 409].includes(cause.status)) void hotelRooms.refetch()
      }
    }
    finally { setBusy(false) }
  }
  const remove = async () => {
    if (!id || !canOperate) return
    setBusy(true); setError('')
    try {
      await api.deleteManagedRoom(id)
      await queryClient.invalidateQueries({ queryKey: ['partner-managed-rooms'] })
      await queryClient.invalidateQueries({ queryKey: ['catalog'] })
      navigate(listPath)
    } catch (cause) { setError(errorMessage(cause)); setDeleteOpen(false) }
    finally { setBusy(false) }
  }
  const tabs = [
    { id: 'room', label: 'Thông tin', icon: BedDouble },
    { id: 'guests', label: 'Quy định khách', icon: UsersRound },
    { id: 'amenities', label: 'Tiện nghi', icon: Sparkles },
    { id: 'images', label: 'Ảnh phòng', icon: Images },
  ]
  const amenityOptions = [
    ...(amenities.data ?? []).map(item => ({ ...item, custom: false })),
    ...(hotelAmenities.data ?? []).map(item => ({ ...item, custom: true })),
  ]
  const panelClass = 'min-w-0 p-3 data-[state=inactive]:hidden sm:p-4'
  const title = room.data ? 'Sửa phòng ' + room.data.roomNumber : 'Thêm phòng'
  const roomCodes = <FormField label="Số / mã phòng" hint="Ngăn cách các mã bằng dấu phẩy hoặc xuống dòng.">
    <textarea required rows={2} maxLength={roomBatchLimit * 32} placeholder="Ví dụ 201, 202, 203" value={form.roomNumber}
      onChange={event => update('roomNumber', event.target.value)} />
  </FormField>
  const roomTypeName = <FormField label={!id && groups.length ? 'Tên loại phòng' : 'Loại phòng'}>
    <input required maxLength={60} value={form.roomType} onChange={event => update('roomType', event.target.value)} placeholder="Ví dụ Deluxe" />
  </FormField>
  const statusField = <FormField label="Trạng thái khai thác"><select value={form.operationalStatus}
    onChange={event => update('operationalStatus', event.target.value as RoomOperationalStatus)}>
    {statuses.map(status => <option key={status} value={status}>{statusLabels[status]}</option>)}
  </select></FormField>
  const saveLabel = imageUpload ? (imageDraft.pending.length ? 'Thử tải ảnh lại' : 'Hoàn tất')
    : id ? 'Lưu phòng' : group ? `Thêm phòng vào ${group.roomType}` : creatingType ? 'Tạo loại và thêm phòng' : 'Thêm phòng'
  const footer = <div className="rounded-b-xl border-t border-slate-200 bg-slate-50 px-2.5 py-2 sm:px-4 sm:py-2.5">
    {error && <div className="mb-2"><Feedback message={error} kind="error" /></div>}
    <div className="flex flex-wrap items-center gap-2">
      <Button type="submit" size="sm" disabled={busy || (!id && !creatingType && !sampleRoom)} className="h-auto min-h-8 whitespace-normal px-2.5 text-sm! sm:px-3">
        <Save size={15} className="hidden shrink-0 sm:block" />{busy ? (imageUpload ? 'Đang tải ảnh…' : 'Đang lưu…') : saveLabel}
      </Button>
      <Button asChild size="sm" variant="secondary" className="px-2.5 sm:px-3"><Link to={listPath}>{imageUpload ? 'Về danh sách' : 'Hủy'}</Link></Button>
      {id && <Button type="button" size="sm" variant="ghost" className="ml-auto whitespace-nowrap px-2.5 text-sm! text-red-700 hover:bg-red-50 sm:px-3" disabled={busy} onClick={() => setDeleteOpen(true)}><Trash2 size={15} className="hidden sm:block" />Xóa phòng</Button>}
    </div>
  </div>
  const templatePolicy = sampleRoom && findRoomGuestPolicy({ hotelId: form.hotelId, name: sampleRoom.roomType }, guestPolicies.data ?? [])
  const failedAmenities = amenities.isError ? amenities : hotelAmenities.isError ? hotelAmenities : undefined
  return <section className="room-editor min-w-0 max-w-4xl">
    <div className="flex min-h-6 flex-wrap items-center justify-between gap-1">
      <Link className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1E3A5F] hover:underline" to={listPath}><ArrowLeft size={15} />Danh sách phòng</Link>
      {room.data && <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${room.data.operationalStatus === 'AVAILABLE' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>{statusLabels[room.data.operationalStatus]}</span>}
    </div>
    <div className="mt-1.5" title={title}><PageHeader title={title} /></div>
    <Card>
      {!id && <div className="grid gap-3 border-b border-slate-200 p-3 sm:p-4">
        <div className="max-w-sm"><FormField label="Khách sạn"><select value={form.hotelId} disabled={fieldsLocked}
          onChange={event => changeHotel(event.target.value)}>
          {selectableHotels.map(hotel => <option key={hotel.id} value={hotel.id}>{hotel.name}</option>)}
        </select></FormField></div>
      </div>}
      {!imageUpload && formQuery.isError ? <ErrorState message={errorMessage(formQuery.error)} retry={() => { void formQuery.refetch() }} />
        : formQuery.isPending ? <LoadingState />
        : <Tabs.Root value={section} onValueChange={setSection}>
        <Tabs.List aria-label="Các phần thông tin phòng" className="grid grid-cols-4 gap-1 rounded-t-xl border-b border-slate-200 bg-slate-50 p-1.5 sm:p-2">
          {(showConfiguration ? tabs : tabs.slice(0, 1)).map(({ id: tabId, label, icon: Icon }) => <Tabs.Trigger key={tabId} value={tabId} disabled={busy}
            className="flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-md px-1 text-xs! font-medium leading-tight text-slate-600 hover:bg-white focus-visible:ring-2 focus-visible:ring-[#1E3A5F] data-[state=active]:bg-white data-[state=active]:font-semibold data-[state=active]:text-[#1E3A5F] data-[state=active]:shadow-sm sm:text-sm!">
            <Icon size={16} className="hidden shrink-0 sm:block" aria-hidden="true" />{label}
          </Tabs.Trigger>)}
        </Tabs.List>

        <form className="room-editor-form" noValidate onSubmit={save}>
          <Tabs.Content forceMount value="room" data-room-section="room" className={panelClass}>
            <fieldset disabled={fieldsLocked} className="grid min-w-0 grid-cols-2 gap-2.5 md:grid-cols-3 md:gap-x-4">
              {id && <FormField label="Khách sạn"><select required value={form.hotelId} onChange={event => update('hotelId', event.target.value)}>{selectableHotels.map(hotel => <option key={hotel.id} value={hotel.id}>{hotel.name}</option>)}</select></FormField>}
              {id ? roomTypeName : <div className="col-span-full grid min-w-0 gap-2 md:col-span-1">
                {groups.length > 0 && <RoomTypePicker key={form.hotelId} groups={groups} selected={group} creatingType={creatingType}
                  onSelect={candidate => selectType({ kind: 'existing', key: roomTypeKey(candidate.roomType) })}
                  onCreate={name => {
                    if (name) update('roomType', name)
                    selectType({ kind: 'new' })
                  }} />}
                {creatingType && roomTypeName}
              </div>}
              {id ? <FormField label="Số / mã phòng"><input required maxLength={30} value={form.roomNumber} onChange={event => update('roomNumber', event.target.value)} /></FormField>
                : <div className="col-span-2">{roomCodes}</div>}
              {showConfiguration && <>
                <FormField label="Diện tích (m²)"><input type="number" min="0.01" max="999999.99" step="0.01"
                  placeholder="Ví dụ 28.5" value={form.areaM2 ?? ''} onChange={event => update('areaM2', event.target.value === '' ? null : event.target.valueAsNumber)} /></FormField>
                <FormField label="Giá / đêm"><input required type="number" min="0" step="1000" value={form.pricePerNight} onChange={event => update('pricePerNight', Number(event.target.value))} /></FormField>
                <FormField label="Tiền tệ"><select value={form.currency} onChange={event => update('currency', event.target.value)}><option value="VND">VND</option><option value="USD">USD</option></select></FormField>
              </>}
              {statusField}
              {sampleRoom && group && <div className="col-span-full grid min-w-0 gap-2">
                <RoomGroupProfile room={sampleRoom} policy={templatePolicy} />
                {group.rooms.length > 1 && <details className="max-w-sm">
                  <summary className="cursor-pointer text-sm font-medium text-[#1E3A5F]">Chọn phòng mẫu khác</summary>
                  <FormField label="Phòng mẫu"><select value={sampleRoom.id} onChange={event => setSampleId(event.target.value)}>
                    {group.rooms.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.roomNumber} · {roomPrice(candidate)}</option>)}
                  </select></FormField>
                </details>}
              </div>}
            </fieldset>
          </Tabs.Content>

          {showConfiguration && <>
          <Tabs.Content forceMount value="guests" data-room-section="guests" className={panelClass}>
            <p className="mb-2.5 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
              Quy định áp dụng cho mỗi phòng cùng loại. Khách từ mốc tuổi đã nhập được tính vào số người lớn.
            </p>
            <fieldset disabled={fieldsLocked} className="grid min-w-0 grid-cols-2 gap-2.5 md:grid-cols-3 md:gap-x-4">
              <FormField label="Số người lớn tối đa"><input required type="number" min="1" max="100" value={guestPolicy.maxAdults} onChange={event => updateGuestPolicy('maxAdults', Number(event.target.value))} /></FormField>
              <FormField label="Số trẻ em tối đa"><input required type="number" min="0" max="100" value={guestPolicy.maxChildren} onChange={event => updateGuestPolicy('maxChildren', Number(event.target.value))} /></FormField>
              <FormField label="Tính là người lớn từ tuổi"><input required type="number" min="2" max="18" value={guestPolicy.adultAgeFrom} onChange={event => updateGuestPolicy('adultAgeFrom', Number(event.target.value))} /></FormField>
            </fieldset>
          </Tabs.Content>

          <Tabs.Content forceMount value="amenities" data-room-section="amenities" className={panelClass}>
            <fieldset disabled={fieldsLocked} className="grid min-w-0 gap-2.5">
              <FormField label="Mô tả"><textarea rows={2} maxLength={5000} value={form.description ?? ''} onChange={event => update('description', event.target.value)} /></FormField>
              <div className="grid min-w-0 gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <p className="text-sm font-semibold">Đã chọn {form.amenityIds.length} tiện nghi</p>
                  <Link className="text-xs font-semibold text-[#1E3A5F] hover:underline" to="/partner/amenities">Quản lý tiện nghi</Link>
                </div>
                {failedAmenities ? <ErrorState message={errorMessage(failedAmenities.error)} retry={() => { void failedAmenities.refetch() }} />
                  : amenities.isPending || hotelAmenities.isPending ? <LoadingState />
                  : amenityOptions.length ? <DialogList key={form.hotelId} label="Phân trang tiện nghi phòng" pageSize={3}
                  items={amenityOptions.map(item => <li key={item.id}>
                    <label className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md py-1.5 text-sm hover:bg-slate-50">
                      <input type="checkbox" className="m-0! h-4! w-4! min-h-0! shrink-0 accent-[#1E3A5F]" checked={form.amenityIds.includes(item.id)}
                        onChange={event => update('amenityIds', event.target.checked ? [...form.amenityIds, item.id] : form.amenityIds.filter(value => value !== item.id))} />
                      <span className="min-w-0 truncate" title={item.name}>{item.name}</span>
                      {item.custom && <span className="shrink-0 text-xs text-slate-500">Riêng khách sạn</span>}
                    </label>
                  </li>)} /> : <p className="text-sm text-slate-500">Chưa có tiện nghi trong danh mục.</p>}
              </div>
            </fieldset>
          </Tabs.Content>

          <Tabs.Content forceMount value="images" className={panelClass}>
            {room.data ? <RoomImages roomId={room.data.id} locked={false} />
              : <>
                <p className="mb-2 text-sm text-slate-600" role={imageUpload ? 'status' : undefined}>
                  {imageUpload
                    ? `Đã tải ảnh cho ${imageUpload.completed}/${imageUpload.roomIds.length} phòng.`
                    : 'Ảnh đã chọn sẽ được lưu cho từng phòng mới.'}
                </p>
                <RoomImageDraftPicker draft={imageDraft} onChange={setImageDraft} disabled={busy || Boolean(imageUpload && !canReplaceImages)} />
              </>}
          </Tabs.Content>
          </>}

          {footer}
        </form>
      </Tabs.Root>}
    </Card>

    <Dialog open={deleteOpen} onOpenChange={open => { if (!busy) setDeleteOpen(open) }}>
      <DialogContent title="Xóa phòng?" description={'Phòng ' + room.data?.roomNumber + ' sẽ bị xóa khỏi khách sạn.'}>
        <p className="text-sm text-slate-600">Các phòng đã có giao dịch có thể không xóa được.</p>
        <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" disabled={busy} onClick={() => setDeleteOpen(false)}>Hủy</Button><Button variant="danger" disabled={busy} onClick={() => { void remove() }}>Xác nhận xóa</Button></div>
      </DialogContent>
    </Dialog>
  </section>
}
