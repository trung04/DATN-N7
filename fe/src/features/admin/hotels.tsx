import { PaginatedList } from '@/components/paginated-list'
import { ManagementSearch, SearchButton } from '@/components/management-search'
import { useSearchFilters } from '@/lib/use-search-filters'
import { readPage, readPageSize } from '@/lib/pagination'
import { usePagination } from '@/lib/use-pagination'
import { HotelDocumentImages } from '@/components/hotel-document-images'
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, EmptyState, ErrorState, Feedback, FormField, LoadingState, PageHeader, StatusBadge } from '@/components/common'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { HotelImages } from '@/components/hotel-images'
import { BackLink } from '@/components/shared/back-link'
import { DataTable, type DataTableColumn } from '@/components/shared/data-table'
import { DescriptionList } from '@/components/shared/description-list'
import { SortControl } from '@/components/shared/sort-control'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { dateTime, day, errorMessage } from '@/lib/utils'
import type { AdminHotelReviewAction, AdminHotelReviewCommand, PartnerHotel, PartnerHotelQuery, PartnerHotelStatus } from '@/types/domain'

const statusLabel: Partial<Record<PartnerHotelStatus, string>> = {
  PENDING_APPROVAL: 'Chờ duyệt', ACTIVE: 'Đang hoạt động',
  REJECTED: 'Bị từ chối', INACTIVE: 'Ngừng hoạt động', SUSPENDED: 'Tạm đình chỉ',
}
const actionLabel: Record<AdminHotelReviewAction, string> = {
  SUBMITTED: 'Đã gửi xét duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối',
  SUSPENDED: 'Tạm đình chỉ', REACTIVATED: 'Đã kích hoạt lại', DEACTIVATED: 'Chủ khách sạn đã ngừng hoạt động',
}
const sortFields: PartnerHotelQuery['sortBy'][] = ['createdAt', 'name', 'status']
const sortOptions: Array<{ value: PartnerHotelQuery['sortBy']; label: string }> = [
  { value: 'createdAt', label: 'Ngày tạo' },
  { value: 'name', label: 'Tên khách sạn' },
  { value: 'status', label: 'Trạng thái' },
]
const hotelColumns: DataTableColumn<PartnerHotel>[] = [
  {
    key: 'name',
    header: 'Khách sạn',
    cellClassName: 'font-semibold',
    render: hotel => (
      <>
        {hotel.name}
        <span className="block text-xs font-normal text-slate-500">MST: {hotel.taxCode}</span>
      </>
    ),
  },
  {
    key: 'owner',
    header: 'Chủ khách sạn',
    render: hotel => {
      if (!hotel.owner) return <span className="text-slate-500">{hotel.ownerUserId}</span>
      return (
        <>
          <span className="font-medium text-slate-900">{hotel.owner.name}</span>
          {hotel.owner.email && <span className="block text-xs font-normal text-slate-500">{hotel.owner.email}</span>}
        </>
      )
    },
  },
  { key: 'address', header: 'Địa chỉ', render: hotel => hotel.address },
  {
    key: 'status',
    header: 'Trạng thái',
    render: hotel => (
      <>
        <StatusBadge status={hotel.status} />
        <span className="sr-only">{statusLabel[hotel.status]}</span>
      </>
    ),
  },
  { key: 'submittedAt', header: 'Ngày gửi', render: hotel => (hotel.submittedAt ? day(hotel.submittedAt) : '—') },
  {
    key: 'actions',
    header: 'Thao tác',
    render: hotel => <Button asChild size="sm" variant="secondary"><Link to={`/admin/hotels/${hotel.id}`}>Xem hồ sơ</Link></Button>,
  },
]
const commands: Record<AdminHotelReviewCommand, { label: string; variant: 'default' | 'secondary' | 'danger'; reasonRequired: boolean }> = {
  APPROVE: { label: 'Duyệt khách sạn', variant: 'default', reasonRequired: false },
  REJECT: { label: 'Từ chối hồ sơ', variant: 'danger', reasonRequired: true },
  SUSPEND: { label: 'Tạm đình chỉ', variant: 'danger', reasonRequired: true },
  REACTIVATE: { label: 'Kích hoạt lại', variant: 'default', reasonRequired: false },
}

