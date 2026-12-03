import { FormField } from '@/components/common'
import { Button } from '@/components/ui/button'
import type { TravelActivity } from '@/types/domain'
import { activityCostInputValue, parseActivityCostInput } from '../itinerary-cost'

export function ActivityEditor({
  value,
  onChange,
  onSave,
  onCancel,
  panel = false,
}: {
  value: TravelActivity
  onChange: (value: TravelActivity) => void
  onSave: () => Promise<void> | void
  onCancel: () => void
  panel?: boolean
}) {
  return (
    <form
      className={
        panel
          ? 'flex min-h-0 flex-1 flex-col overflow-hidden bg-white'
          : 'grid gap-3 rounded-lg border border-slate-200 bg-white p-3'
      }
      onSubmit={event => {
        event.preventDefault()
        void onSave()
      }}
    >
      <div className={panel ? 'grid min-h-0 flex-1 content-start gap-3 overflow-y-auto p-4' : 'contents'}>
        <FormField label="Tên hoạt động">
          <input
            required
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
            value={value.note}
            onChange={event => onChange({ ...value, note: event.target.value })}
          />
        </FormField>
      </div>
      <div className={panel ? 'flex shrink-0 justify-end gap-2 border-t border-slate-200 p-3' : 'flex justify-end gap-2'}>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          Hủy
        </Button>
        <Button size="sm">{value.id ? 'Cập nhật hoạt động' : 'Thêm hoạt động'}</Button>
      </div>
    </form>
  )
}
