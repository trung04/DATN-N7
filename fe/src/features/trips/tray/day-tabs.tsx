import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Stopover } from '@/types/domain'
import { stopOverlapsDay } from '../trip-schedule'
import { IconButton } from './tray-primitives'

export function DayTabs({
  days,
  activeDay,
  stops,
  onChange,
}: {
  days: string[]
  activeDay: string
  stops: Stopover[]
  onChange: (date: string) => void
}) {
  const activeIndex = days.indexOf(activeDay)
  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-3 py-2">
      <IconButton
        label="Ngày trước"
        disabled={activeIndex <= 0}
        onClick={() => onChange(days[activeIndex - 1] ?? activeDay)}
      >
        <ChevronLeft size={15} />
      </IconButton>
      <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-lg bg-[#EAF0F6] p-1 [scrollbar-width:none]">
        {days.map((date, index) => {
          const count = stops.filter(stop => stopOverlapsDay(stop, date)).length
          const active = date === activeDay
          return (
            <button
              type="button"
              key={date}
              aria-pressed={active}
              onClick={() => onChange(date)}
              className={
                'shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors '
                + (active
                  ? 'bg-white font-semibold text-[#1E3A5F] shadow-xs'
                  : 'text-slate-600 hover:bg-white/70')
              }
            >
              Ngày {index + 1} · <span className="opacity-70">{count}</span>
            </button>
          )
        })}
      </div>
      <IconButton
        label="Ngày sau"
        disabled={activeIndex >= days.length - 1}
        onClick={() => onChange(days[activeIndex + 1] ?? activeDay)}
      >
        <ChevronRight size={15} />
      </IconButton>
    </div>
  )
}
