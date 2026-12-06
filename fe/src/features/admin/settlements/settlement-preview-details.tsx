import { useQuery } from '@tanstack/react-query'
import { ErrorState, LoadingState } from '@/components/common'
import { PaginatedList } from '@/components/paginated-list'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { DomainError } from '@/lib/errors'
import { day, errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import type { SettlementPeriod, SettlementPreviewDetailsInput, SettlementPreviewReady } from '@/types/domain'
import { settlementMoney } from '../../bookings/settlement-format'

export function SettlementPreviewDetails({ row, hotelName, period }: {
  row: SettlementPreviewReady
  hotelName: string
  period: SettlementPeriod
}) {
  return <Dialog>
    <DialogTrigger asChild><Button type="button" size="sm" variant="ghost" aria-label={`Xem chi tiết ${hotelName}`}>
      Xem chi tiết
    </Button></DialogTrigger>
    <DialogContent title="Chi tiết bảng kê xem trước" layout="workspace"
      description={`${hotelName} · ${day(period.periodStart)} – ${day(period.periodEnd)} · ${row.bookingCount} đơn`}
      footer={<DialogClose asChild><Button type="button" variant="secondary">Quay lại bảng xem trước</Button></DialogClose>}>
      <PreviewBookings hotelId={row.hotelId} input={{ ...period, version: row.version }} currency={row.currency} />
    </DialogContent>
  </Dialog>
}

function PreviewBookings({ hotelId, input, currency }: { hotelId: string; input: SettlementPreviewDetailsInput; currency: string }) {
  const query = useQuery({
    queryKey: queryKeys.settlementPreviewDetails(hotelId, input),
    queryFn: () => api.settlementPreviewDetails(hotelId, input),
    gcTime: 0,
    retry: false,
  })
  if (query.isPending) return <LoadingState label="Đang tải danh sách đơn đặt phòng…" />
  if (query.isError) {
    const stale = query.error instanceof DomainError && query.error.status === 409
    return <ErrorState message={errorMessage(query.error)} retry={stale ? undefined : () => { void query.refetch() }} />
  }

  return <PaginatedList items={query.data} label="Phân trang đơn trong bảng kê">{visible => <div className="table-scroll">
    <table>
      <thead><tr><th>Mã đặt phòng</th><th>Ngày trả phòng</th><th>Đã thu</th><th>Hoa hồng</th><th>Thực trả</th></tr></thead>
      <tbody>{visible.map(item => <tr key={item.bookingCode}>
        <td className="whitespace-nowrap font-mono text-sm">{item.bookingCode}</td>
        <td className="whitespace-nowrap">{day(item.checkOutDate)}</td>
        <td className="whitespace-nowrap tabular-nums">{settlementMoney(item.grossAmount, currency)}</td>
        <td className="whitespace-nowrap tabular-nums">{settlementMoney(item.commissionAmount, currency)} <span className="text-slate-500">({item.commissionRate.toLocaleString('vi-VN')}%)</span></td>
        <td className="whitespace-nowrap font-semibold tabular-nums">{settlementMoney(item.netAmount, currency)}</td>
      </tr>)}</tbody>
    </table>
  </div>}</PaginatedList>
}
