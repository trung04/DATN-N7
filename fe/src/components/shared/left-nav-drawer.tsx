import { useEffect } from 'react'
import { Link, NavLink } from 'react-router'
import {
  Bell,
  CalendarDays,
  Compass,
  Heart,
  Home,
  Hotel,
  LogOut,
  Map as MapIcon,
  UserRound,
  X,
} from 'lucide-react'
import { Brand } from '@/components/shared/brand'
import { Button } from '@/components/ui/button'
import type { User } from '@/types/domain'

const mainLinks = [
  { to: '/', label: 'Trang chủ', icon: Home },
  { to: '/explore', label: 'Khám phá', icon: Compass },
  { to: '/hotels', label: 'Khách sạn', icon: Hotel },
  { to: '/trips', label: 'Chuyến đi', icon: MapIcon },
]

export interface LeftNavDrawerProps {
  open: boolean
  user: User | null
  accountPath: string
  onClose: () => void
  onSignOut: () => void
}

export function LeftNavDrawer({
  open,
  user,
  accountPath,
  onClose,
  onSignOut,
}: LeftNavDrawerProps) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className={
          'fixed inset-0 z-50 bg-slate-950/30 backdrop-blur-[1px] transition-opacity duration-200 ' +
          (open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0')
        }
      />
      <aside
        aria-label="Menu điều hướng"
        aria-hidden={!open}
        className={
          'fixed inset-y-0 left-0 z-[60] flex w-[280px] flex-col border-r border-slate-200 bg-white shadow-2xl transition-transform duration-200 ease-out ' +
          (open ? 'translate-x-0' : '-translate-x-full pointer-events-none')
        }
      >
        <div className="flex h-[68px] items-center justify-between border-b border-slate-100 px-5">
          <div onClick={onClose}>
            <Brand />
          </div>
          <button
            type="button"
            aria-label="Đóng menu"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-brand-navy"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Điều hướng
          </p>
          {mainLinks.map(item => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={onClose}
                className={({ isActive }) =>
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ' +
                  (isActive
                    ? 'bg-brand-navy-soft font-semibold text-brand-navy'
                    : 'font-medium text-slate-600 hover:bg-slate-50 hover:text-brand-navy')
                }
              >
                <Icon size={18} strokeWidth={1.85} className="shrink-0" />
                {item.label}
              </NavLink>
            )
          })}

          <div className="my-4 border-t border-slate-100" />
          <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Cá nhân
          </p>

          <Link
            to="/favorites"
            onClick={onClose}
            className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 hover:text-brand-navy"
          >
            <Heart size={18} strokeWidth={1.85} className="shrink-0" />
            Yêu thích
          </Link>

          {user?.role === 'tourist' && (
            <>
              <Link
                to="/bookings"
                onClick={onClose}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 hover:text-brand-navy"
              >
                <CalendarDays size={18} strokeWidth={1.85} className="shrink-0" />
                Đơn đặt phòng của tôi
              </Link>
              <Link
                to="/notifications"
                onClick={onClose}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 hover:text-brand-navy"
              >
                <Bell size={18} strokeWidth={1.85} className="shrink-0" />
                Thông báo
              </Link>
            </>
          )}
        </nav>

        <div className="border-t border-slate-100 p-4">
          {user ? (
            <div className="space-y-2">
              <Link
                to={accountPath}
                onClick={onClose}
                className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5 text-sm font-semibold text-brand-navy hover:bg-brand-navy-soft"
              >
                <UserRound size={17} className="shrink-0" />
                <span className="truncate">{user.name}</span>
              </Link>
              <Button
                type="button"
                variant="secondary"
                className="w-full rounded-full"
                onClick={() => {
                  onClose()
                  onSignOut()
                }}
              >
                <LogOut size={16} />
                Đăng xuất
              </Button>
            </div>
          ) : (
            <Button asChild className="w-full rounded-full">
              <Link to="/dang-nhap" onClick={onClose}>
                Đăng nhập
              </Link>
            </Button>
          )}
        </div>
      </aside>
    </>
  )
}