function readQuery(params: URLSearchParams): PartnerHotelQuery {
  const status = params.get('status') as PartnerHotelStatus | null
  const sortBy = params.get('sortBy') as PartnerHotelQuery['sortBy'] | null
  const query: PartnerHotelQuery = {
    page: readPage(params), limit: readPageSize(params),
    sortBy: sortFields.includes(sortBy as PartnerHotelQuery['sortBy']) ? sortBy as PartnerHotelQuery['sortBy'] : 'createdAt',
    sortOrder: params.get('sortOrder') === 'ASC' ? 'ASC' : 'DESC',
  }
  const search = params.get('q')?.trim()
  if (search) query.search = search
  if (status && Object.hasOwn(statusLabel, status)) query.status = status
  return query
}

export function AdminHotelsPage() {
  const [params, setParams] = useSearchParams()
  const query = useMemo(() => readQuery(params), [params])
  const { filters, changeFilters, applyFilters } = useSearchFilters(params, setParams, {
    q: query.search ?? '', status: query.status ?? '', sortBy: query.sortBy, sortOrder: query.sortOrder,
  })
  const hotels = useQuery({ queryKey: queryKeys.admin.hotels(query), queryFn: () => api.adminHotels(query), placeholderData: keepPreviousData })
  const data = hotels.data
  const pagination = usePagination(hotels.isPlaceholderData ? undefined : data?.meta.total)
  if (hotels.isPending) return <LoadingState />
  if (hotels.isError) return <ErrorState message={errorMessage(hotels.error)} retry={() => { void hotels.refetch() }} />
  return <div className="management-list">
    <PageHeader title="Duyệt khách sạn" description="Xem hồ sơ do chủ khách sạn gửi, kiểm tra giấy tờ và cập nhật trạng thái xét duyệt." />
    <form aria-label="Tìm kiếm hồ sơ khách sạn" onSubmit={applyFilters} className="management-filters grid items-end gap-2 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1.2fr_auto]">
      <FormField label="Tên, mã số thuế hoặc địa chỉ"><ManagementSearch value={filters.q} onChange={event => changeFilters({ q: event.target.value })} placeholder="Tìm khách sạn" /></FormField>
      <FormField label="Trạng thái"><select value={filters.status} onChange={event => changeFilters({ status: event.target.value as typeof filters.status })}><option value="">Tất cả trạng thái</option>{Object.entries(statusLabel).map(([status, label]) => <option key={status} value={status}>{label}</option>)}</select></FormField>
      <SortControl
        options={sortOptions}
        sortBy={filters.sortBy}
        sortOrder={filters.sortOrder}
        onSortByChange={sortBy => changeFilters({ sortBy })}
        onSortOrderToggle={() => changeFilters({ sortOrder: filters.sortOrder === 'DESC' ? 'ASC' : 'DESC' })}
      />
      <SearchButton />
    </form>
    <DataTable
      columns={hotelColumns}
      rows={data?.data ?? []}
      rowKey={hotel => hotel.id}
      emptyTitle="Không có khách sạn phù hợp"
      emptyDescription="Thử thay đổi tìm kiếm hoặc bộ lọc trạng thái."
      pagination={data ? { page: query.page, total: data.meta.total, size: pagination.size, onPageChange: pagination.setPage, onSizeChange: pagination.setSize } : undefined}
    />
  </div>
}

