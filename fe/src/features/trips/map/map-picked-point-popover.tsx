import { X } from 'lucide-react'

export function MapPickedPointPopover({
  coordinates,
  x,
  y,
  resolvingAddress,
  onClose,
  onConfirm,
}: {
  coordinates: [number, number]
  x: number
  y: number
  resolvingAddress: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <div
      role="dialog"
      aria-label="Thêm điểm dừng tại vị trí đã chọn"
      style={{ left: `${x}px`, top: `${y}px` }}
      className="absolute z-30 w-[260px] -translate-x-1/2 -translate-y-full rounded-xl border border-slate-200 bg-white p-3 shadow-xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-[#1E3A5F]">Thêm điểm dừng vào lịch trình</p>
          <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
            {coordinates[1].toFixed(5)}, {coordinates[0].toFixed(5)}
          </p>
        </div>
        <button
          type="button"
          aria-label="Đóng popover thêm điểm dừng"
          onClick={onClose}
          className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X size={14} />
        </button>
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-slate-600">
        Tự động gợi ý địa chỉ (nếu Mapbox hỗ trợ) và mở khung chỉnh sửa điểm dừng.
      </p>
      <div className="mt-2.5 flex items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={resolvingAddress}
          onClick={onClose}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          Hủy
        </button>
        <button
          type="button"
          disabled={resolvingAddress}
          onClick={onConfirm}
          className="rounded-lg bg-[#1E3A5F] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-navy-hover disabled:opacity-60"
        >
          {resolvingAddress ? 'Đang lấy địa chỉ...' : 'Thêm điểm dừng'}
        </button>
      </div>
    </div>
  )
}
