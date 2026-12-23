import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Clock3, Copy, Eye, MapPin, Route, Users, WalletCards } from 'lucide-react'
import { Card, EmptyState, ErrorState, LoadingState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { currency, day, errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'
import { formatRoutingSummaryLine } from '../routing-summary'

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function listDates(startDate: string, endDate: string): string[] {
  const result: string[] = []
  const current = new Date(`${startDate}T00:00:00Z`)
  const end = new Date(`${endDate}T00:00:00Z`)
  if (Number.isNaN(current.getTime()) || Number.isNaN(end.getTime())) return result
  while (current <= end && result.length < 31) {
    result.push(current.toISOString().slice(0, 10))
    current.setUTCDate(current.getUTCDate() + 1)
  }
  return result
}

export function SharedItineraryPage() {
  const { shareToken } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useSession(s => s.user)
  const [cloning, setCloning] = useState(false)
  const [cloneError, setCloneError] = useState('')

  const query = useQuery({
    queryKey: queryKeys.sharedItinerary(shareToken),
    queryFn: ({ signal }) => api.sharedItinerary(shareToken ?? '', signal),
    enabled: Boolean(shareToken),
    retry: false,
  })

  if (query.isLoading) return <LoadingState label="Đang tải lịch trình chia sẻ..." />
  if (query.error) {
    return (
      <div className="container-app section-pad space-y-4">
        <ErrorState message={errorMessage(query.error) || 'Liên kết chia sẻ không tồn tại hoặc đã bị tắt.'} />
        <Button asChild variant="secondary">
          <Link to="/explore">Khám phá địa điểm</Link>
        </Button>
      </div>
    )
  }

  const trip = query.data
  if (!trip) {
    return (
      <div className="container-app section-pad">
        <EmptyState
          title="Không tìm thấy lịch trình"
          description="Liên kết này không hợp lệ hoặc đã bị chủ sở hữu thu hồi."
          action={<Button asChild><Link to="/explore">Về Khám phá</Link></Button>}
        />
      </div>
    )
  }

  const dates = listDates(trip.startDate, trip.endDate)
  const routingLine = formatRoutingSummaryLine(
    trip.routingSummary?.totalDistanceKm ?? null,
    trip.routingSummary?.totalTravelMinutes ?? null,
  )

  const handleClone = async () => {
    if (!shareToken) return
    if (!user) {
      navigate('/dang-nhap?returnTo=' + encodeURIComponent(location.pathname + location.search))
      return
    }
    if (user.role !== 'tourist') {
      setCloneError('Chỉ tài khoản du khách mới có thể sao chép lịch trình vào tài khoản của mình.')
      return
    }
    setCloning(true)
    setCloneError('')
    try {
      const cloned = await api.cloneSharedItinerary(shareToken)
      await queryClient.invalidateQueries({ queryKey: queryKeys.myItineraries(user.id) })
      navigate(`/trips/${cloned.id}`)
    } catch (err) {
      setCloneError(errorMessage(err))
    } finally {
      setCloning(false)
    }
  }

  return (
    <div className="container-app section-pad space-y-6">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              <Eye size={13} />
              Chế độ chỉ đọc (Read-only)
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-[#1E3A5F] sm:text-3xl">
              {trip.name}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-slate-600">
              <span className="inline-flex items-center gap-1">
                <MapPin size={14} className="text-[#1E3A5F]" />
                {trip.destinationCity}
              </span>
              <span className="inline-flex items-center gap-1">
                <CalendarDays size={14} className="text-[#1E3A5F]" />
                {day(trip.startDate)} – {day(trip.endDate)}
              </span>
              <span className="inline-flex items-center gap-1">
                <Users size={14} className="text-[#1E3A5F]" />
                {trip.adultCount} người lớn{trip.childCount > 0 ? `, ${trip.childCount} trẻ em` : ''}
              </span>
              {trip.budget !== null && (
                <span className="inline-flex items-center gap-1">
                  <WalletCards size={14} className="text-[#1E3A5F]" />
                  {currency(trip.budget)}
                </span>
              )}
              {routingLine && (
                <span className="inline-flex items-center gap-1 font-medium text-[#1E3A5F]">
                  <Route size={14} />
                  {routingLine}
                </span>
              )}
            </div>
            {trip.description && (
              <p className="pt-1 text-sm leading-6 text-slate-700">{trip.description}</p>
            )}
          </div>

          <div className="shrink-0 space-y-2">
            <Button
              type="button"
              disabled={cloning}
              onClick={() => void handleClone()}
              className="gap-1.5 bg-[#1E3A5F] hover:bg-brand-navy-hover"
            >
              <Copy size={15} />
              {cloning ? 'Đang sao chép...' : 'Sao chép vào lịch trình của tôi'}
            </Button>
            {cloneError && <p role="alert" className="max-w-xs text-xs text-red-700">{cloneError}</p>}
          </div>
        </div>
      </Card>

      <div className="space-y-4">
        {dates.map((dateStr, dayIndex) => {
          const dayStops = trip.stopovers
            .filter(stop => stop.arrivalTime.slice(0, 10) === dateStr)
            .sort((a, b) => a.stopOrder - b.stopOrder || a.arrivalTime.localeCompare(b.arrivalTime))
          const dayRouting = trip.routingSummary?.days.find(d => d.date === dateStr)
          const dayRoutingText = dayRouting
            ? formatRoutingSummaryLine(dayRouting.totalDistanceKm, dayRouting.totalTravelMinutes)
            : ''

          return (
            <Card key={dateStr} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="text-lg font-semibold text-[#1E3A5F]">
                  Ngày {dayIndex + 1} · {day(dateStr)}
                </h2>
                {dayRoutingText && (
                  <span className="rounded-full bg-[#EAF0F6] px-2.5 py-1 text-xs font-semibold text-[#1E3A5F]">
                    {dayRoutingText}
                  </span>
                )}
              </div>

              {dayStops.length === 0 ? (
                <p className="pt-3 text-sm text-slate-500">Chưa có điểm dừng trong ngày này.</p>
              ) : (
                <ol className="mt-4 space-y-3">
                  {dayStops.map(stop => {
                    const stopActivities = trip.activities
                      .filter(act => act.stopoverId === stop.id)
                      .sort((a, b) => a.activityOrder - b.activityOrder)
                    return (
                      <li key={stop.id} className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              {stop.stopOrder}. {stop.customName || 'Điểm dừng'}
                            </div>
                            {stop.customAddress && (
                              <div className="mt-0.5 text-xs text-slate-500">{stop.customAddress}</div>
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700 border border-slate-200">
                            <Clock3 size={12} />
                            {formatTime(stop.arrivalTime)} – {formatTime(stop.departureTime)}
                          </span>
                        </div>
                        {stop.description && (
                          <p className="mt-2 text-xs leading-5 text-slate-600">{stop.description}</p>
                        )}
                        {stopActivities.length > 0 && (
                          <ul className="mt-2.5 space-y-1 border-t border-slate-200 pt-2">
                            {stopActivities.map(act => (
                              <li key={act.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                                <span>• {act.name}</span>
                                <span className="text-slate-500 tabular-nums">
                                  {formatTime(act.startTime)}–{formatTime(act.endTime)}
                                  {act.estimatedCost ? ` · ${currency(act.estimatedCost)}` : ''}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    )
                  })}
                </ol>
              )}
            </Card>
          )
        })}
      </div>
    </div>
  )
}
