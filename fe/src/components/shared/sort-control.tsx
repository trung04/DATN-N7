import { ArrowDownUp } from 'lucide-react'
import { FormField } from '@/components/common'
import { Button } from '@/components/ui/button'

export interface SortOption<T extends string> {
  value: T
  label: string
}

export function SortControl<T extends string>({
  label = 'Sắp xếp',
  options,
  sortBy,
  sortOrder,
  onSortByChange,
  onSortOrderToggle,
}: {
  label?: string
  options: SortOption<T>[]
  sortBy: T
  sortOrder: 'ASC' | 'DESC'
  onSortByChange: (value: T) => void
  onSortOrderToggle: () => void
}) {
  return (
    <FormField label={label}>
      <span className="flex min-w-0 items-center gap-1.5">
        <select
          className="min-w-0 flex-1"
          value={sortBy}
          onChange={event => onSortByChange(event.target.value as T)}
        >
          {options.map(option => (
            <option key={option.value} value={option.value}>
              {option.label} · {sortOrder === 'DESC' ? 'giảm dần' : 'tăng dần'}
            </option>
          ))}
        </select>
        <Button
          type="button"
          size="icon"
          variant="secondary"
          className="mt-[3px] size-9 shrink-0"
          aria-label="Đổi chiều sắp xếp"
          onClick={onSortOrderToggle}
        >
          <ArrowDownUp size={15} aria-hidden="true" />
        </Button>
      </span>
    </FormField>
  )
}
