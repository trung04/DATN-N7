import { useEffect } from 'react'
import { MapPin, Plus, Trash2, X } from 'lucide-react'
import { FormField } from '@/components/common'
import { Button } from '@/components/ui/button'
import type { Stopover, TravelActivity } from '@/types/domain'
import { activityCostInputValue, parseActivityCostInput } from '../itinerary-cost'

export function ActivityModal({
  stop,
  dayNumber,
  stopActivities,
  value,
  onChange,
  onSelectActivity,
  onAddNew,
  onSave,
  onDelete,
  onClose,
}: {
  stop: Stopover
  dayNumber: number
  stopActivities: TravelActivity[]
  value: TravelActivity
  onChange: (value: TravelActivity) => void
  onSelectActivity: (activity: TravelActivity) => void
  onAddNew: () => void
  onSave: () => Promise<void> | void
  onDelete?: (activity: TravelActivity) => void
  onClose: () => void
}) {
  const isNew = !value.id
  const activeIdx = isNew
    ? -1
    : stopActivities.findIndex(item => item.id === value.id)
  const heading = isNew
    ? 'Thêm hoạt động'
    : `Hoạt động #${activeIdx >= 0 ? activeIdx + 1 : 1}`

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/30 p-3 backdrop-blur-[2px]"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <form
        className="flex max-h-full w-full max-w-[390px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onSubmit={event => {
          event.preventDefault()
          void onSave()
        }}
      >
        {/* Header + quick switcher */}
        <div className="shrink-0 border-b border-slate-100 px-4 pb-3 pt-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-1 truncate text-[11px] font-medium text-slate-500">
                <MapPin size={11} className="shrink-0 text-[#1E3A5F]" />
                <span className="truncate">
                  {stop.name} · Ngày {dayNumber}
                </span>
              </p>
              <h2 className="mt-0.5 text-base font-bold text-slate-900">{heading}</h2>
            </div>
            <button
              type="button"
              aria-label="Đóng hộp thoại hoạt động"
              onClick={onClose}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X size={16} />
            </button>
          </div>

          {/* Activity quick-switcher pills */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {stopActivities.map((item, idx) => {
              const selected = !isNew && item.id === value.id
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.name}
                  aria-label={`Chuyển sang hoạt động ${idx + 1}: ${item.name}`}
                  aria-pressed={selected}
                  onClick={() => onSelectActivity(item)}
                  className={
                    'flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-xs font-bold transition ' +
                    (selected
                      ? 'bg-[#1E3A5F] text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-[#EAF0F6] hover:text-[#1E3A5F]')
                  }
                >
                  {idx + 1}
                </button>
              )
            })}
            <button
              type="button"
              title="Thêm hoạt động mới"
              aria-label="Thêm hoạt động mới tại điểm dừng này"
              aria-pressed={isNew}
              onClick={onAddNew}
              className={
                'flex h-7 w-7 items-center justify-center rounded-full border border-dashed text-xs font-bold transition ' +
                (isNew
                  ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                  : 'border-slate-300 text-slate-500 hover:border-[#1E3A5F] hover:bg-[#EAF0F6] hover:text-[#1E3A5F]')
              }
            >
              <Plus size={13} />
            </button>
          </div>
        </div>

        {/* Form body */}
        <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-4 py-3.5">
          <FormField label="Tên hoạt động">
            <input
              required
              autoFocus
              placeholder="Ví dụ: Ngắm toàn cảnh, thưởng thức đặc sản..."
              value={value.name}
              onChange={event => onChange({ ...value, name: event.target.value })}
            />
          </FormField>

          <div className="grid min-w-0 grid-cols-2 gap-2">
            <FormField label="Bắt đầu">
              <input
                className="min-w-0"
                required
                type="datetime-local"
                value={value.start}
                onChange={event => onChange({ ...value, start: event.target.value })}
              />
            </FormField>
            <FormField label="Kết thúc">
              <input
                className="min-w-0"
                required
                type="datetime-local"
                value={value.end}
                onChange={event => onChange({ ...value, end: event.target.value })}
              />
            </FormField>
          </div>

          <FormField label="Chi phí (VND)">
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="0"
              value={activityCostInputValue(value.cost)}
              onChange={event =>
                onChange({ ...value, cost: parseActivityCostInput(event.target.value) })
              }
            />
          </FormField>

          <FormField label="Ghi chú">
            <textarea
              className="min-h-20"
              placeholder="Ghi chú thời gian, trang phục hoặc lưu ý..."
              value={value.note}
              onChange={event => onChange({ ...value, note: event.target.value })}
            />
          </FormField>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3">
          <div>
            {!isNew && onDelete && (
              <button
                type="button"
                title="Xóa hoạt động"
                aria-label={`Xóa hoạt động ${value.name}`}
                onClick={() => onDelete(value)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-red-600 transition hover:bg-red-50"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={onClose}>
              Hủy
            </Button>
            <Button size="sm" className="bg-[#1E3A5F] hover:bg-brand-navy-hover">
              {isNew ? 'Thêm hoạt động' : 'Lưu hoạt động'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  )
}
