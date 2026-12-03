import type { ReactNode } from 'react'
import { Clock3, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatShortDate, formatTime24h } from './tray-utils'

export function IconButton({
  label,
  title,
  disabled,
  onClick,
  children,
}: {
  label: string
  title?: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className="h-8 w-8 text-[#1E3A5F] hover:bg-[#EAF0F6]"
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

export function EditorHeader({
  title,
  subtitle,
  onClose,
}: {
  title: string
  subtitle: string
  onClose: () => void
}) {
  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 py-2.5">
      <IconButton label="Đóng trình chỉnh sửa" onClick={onClose}>
        <X size={16} />
      </IconButton>
      <div className="min-w-0">
        <h1 className="truncate text-sm font-bold text-slate-900">{title}</h1>
        <p className="truncate text-xs text-slate-500">{subtitle}</p>
      </div>
    </header>
  )
}

export function TimeRange({
  start,
  end,
  compact = false,
  activeDay,
}: {
  start: string
  end: string
  compact?: boolean
  activeDay?: string
}) {
  const startDate = start.slice(0, 10)
  const endDate = end.slice(0, 10)
  const showStartDate = startDate !== endDate && (!activeDay || startDate !== activeDay)
  const showEndDate = startDate !== endDate && (!activeDay || endDate !== activeDay)
  return (
    <span
      className={
        'inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-[#EAF0F6] px-2 py-1 text-[11px] font-semibold tabular-nums text-[#1E3A5F] '
        + (compact ? 'whitespace-nowrap' : '')
      }
    >
      <Clock3 size={compact ? 11 : 12} />
      <span>
        {showStartDate ? `${formatShortDate(startDate)} · ` : ''}
        {formatTime24h(start)}
      </span>
      <span className="opacity-60">→</span>
      <span>
        {showEndDate ? `${formatShortDate(endDate)} · ` : ''}
        {formatTime24h(end)}
      </span>
    </span>
  )
}
