import { PaginatedList } from '@/components/paginated-list'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Banknote, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { SettlementBadge } from '../bookings/settlement-display'
import { settlementEventLabel, settlementMoney as fmt } from '../bookings/settlement-format'
import { Card, ErrorState, Feedback, FormField, LoadingState, PageHeader } from '@/components/common'
import { api } from '@/services/api/client'
import { dateTime, day, errorMessage } from '@/lib/utils'
import { queryKeys } from '@/services/query-keys'
import type { SettlementBatch } from '@/types/domain'

export function AdminSettlementDetailPage() {
  const { id = '' } = useParams()
  const { search } = useLocation()
  const listUrl = '/admin/settlements' + search
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const batchQuery = useQuery({
    queryKey: queryKeys.settlementBatch(id),
    queryFn: () => api.settlementBatch(id),
    enabled: Boolean(id),
    refetchInterval: state => state.state.data?.status === 'PROCESSING' && state.state.data.transferMode === 'PAYOS' ? 10_000 : false,
  })
  const [transferReference, setTransferReference] = useState('')
  const [failureReason, setFailureReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const [payout, setPayout] = useState<SettlementBatch | null>(null)
  const [payoutError, setPayoutError] = useState('')

  const run = async (action: (batch: SettlementBatch) => Promise<SettlementBatch>, reportError = setError) => {
    if (!batchQuery.data || busy) return false
    reportError('')
    setBusy(true)
    try {
      const updated = await action(batchQuery.data)
      queryClient.setQueryData(queryKeys.settlementBatch(id), updated)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.settlementBatch(id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.settlementBatches }),
        queryClient.invalidateQueries({ queryKey: queryKeys.managedBookingsRoot }),
        queryClient.invalidateQueries({ queryKey: queryKeys.partnerSettlementBatchesRoot }),
      ])
      setTransferReference(''); setFailureReason('')
      return true
    } catch (cause) {
      reportError(errorMessage(cause))
      return false
    } finally {
      setBusy(false)
    }
  }

  if (batchQuery.isPending) return <LoadingState />
  if (!batchQuery.data) return <ErrorState message={errorMessage(batchQuery.error)} retry={() => { void batchQuery.refetch() }} />
  const batch = batchQuery.data
  const approve = batch.status === 'DRAFT'
  const canPayos = (batch.status === 'APPROVED' && batch.transferMode === 'MANUAL') || (batch.status === 'FAILED' && batch.transferMode === 'PAYOS')
  const canStart = batch.status === 'FAILED' && batch.transferMode === 'MANUAL' && Boolean(batch.processingAt)
  const manualProcessing = batch.status === 'PROCESSING' && batch.transferMode === 'MANUAL'

  return <div>
    <Link className="inline-flex items-center gap-2 text-sm font-medium text-[#1E3A5F]" to={listUrl}><ArrowLeft size={16} /> Danh sách kỳ đối soát</Link>
    <div className="mt-5"><PageHeader title={batch.hotelNameSnapshot} description={`Kỳ ${day(batch.periodStart)} – ${day(batch.periodEnd)} · ${batch.bookingCount} đơn đặt phòng · Mã ${batch.id}`} actions={<SettlementBadge batch={batch} />} /></div>
    <Card className="mb-5 p-5"><h2 className="font-semibold">Lịch sử xử lý</h2><PaginatedList key={batch.id} items={batch.events} label="Phân trang lịch sử đối soát">{visible => <ol className="mt-3 space-y-3">{visible.map(event => <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-l-2 border-slate-200 pl-3 text-sm"><span><strong>{settlementEventLabel(event.toStatus, batch.transferMode === 'LEGACY_SIMULATED')}</strong>{event.note && !/(sandbox|mô phỏng|giả lập|demo[- ]?seed|simulation)/i.test(event.note) && <span className="ml-2 text-slate-600">{event.note}</span>}{event.transferReference && <span className="ml-2 font-mono text-slate-600">{event.transferReference}</span>}</span><time className="shrink-0 text-xs text-slate-500">{dateTime(event.createdAt)}</time></li>)}</ol>}</PaginatedList></Card>
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card className="min-w-0 p-5 sm:p-6"><h2 className="font-semibold">Đơn đặt phòng trong kỳ</h2><PaginatedList key={batch.id} items={batch.items} label="Phân trang đơn đặt phòng trong kỳ">{visible => <div className="table-scroll mt-4"><table><thead><tr><th>Mã đặt phòng</th><th>Ngày trả phòng</th><th>Đã thu</th><th>Hoa hồng</th><th>Thực trả</th></tr></thead><tbody>{visible.map(item => <tr key={item.id}><td className="font-mono text-sm">{item.bookingCodeSnapshot}</td><td>{day(item.checkOutDateSnapshot)}</td><td>{fmt(item.grossAmount, item.currencySnapshot)}</td><td>{fmt(item.commissionAmount, item.currencySnapshot)} ({item.commissionRateSnapshot}%)</td><td className="font-semibold">{fmt(item.netAmount, item.currencySnapshot)}</td></tr>)}</tbody></table></div>}</PaginatedList>
        <div className="mt-5 grid gap-2 border-t border-slate-200 pt-4 text-sm"><p className="flex justify-between"><span>Tổng đã thu</span><strong>{fmt(batch.grossAmount, batch.currency)}</strong></p><p className="flex justify-between"><span>Hoa hồng</span><strong>{fmt(batch.commissionAmount, batch.currency)}</strong></p><p className="flex justify-between"><span>Điều chỉnh</span><strong>{fmt(batch.adjustmentAmount, batch.currency)}</strong></p><p className="flex justify-between text-lg"><span>Chuyển cho khách sạn</span><strong className="text-[#1E3A5F]">{fmt(batch.netAmount, batch.currency)}</strong></p></div>
      </Card>
      <Card className="h-fit p-5"><h2 className="font-semibold">Tài khoản nhận</h2><dl className="mt-4 space-y-3 text-sm"><div><dt className="text-slate-500">Ngân hàng</dt><dd className="font-medium">{batch.bankNameSnapshot}</dd></div><div><dt className="text-slate-500">Số tài khoản</dt><dd className="font-mono font-medium">{batch.bankAccountNumberSnapshot}</dd></div><div><dt className="text-slate-500">Chủ tài khoản</dt><dd className="font-medium">{batch.bankAccountHolderSnapshot}</dd></div></dl>
        {batch.transferReference && <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"><CheckCircle2 className="mr-1 inline" size={16} /> Mã giao dịch: {batch.transferReference}</p>}
        {batch.providerTransferId && <p className="mt-2 break-all text-xs text-slate-500">Mã giao dịch nhà cung cấp: {batch.providerTransferId}</p>}
        {batch.failureReason && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">Lần chuyển trước thất bại: {batch.failureReason}</p>}
        <div className="mt-5 grid gap-3">
          {approve && <Button disabled={busy} onClick={() => void run(row => api.approveSettlementBatch(row.id))}>Duyệt bảng kê</Button>}
          {canPayos && <>
            <Button disabled={busy || Boolean(batch.payoutUnavailableReason)} onClick={() => { setPayoutError(''); setPayout(batch) }}>
              <Banknote size={16} aria-hidden="true" />{batch.status === 'FAILED' ? 'Thử lại chi trả qua payOS' : 'Chi trả qua payOS'}
            </Button>
            {batch.payoutUnavailableReason && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{batch.payoutUnavailableReason}</p>}
          </>}
          {batch.status === 'PROCESSING' && batch.transferMode === 'PAYOS' && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">Đang chờ payOS xác nhận giao dịch.</p>}
          {canStart && <Button disabled={busy} onClick={() => void run(row => api.startSettlementBatch(row.id))}><Banknote size={16} /> Thử lại chuyển thủ công</Button>}
          {manualProcessing && <><FormField label="Mã giao dịch ngân hàng"><input required maxLength={255} value={transferReference} onChange={event => setTransferReference(event.target.value)} placeholder="Nhập sau khi ngân hàng xác nhận đã chuyển" /></FormField><Button disabled={busy || !transferReference.trim()} onClick={() => void run(row => api.confirmSettlementBatch(row.id, transferReference.trim()))}><CheckCircle2 size={16} /> Xác nhận đã chuyển thủ công</Button><FormField label="Lý do chuyển thất bại"><input maxLength={1000} value={failureReason} onChange={event => setFailureReason(event.target.value)} placeholder="Ví dụ: ngân hàng từ chối giao dịch" /></FormField><Button variant="secondary" disabled={busy || !failureReason.trim()} onClick={() => void run(row => api.failSettlementBatch(row.id, failureReason.trim()))}>Ghi nhận thất bại</Button></>}
          {batch.status === 'PAID' && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{batch.transferMode === 'LEGACY_SIMULATED' ? 'Đã ghi nhận chi trả mô phỏng.' : 'Đã ghi nhận chi trả.'} {batch.paidAt ? `Thời gian: ${dateTime(batch.paidAt)}.` : ''}</p>}
          <Feedback message={error} kind="error" />
          <Button variant="ghost" onClick={() => navigate(listUrl)}>Quay lại danh sách</Button>
        </div>
      </Card>
    </div>
    <Dialog open={Boolean(payout)} onOpenChange={open => { if (!open && !busy) setPayout(null) }}>
      {payout && <DialogContent title="Xác nhận chi trả qua payOS" description={payout.hotelNameSnapshot} layout="workspace" className="max-w-lg"
        footer={<>
          <Button variant="secondary" disabled={busy} onClick={() => setPayout(null)}>Quay lại</Button>
          <Button disabled={busy} onClick={async () => {
            const submitted = await run(() => api.requestSettlementPayout(payout.id, payout.revision), setPayoutError)
            if (submitted) setPayout(null)
          }}>{busy ? 'Đang gửi lệnh chi…' : 'Xác nhận chi trả'}</Button>
        </>}>
        <dl className="grid gap-3 text-sm">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <dt className="text-slate-600">Số tiền chuyển</dt>
            <dd className="mt-1 text-xl font-semibold">{fmt(payout.netAmount, payout.currency)}</dd>
          </div>
          <div><dt className="text-slate-500">Ngân hàng</dt><dd className="font-medium wrap-anywhere">{payout.bankNameSnapshot}</dd></div>
          <div><dt className="text-slate-500">Số tài khoản</dt><dd className="font-mono wrap-anywhere">{payout.bankAccountNumberSnapshot}</dd></div>
          <div><dt className="text-slate-500">Chủ tài khoản</dt><dd className="font-medium wrap-anywhere">{payout.bankAccountHolderSnapshot}</dd></div>
        </dl>
        {payoutError && <div className="mt-3"><Feedback message={payoutError} kind="error" /></div>}
      </DialogContent>}
    </Dialog>
  </div>
}
