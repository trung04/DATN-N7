import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { BedDouble, Hotel } from 'lucide-react'
import { Card, ErrorState, LoadingState, PageHeader, StatusBadge } from '@/components/common'
import { Pagination } from '@/components/pagination'
import { MetricCard } from '@/components/shared/metric-card'
import { Button } from '@/components/ui/button'
import { readPage, readPageSize } from '@/lib/pagination'
import { usePagination } from '@/lib/use-pagination'
import { errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'

export function PartnerOverviewPage() {
  const [params] = useSearchParams()
  const page = readPage(params)
  const size = readPageSize(params)
  const hotels = useQuery({
    queryKey: queryKeys.partner.hotelsOverview(page, size),
    queryFn: () => api.myHotels({ page, limit: size, sortBy: 'name', sortOrder: 'ASC' }),
  })
  const rooms = useQuery({
    queryKey: queryKeys.partner.roomsOverview,
    queryFn: () => api.managedRoomPage({ page: 1, limit: 1 }),
  })
  const pending = useQuery({
    queryKey: queryKeys.partner.hotelsPendingCount,
    queryFn: () => api.myHotels({ page: 1, limit: 1, status: 'PENDING_APPROVAL', sortBy: 'name', sortOrder: 'ASC' }),
  })
  const pagination = usePagination(hotels.data?.meta.total)

  if (hotels.isError) return <ErrorState message={errorMessage(hotels.error)} retry={() => { void hotels.refetch() }} />
  if (hotels.isPending || rooms.isPending) return <LoadingState />
  if (rooms.isError) return <ErrorState message={errorMessage(rooms.error)} retry={() => { void rooms.refetch() }} />

  return (
    <div className="management-list">
      <PageHeader title="Tổng quan đối tác" description="Theo dõi khách sạn, phòng và tình trạng xét duyệt của bạn." />
      <div className="grid gap-4 sm:grid-cols-2">
        <MetricCard label="Khách sạn" value={hotels.data.meta.total} icon={<Hotel size={20} />} href="/partner/hotels" />
        <MetricCard label="Phòng" value={rooms.data.meta.total} icon={<BedDouble size={20} />} href="/partner/rooms" />
      </div>
      <Card className="management-results p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Khách sạn của tôi</h2>
            <p className="text-sm text-slate-500">Theo dõi duyệt và mở nhanh quản lý phòng.</p>
          </div>
          <Button asChild size="sm" variant="secondary">
            <Link to="/partner/hotels">Quản lý khách sạn</Link>
          </Button>
        </div>
        {hotels.data.data.length ? (
          <div className="mt-4 divide-y divide-slate-100">
            {hotels.data.data.map(hotel => (
              <div key={hotel.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold">{hotel.name}</p>
                  <p className="text-sm text-slate-500">
                    {hotel.address}
                    {hotel.rejectionReason ? ` · Lý do: ${hotel.rejectionReason}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusBadge status={hotel.status} />
                  <Link className="text-sm font-semibold text-[#1E3A5F]" to={`/partner/hotels/${hotel.id}/edit`}>
                    Chi tiết
                  </Link>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-500">Chưa có hồ sơ khách sạn.</p>
        )}
      </Card>
      <Pagination page={page} total={hotels.data.meta.total} onPageChange={pagination.setPage} size={pagination.size} onSizeChange={pagination.setSize} />
      {pending.isError && <ErrorState message={errorMessage(pending.error)} retry={() => { void pending.refetch() }} />}
      {(pending.data?.meta.total ?? 0) > 0 && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Có {pending.data!.meta.total} hồ sơ đang chờ duyệt. Bạn có thể theo dõi trạng thái tại danh sách khách sạn.
        </p>
      )}
    </div>
  )
}
