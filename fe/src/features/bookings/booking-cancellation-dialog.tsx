import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Hotel, ShieldCheck } from 'lucide-react'
import { Feedback, LoadingState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { DomainError } from '@/lib/errors'
import { errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'

type Props = {
  bookingId: string
  bookingCode: string
  hotelName: string
  userId: string
  policyTerms?: ReactNode
  onClose: () => void
  onCancelled: () => Promise<void>
}

export function BookingCancellationDialog({ bookingId, bookingCode, hotelName, userId, policyTerms, onClose, onCancelled }: Props) {
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState('')
  const previewQuery = useQuery({
    queryKey: queryKeys.bookingCancellationPreview(userId, bookingId),
    queryFn: () => api.previewBookingCancellation(userId, bookingId),
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  const preview = previewQuery.data
  const canConfirm = Boolean(preview && !previewQuery.isFetching && !previewQuery.isError && !confirming)
  const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: preview?.currency ?? 'VND' })

  const confirm = async () => {
    if (!preview || !canConfirm) return
    setConfirming(true)
    setMessage('')
    try {
      await api.cancelBooking(userId, bookingId, preview.version)
      await onCancelled()
    } catch (err) {
      const code = err instanceof DomainError ? err.code : undefined
      if (code === 'BOOKING_CANCELLATION_PREVIEW_CHANGED') {
        setMessage('Thông tin hủy vừa thay đổi. Vui lòng kiểm tra số tiền mới trước khi xác nhận lại.')
        await previewQuery.refetch()
      } else if (code === 'BOOKING_CANCELLATION_NOT_ALLOWED' || code === 'BOOKING_ACTION_NOT_ALLOWED') {
        await previewQuery.refetch()
      } else {
        setMessage(errorMessage(err))
      }
    } finally {
      setConfirming(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !confirming) onClose() }}>
    <DialogContent
      title="Xác nhận hủy đặt phòng"
      description="Kiểm tra điều khoản hủy và khoản hoàn dự kiến."
      layout="workspace"
      className="max-w-[34rem]"
      bodyClassName="space-y-4 sm:px-6"
      footer={<>
        <Button type="button" variant="secondary" onClick={onClose} disabled={confirming}>Quay lại</Button>
        <Button type="button" variant="danger" disabled={!canConfirm} onClick={() => void confirm()}>
          {confirming ? 'Đang hủy…' : 'Xác nhận hủy'}
        </Button>
      </>}
    >
      <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-3.5">
        <Hotel size={19} aria-hidden="true" className="shrink-0 text-[#1E3A5F]" />
        <div className="min-w-0 wrap-anywhere">
          <p className="font-semibold text-slate-900">{hotelName}</p>
          <p className="mt-0.5 text-sm text-slate-600">Mã đặt phòng {bookingCode}</p>
        </div>
      </div>

      {previewQuery.isError ? <div className="space-y-2">
        <Feedback kind="error" message={errorMessage(previewQuery.error)} />
        <Button type="button" variant="secondary" size="sm" disabled={previewQuery.isFetching} onClick={() => void previewQuery.refetch()}>Thử lại</Button>
      </div> : previewQuery.isFetching ? <LoadingState label="Đang tính phí hủy và khoản hoàn…" /> : preview && <>
        <section aria-label="Chính sách hủy áp dụng" className="flex gap-3 rounded-xl bg-slate-50 p-3.5">
          <ShieldCheck size={19} aria-hidden="true" className="mt-0.5 shrink-0 text-[#1E3A5F]" />
          <div className="min-w-0 text-sm wrap-anywhere">
            <h3 className="font-semibold text-slate-900">{preview.policyName}</h3>
            {preview.paidAmount > 0 && <p className="mt-1 text-slate-700">{preview.feeRate === 0 ? 'Miễn phí hủy tại thời điểm này.' : `Phí hủy tại thời điểm này là ${preview.feeRate.toLocaleString('vi-VN')}%.`}</p>}
            {preview.policyDescription && <p className="mt-1 whitespace-pre-wrap text-slate-600">{preview.policyDescription}</p>}
            {preview.paidAmount > 0 && policyTerms && <details className="mt-2">
              <summary className="cursor-pointer font-medium text-[#1E3A5F]">Xem toàn bộ điều khoản hủy</summary>
              {policyTerms}
            </details>}
          </div>
        </section>

        <dl className="overflow-hidden rounded-xl border border-slate-200 text-sm">
          <div className="flex justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-slate-700">Tổng tiền đã thanh toán</dt>
            <dd className="shrink-0 font-medium tabular-nums">{money.format(preview.paidAmount)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-slate-100 px-3.5 py-2.5">
            <dt className="text-slate-700">Phí hủy phòng</dt>
            <dd className="shrink-0 font-medium tabular-nums">{money.format(preview.feeAmount)}</dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-emerald-100 bg-emerald-50 px-3.5 py-3 text-emerald-900">
            <dt className="font-semibold">Dự kiến được hoàn</dt>
            <dd className="text-xl font-bold tabular-nums">{money.format(preview.refundAmount)}</dd>
          </div>
        </dl>

        {preview.refundMethod ? <div className="text-sm text-slate-600">
          <p><strong className="text-slate-800">Phương thức hoàn tiền.</strong> {preview.refundMethod === 'ORIGINAL_BANK_ACCOUNT' ? 'Chuyển khoản về tài khoản đã thanh toán.' : 'Sẽ xác nhận khi xử lý yêu cầu hoàn tiền.'}</p>
          <p className="mt-1">Sau khi hủy thành công, yêu cầu hoàn tiền sẽ được xử lý. Thời gian nhận tiền phụ thuộc vào cổng thanh toán và ngân hàng.</p>
        </div> : <p className="text-sm text-slate-600">{preview.paidAmount === 0 ? 'Đơn chưa thanh toán nên không phát sinh khoản hoàn.' : 'Đơn này không phát sinh khoản hoàn theo điều khoản đang áp dụng.'}</p>}
      </>}

      <Feedback kind="error" message={message} />
    </DialogContent>
  </Dialog>
}