export function AdminHotelDetailPage() {
  const { id = '' } = useParams()
  const queryClient = useQueryClient()
  const hotelQuery = useQuery({ queryKey: queryKeys.admin.hotel(id), queryFn: () => api.adminHotel(id), enabled: Boolean(id) })
  const historyQuery = useQuery({ queryKey: queryKeys.admin.hotelHistory(id), queryFn: () => api.adminHotelReviewHistory(id), enabled: Boolean(id) })
  const [command, setCommand] = useState<AdminHotelReviewCommand | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const hotel = hotelQuery.data
  const actions = hotel ? availableActions(hotel) : []
  const selected = command ? commands[command] : null

  const openAction = (next: AdminHotelReviewCommand) => { setCommand(next); setReason(''); setError(''); setMessage('') }
  const closeDialog = (open: boolean) => { if (!open && !saving) setCommand(null) }
  const review = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!command || !hotel) return
    if (selected?.reasonRequired && !reason.trim()) { setError('Nhập lý do để tiếp tục.'); return }
    setSaving(true); setError('')
    try {
      await api.reviewHotel(hotel.id, command, reason.trim() || undefined)
      setMessage('Đã cập nhật trạng thái xét duyệt.')
      setCommand(null)
      await Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.admin.hotelsAll }), queryClient.invalidateQueries({ queryKey: queryKeys.admin.hotel(id) }), queryClient.invalidateQueries({ queryKey: queryKeys.admin.hotelHistory(id) })])
    } catch (cause) { setError(errorMessage(cause)) }
    finally { setSaving(false) }
  }

  if (hotelQuery.isPending) return <LoadingState />
  if (hotelQuery.isError) return <ErrorState message={errorMessage(hotelQuery.error)} retry={() => { void hotelQuery.refetch() }} />
  if (!hotel) return <EmptyState title="Không tìm thấy khách sạn" />
  const businessLicense = hotel.documents.find(document => document.documentType === 'BUSINESS_LICENSE')
  const licenseExpired = Boolean(businessLicense?.expiresAt && businessLicense.expiresAt < new Date().toISOString().slice(0, 10))

  return <div>
    <BackLink to="/admin/hotels">Danh sách khách sạn</BackLink>
    <div className="mt-5"><PageHeader title={hotel.name} description={`${hotel.legalName} · MST ${hotel.taxCode}`} actions={<StatusBadge status={hotel.status} />} /></div>
    {message && <div className="mb-4"><Feedback message={message} /></div>}
    {hotel.rejectionReason && <p className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><strong>Lý do từ chối gần nhất:</strong> {hotel.rejectionReason}</p>}

    <div className="mb-5"><HotelImages key={hotel.id} hotel={hotel} /></div>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="grid gap-5"><Card className="p-6"><h2 className="text-lg font-semibold">Thông tin khách sạn</h2><DescriptionList className="mt-4" items={[
        { label: 'Tên hiển thị', value: hotel.name },
        { label: 'Tên pháp lý', value: hotel.legalName },
        { label: 'Mã số thuế', value: hotel.taxCode },
        {
          label: 'Chủ khách sạn',
          value: hotel.owner
            ? `${hotel.owner.name}${hotel.owner.email ? ` (${hotel.owner.email})` : ''}`
            : hotel.ownerUserId,
        },
        { label: 'Địa chỉ thư điện tử liên hệ', value: hotel.email },
        { label: 'Điện thoại', value: hotel.phoneNumber },
        { label: 'Địa chỉ', value: hotel.address },
        { label: 'Hạng sao', value: hotel.starRating ? `${hotel.starRating} sao` : 'Chưa xếp hạng' },
        { label: 'Giờ nhận phòng', value: hotel.checkInTime.slice(0, 5) },
        { label: 'Giờ trả phòng', value: hotel.checkOutTime.slice(0, 5) },
        { label: 'Ngày gửi xét duyệt', value: hotel.submittedAt ? day(hotel.submittedAt) : '—' },
        { label: 'Ngày cập nhật xét duyệt', value: hotel.reviewedAt ? day(hotel.reviewedAt) : 'Chưa có' },
      ]} />{hotel.description && <div className="mt-5 border-t border-slate-100 pt-4"><h3 className="text-sm font-semibold">Mô tả</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{hotel.description}</p></div>}</Card>

      <Card className="p-6"><h2 className="text-lg font-semibold">Giấy tờ pháp lý</h2>{businessLicense && <p className={`mt-3 rounded-lg p-3 text-sm ${licenseExpired ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-800'}`}>{licenseExpired ? 'Giấy phép kinh doanh đã hết hạn.' : 'Đã có giấy phép kinh doanh còn hiệu lực.'}</p>}{hotel.documents.length ? <PaginatedList key={hotel.id} items={hotel.documents} label="Phân trang giấy tờ pháp lý">{visible => <div className="mt-4 grid gap-3">{visible.map(document => <div key={document.id} className="rounded-lg border border-slate-200 p-4"><p className="font-semibold">{documentTypeLabel(document.documentType)} · {document.documentNumber}</p><HotelDocumentImages document={document} /><p className="mt-2 text-xs text-slate-500">Cấp: {document.issuedAt ? day(document.issuedAt) : '—'} · Hết hạn: {document.expiresAt ? day(document.expiresAt) : 'Không thời hạn'}</p></div>)}</div>}</PaginatedList> : <p className="mt-3 text-sm text-slate-500">Chưa có giấy tờ.</p>}</Card></div>

      <div className="grid gap-5"><Card className="p-6"><h2 className="text-lg font-semibold">Xử lý hồ sơ</h2><p className="mt-2 text-sm text-slate-500">Thao tác khả dụng phụ thuộc trạng thái hiện tại.</p><div className="mt-4 grid gap-2">{actions.length ? actions.map(action => <Button key={action} variant={commands[action].variant} onClick={() => openAction(action)}>{commands[action].label}</Button>) : <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">Không có thao tác xét duyệt cho trạng thái này.</p>}</div></Card>

      <Card className="p-6"><div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Lịch sử xét duyệt</h2>{historyQuery.isFetching && <span className="text-xs text-slate-500">Đang tải…</span>}</div>{historyQuery.isError ? <div className="mt-3"><ErrorState message={errorMessage(historyQuery.error)} retry={() => { void historyQuery.refetch() }} /></div> : historyQuery.isPending ? <LoadingState /> : historyQuery.data?.length ? <PaginatedList key={hotel.id} items={historyQuery.data} label="Phân trang lịch sử xét duyệt">{visible => <ol className="mt-4 grid gap-4">{visible.map(item => <li key={item.id} className="border-l-2 border-[#CBD5E1] pl-4"><p className="font-semibold">{actionLabel[item.action]}</p><p className="mt-1 text-xs text-slate-500">{dateTime(item.createdAt)}</p>{item.reason && <p className="mt-2 text-sm text-slate-600">{item.reason}</p>}<p className="mt-1 text-xs text-slate-400">Người xử lý: {item.actorUserId}</p></li>)}</ol>}</PaginatedList> : <p className="mt-3 text-sm text-slate-500">Chưa có lịch sử xét duyệt.</p>}</Card></div>
    </div>

    <Dialog open={Boolean(command)} onOpenChange={closeDialog}><DialogContent title={selected?.label ?? 'Xử lý hồ sơ'} description={`Khách sạn: ${hotel.name}`}><form className="grid gap-4" onSubmit={review}>{selected?.reasonRequired && <FormField label="Lý do" error={error}><textarea required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} placeholder="Nhập lý do để lưu vào lịch sử xét duyệt." /></FormField>}{!selected?.reasonRequired && <p className="text-sm text-slate-600">Xác nhận cập nhật trạng thái khách sạn?</p>}{error && !selected?.reasonRequired && <Feedback message={error} kind="error" />}<div className="flex justify-end gap-2"><Button type="button" variant="secondary" disabled={saving} onClick={() => closeDialog(false)}>Hủy</Button><Button disabled={saving}>{saving ? 'Đang xử lý...' : 'Xác nhận'}</Button></div></form></DialogContent></Dialog>
  </div>
}

function availableActions(hotel: PartnerHotel): AdminHotelReviewCommand[] {
  if (hotel.status === 'PENDING_APPROVAL') return ['APPROVE', 'REJECT']
  if (hotel.status === 'ACTIVE') return ['SUSPEND']
  if (hotel.status === 'SUSPENDED') return ['REACTIVATE']
  return []
}
function documentTypeLabel(type: string): string {
  return ({ BUSINESS_LICENSE: 'Giấy phép kinh doanh', HOTEL_LICENSE: 'Giấy phép khách sạn', OWNERSHIP_DOCUMENT: 'Giấy tờ sở hữu', TAX_DOCUMENT: 'Chứng từ thuế', OTHER: 'Khác' } as Record<string, string>)[type] ?? type
}
