import { ArrowLeftRight, CalendarDays, CircleHelp, Info, List, Minus, Pencil, Plus, Route, Scale, Search, Sparkles, type LucideIcon } from 'lucide-react'
import type { RefObject } from 'react'
import type { PlannerCommand } from './planner-commands'

const icons: Record<string, LucideIcon> = {
  '/search': Search, '/recommend': Sparkles,
  '/plan': CalendarDays, '/edit': Pencil, '/add': Plus, '/remove': Minus,
  '/replace': ArrowLeftRight, '/optimize': Route, '/compare': Scale,
  '/detail': Info, '/summarize': List, '/help': CircleHelp,
}

export function CommandMenu({ commands, hasPlan, onChoose, onClose, menuRef }: {
  commands: readonly PlannerCommand[]
  hasPlan: boolean
  onChoose: (command: PlannerCommand) => void
  onClose: () => void
  menuRef: RefObject<HTMLDivElement | null>
}) {
  return (
    <div ref={menuRef} role="menu" aria-label="Lệnh được hỗ trợ"
      className="absolute bottom-full left-0 right-0 z-30 mb-3 max-h-[min(440px,60vh)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-lg"
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); onClose() }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
        buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
      }}>
      <p className="px-3 py-2 text-xs font-medium text-slate-500">Lệnh được hỗ trợ</p>
      {commands.map(command => {
        const Icon = icons[command.name] ?? CircleHelp
        const disabled = command.needsPlan && !hasPlan
        return (
          <button key={command.name} role="menuitem" type="button" disabled={disabled}
            aria-label={`${command.name} ${command.description}${disabled ? ' · Cần có lịch' : ''}`}
            onClick={() => onChoose(command)}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-slate-50 focus-visible:bg-green-50 focus-visible:outline-none disabled:opacity-40">
            <Icon size={19} strokeWidth={1.6} className="shrink-0 text-slate-600" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900">{command.name}</span>
              <span className="block text-xs leading-5 text-slate-500">{command.description}{disabled ? ' · Cần có lịch' : ''}</span>
            </span>
          </button>
        )
      })}
      {!commands.length && <p className="px-3 py-3 text-sm text-slate-500">Không có lệnh phù hợp.</p>}
    </div>
  )
}
