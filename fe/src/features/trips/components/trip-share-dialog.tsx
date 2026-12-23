import { useState } from 'react'
import { Check, Copy, Link2, RefreshCw, ShieldOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import type { Itinerary } from '@/types/domain'

export function TripShareDialog({
  trip,
  open,
  onOpenChange,
  onShareChanged,
}: {
  trip: Itinerary
  open: boolean
  onOpenChange: (open: boolean) => void
  onShareChanged: (next: { isShared: boolean; shareToken: string | null; sharedAt: string | null }) => void
}) {
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const shareUrl = trip.isShared && trip.shareToken
    ? `${window.location.origin}/shared/itineraries/${trip.shareToken}`
    : ''

  const handleEnable = async (regenerate = false) => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await api.enableTripShare(trip.id, regenerate)
      onShareChanged({
        isShared: result.isShared,
        shareToken: result.shareToken,
        sharedAt: result.sharedAt,
      })
      setCopied(false)
      setMessage(regenerate ? 'Đã tạo liên kết mới. Liên kết cũ đã vô hiệu.' : 'Đã bật chia sẻ liên kết chỉ đọc.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const handleDisable = async () => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api.disableTripShare(trip.id)
      onShareChanged({ isShared: false, shareToken: null, sharedAt: null })
      setCopied(false)
      setMessage('Đã tắt chia sẻ. Liên kết cũ đã bị hủy vĩnh viễn.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const handleCopy = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      setMessage('Đã sao chép liên kết chia sẻ.')
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setError('Không thể tự động sao chép. Hãy chọn đường dẫn bên trên và nhấn Ctrl+C.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Chia sẻ lịch trình"
        description="Người có liên kết chỉ có quyền xem (read-only), không thể chỉnh sửa hoặc xóa chuyến đi của bạn."
      >
        <div className="space-y-4">
          {trip.isShared && shareUrl ? (
            <>
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                  <Link2 size={14} />
                  <span>Liên kết chia sẻ đang bật</span>
                </div>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={shareUrl}
                    aria-label="Liên kết chia sẻ lịch trình"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
                    onFocus={event => event.currentTarget.select()}
                  />
                  <Button type="button" size="sm" onClick={() => void handleCopy()} className="shrink-0 gap-1.5">
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copied ? 'Đã chép' : 'Sao chép'}</span>
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void handleEnable(true)}
                  className="gap-1.5"
                >
                  <RefreshCw size={14} />
                  Tạo liên kết mới
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void handleDisable()}
                  className="gap-1.5 text-red-700 hover:bg-red-50 hover:text-red-800"
                >
                  <ShieldOff size={14} />
                  Tắt chia sẻ
                </Button>
              </div>
            </>
          ) : (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm text-slate-700">
                Hiện lịch trình đang ở chế độ riêng tư. Bật chia sẻ để tạo một liên kết công khai chỉ đọc gửi cho bạn bè.
              </p>
              <Button
                type="button"
                disabled={busy}
                onClick={() => void handleEnable(false)}
                className="gap-1.5 bg-[#1E3A5F] hover:bg-brand-navy-hover"
              >
                <Link2 size={15} />
                {busy ? 'Đang tạo liên kết...' : 'Tạo liên kết chia sẻ'}
              </Button>
            </div>
          )}

          {message && <p className="text-xs font-medium text-emerald-700">{message}</p>}
          {error && <p role="alert" className="text-xs font-medium text-red-700">{error}</p>}

          <div className="flex justify-end">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Đóng
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
