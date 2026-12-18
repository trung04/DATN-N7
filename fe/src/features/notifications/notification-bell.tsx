import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Bell } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { dateTime } from '@/lib/utils'
import { isMock } from '@/services'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'
import type { Notification } from '@/types/domain'
import { formatNotificationText } from './notification-format'

const PREVIEW_LIMIT = 3

export function NotificationBell() {
  const user = useSession(s => s.user)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const query = useQuery({
    queryKey: queryKeys.notificationPreview(user?.id),
    queryFn: () => api.notifications(1, PREVIEW_LIMIT),
    enabled: user?.role === 'tourist' && !isMock,
    refetchInterval: 30_000,
  })

  const markRead = useMutation({
    mutationFn: api.markNotificationRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(user?.id) })
    },
  })

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  if (user?.role !== 'tourist' || isMock) return null

  const unreadCount = query.data?.meta.unreadCount ?? 0
  const items = (query.data?.data ?? []).slice(0, PREVIEW_LIMIT)

  const handleSelectItem = (item: Notification) => {
    setOpen(false)
    if (!item.readAt) {
      markRead.mutate(item.id)
    }
    navigate(item.link || '/notifications')
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={unreadCount ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo'}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(current => !current)}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-[#1E3A5F]"
      >
        <Bell size={19} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Danh sách thông báo nhanh"
          className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-[#1E3A5F]">Thông báo</h2>
            {unreadCount > 0 && (
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                {unreadCount} chưa đọc
              </span>
            )}
          </div>

          <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {query.isLoading ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">
                Đang tải thông báo...
              </p>
            ) : query.error ? (
              <p className="px-4 py-6 text-center text-sm text-red-600">
                Không tải được thông báo.
              </p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">
                Chưa có thông báo nào.
              </p>
            ) : (
              items.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectItem(item)}
                  className={
                    'block w-full px-4 py-3 text-left transition-colors hover:bg-slate-50 ' +
                    (item.readAt ? 'bg-white' : 'bg-blue-50/40')
                  }
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={
                        'mt-1.5 h-2 w-2 shrink-0 rounded-full ' +
                        (item.readAt ? 'bg-slate-300' : 'bg-blue-600')
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {formatNotificationText(item.title)}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-600">
                        {formatNotificationText(item.message)}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {dateTime(item.createdAt)}
                      </p>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="border-t border-slate-100 bg-slate-50/80 p-2.5">
            <Button asChild variant="secondary" size="sm" className="w-full justify-center">
              <Link to="/notifications" onClick={() => setOpen(false)}>
                Xem chi tiết
                <ArrowRight size={14} />
              </Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
