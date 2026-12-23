import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { BedDouble, CalendarDays, Compass, Route, Sparkles } from 'lucide-react'

const WORKSPACE_LINKS = [
  { to: '/trips', label: 'Chuyến đi của tôi', Icon: Route },
  { to: '/explore', label: 'Khám phá điểm đến', Icon: Compass },
  { to: '/hotels', label: 'Khách sạn', Icon: BedDouble },
  { to: '/bookings', label: 'Đơn đặt phòng của tôi', Icon: CalendarDays },
] as const

function NavTooltip({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div className="group/navtip relative flex items-center justify-center">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute left-full top-1/2 z-50 ml-2.5 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-white opacity-0 shadow-lg transition-all duration-150 group-hover/navtip:visible group-hover/navtip:opacity-100 group-focus-within/navtip:visible group-focus-within/navtip:opacity-100"
      >
        <span className="absolute -left-1 top-1/2 h-2 w-2 -translate-y-1/2 rotate-45 bg-slate-900" />
        {label}
      </span>
    </div>
  )
}

export function WorkspaceNavRail({
  chatOpen,
  onToggleChat,
  showAiToggle = true,
}: {
  chatOpen: boolean
  onToggleChat: () => void
  showAiToggle?: boolean
}) {
  const aiLabel = chatOpen
    ? 'Đóng Trợ lý AI chỉnh sửa lịch trình'
    : 'Mở Trợ lý AI chỉnh sửa lịch trình'

  return (
    <aside
      aria-label="Điều hướng không gian làm việc"
      className="relative z-40 hidden flex-col items-center justify-between rounded-2xl border border-slate-200 bg-white py-3 shadow-sm lg:flex"
    >
      <nav aria-label="Lối tắt điều hướng" className="flex flex-col items-center gap-2">
        {WORKSPACE_LINKS.map(({ to, label, Icon }) => (
          <NavTooltip key={to} label={label}>
            <NavLink
              to={to}
              aria-label={label}
              className={({ isActive }) =>
                'flex h-10 w-10 items-center justify-center rounded-xl transition ' +
                (isActive
                  ? 'bg-[#EAF0F6] text-[#1E3A5F] shadow-2xs'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-[#1E3A5F]')
              }
            >
              <Icon size={18} />
            </NavLink>
          </NavTooltip>
        ))}
      </nav>

      {showAiToggle && (
        <div className="flex flex-col items-center gap-2">
          <div className="h-px w-6 bg-slate-200" />
          <NavTooltip label={chatOpen ? 'Ẩn Trợ lý AI' : 'Mở Trợ lý AI'}>
            <button
              type="button"
              aria-label={aiLabel}
              aria-pressed={chatOpen}
              onClick={onToggleChat}
              className={
                'flex h-10 w-10 items-center justify-center rounded-xl transition ' +
                (chatOpen
                  ? 'bg-[#1E3A5F] text-white shadow-md shadow-[#1E3A5F]/25 hover:bg-brand-navy-hover'
                  : 'border border-slate-200 bg-white text-[#1E3A5F] shadow-2xs hover:border-[#1E3A5F]/40 hover:bg-[#EAF0F6]')
              }
            >
              <Sparkles size={18} />
            </button>
          </NavTooltip>
        </div>
      )}
    </aside>
  )
}
