import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CalendarDays, Copy, MapPin, Plus, Share2, Sparkles, Trash2 } from 'lucide-react'
import { Card, EmptyState, ErrorState, Feedback, LoadingState, PageHeader, StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useMyItineraries } from '@/hooks/data'
import { currency, day, errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'
import { useTripDraftStore } from '@/stores/trip-draft'
import type { Itinerary, Stopover, TravelActivity } from '@/types/domain'
import { TripShareDialog } from '../components/trip-share-dialog'

export function TripsPage() {
  const user = useSession(state => state.user)
  const ownerKey = user?.id ?? 'guest'
  const { data, isLoading, error } = useMyItineraries()
  const existingNewDraft = useTripDraftStore(s =>
    s.ownerKey === ownerKey && s.mode === 'new' && s.trip ? s.trip : null,
  )
  const clearDraft = useTripDraftStore(s => s.clearDraft)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [shareTripId, setShareTripId] = useState<string | null>(null)
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null)
  const [confirmDiscardDraft, setConfirmDiscardDraft] = useState(false)
  const [message, setMessage] = useState('')

  if (isLoading) return <LoadingState />
  if (error) return <div className="container-app section-pad"><ErrorState message={errorMessage(error)} /></div>

  const trip = data?.trips.find(item => item.id === deleteId)
  const shareTrip = data?.trips.find(item => item.id === shareTripId)

  return (
    <div className="container-app section-pad">
      <PageHeader
        title="Chuyến đi của tôi"
        description="Quản lý lịch trình đã lưu, điểm dừng và hoạt động."
        actions={
          <div className="flex gap-2">
            <Button asChild variant="secondary">
              <Link to="/ai/trip-planner">
                <Sparkles size={16} />
                Tạo bằng AI
              </Link>
            </Button>
            <Button asChild>
              <Link to="/trips/new">
                <Plus size={16} />
                Tạo thủ công
              </Link>
            </Button>
          </div>
        }
      />

      {existingNewDraft && (
        <Card className="mb-5 flex flex-wrap items-center justify-between gap-3 border-brand-navy/25 bg-brand-navy-soft/70 p-4">
          <div className="text-sm text-brand-navy">
            <strong>Bản nháp chưa lưu:</strong> {existingNewDraft.name}
            {existingNewDraft.city ? ` · ${existingNewDraft.city}` : ''} ({day(existingNewDraft.startDate)} – {day(existingNewDraft.endDate)})
          </div>
          <div className="flex items-center gap-2">
            <Button asChild size="sm" className="bg-brand-navy hover:bg-brand-navy-hover">
              <Link to="/trips/draft">
                Tiếp tục chỉnh sửa
                <ArrowRight size={15} />
              </Link>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-red-700 hover:bg-red-50 hover:text-red-800"
              onClick={() => setConfirmDiscardDraft(true)}
            >
              <Trash2 size={14} />
              Xóa bản nháp
            </Button>
          </div>
        </Card>
      )}

      <Feedback message={message} kind={message.startsWith('Đã') ? 'success' : 'error'} />
      <div className="mt-5">
        {data?.trips.length ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {data.trips.map(item => (
              <Card className="p-5" key={item.id}>
                <div className="flex items-start justify-between">
                  <span className="rounded-full bg-brand-teal-soft px-2.5 py-0.5 text-xs font-semibold text-brand-teal">
                    {item.source === 'demo-planner' ? 'Lịch trình AI' : 'Tạo thủ công'}
                  </span>
                  <StatusBadge status={item.status} />
                </div>
                <h2 className="mt-3 text-lg font-bold text-brand-navy">{item.name}</h2>
                <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-500">
                  <MapPin size={15} className="text-brand-teal" />
                  {item.city}
                </p>
                <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-500 tabular-nums">
                  <CalendarDays size={15} className="text-brand-teal" />
                  {day(item.startDate)} – {day(item.endDate)}
                </p>
                <p className="mt-3 text-sm text-slate-600 tabular-nums">
                  {item.adults + item.children} khách · <strong className="text-brand-navy">{currency(item.budget)}</strong>
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button asChild size="sm">
                    <Link to={`/trips/${item.id}`}>Xem &amp; sửa lịch</Link>
                  </Button>
                  <Button asChild variant="secondary" size="sm">
                    <Link to={`/trips/${item.id}/edit`}>Sửa thông tin</Link>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Chia sẻ ${item.name}`}
                    title={item.isShared ? 'Đang chia sẻ liên kết chỉ đọc' : 'Chia sẻ lịch trình'}
                    className={item.isShared ? 'text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800' : undefined}
                    onClick={() => setShareTripId(item.id)}
                  >
                    <Share2 size={16} />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={duplicatingId === item.id}
                    aria-label={`Sao chép ${item.name}`}
                    title="Sao chép lịch trình"
                    onClick={() => {
                      if (!user) return
                      setDuplicatingId(item.id)
                      setMessage('')
                      void api
                        .duplicateTrip(item.id)
                        .then(async cloned => {
                          await queryClient.invalidateQueries({ queryKey: queryKeys.myItineraries(user.id) })
                          setMessage('Đã tạo bản sao lịch trình.')
                          navigate(`/trips/${cloned.id}`)
                        })
                        .catch(err => setMessage(errorMessage(err)))
                        .finally(() => setDuplicatingId(null))
                    }}
                  >
                    <Copy size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Xóa ${item.name}`}
                    onClick={() => setDeleteId(item.id)}
                  >
                    <Trash2 size={16} />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState
            title="Chưa có chuyến đi"
            description="Tạo lịch trình thủ công hoặc dùng trợ lý AI để khởi tạo nhanh."
            action={
              <Button asChild>
                <Link to="/ai/trip-planner">Tạo bằng AI</Link>
              </Button>
            }
          />
        )}
      </div>

      {shareTrip && (
        <TripShareDialog
          key={shareTrip.id}
          trip={shareTrip}
          open={Boolean(shareTrip)}
          onOpenChange={open => { if (!open) setShareTripId(null) }}
          onShareChanged={next => {
            if (!user) return
            queryClient.setQueryData(
              queryKeys.myItineraries(user.id),
              (prev: { trips: Itinerary[]; stops: Stopover[]; activities: TravelActivity[] } | undefined) => {
                if (!prev) return prev
                return {
                  ...prev,
                  trips: prev.trips.map(item =>
                    item.id === shareTrip.id ? { ...item, ...next } : item,
                  ),
                }
              },
            )
          }}
        />
      )}

      <ConfirmDialog
        open={confirmDiscardDraft}
        onOpenChange={setConfirmDiscardDraft}
        title="Xóa bản nháp chưa lưu?"
        description="Bản nháp lịch trình tạm thời sẽ bị xóa khỏi phiên làm việc hiện tại. Các chuyến đi đã lưu không bị ảnh hưởng."
        cancelLabel="Giữ lại"
        confirmLabel="Xóa bản nháp"
        onConfirm={() => {
          clearDraft()
          setConfirmDiscardDraft(false)
          setMessage('Đã xóa bản nháp chưa lưu.')
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={open => { if (!open) setDeleteId(null) }}
        title="Xóa chuyến đi?"
        description={
          trip
            ? `Xóa ${trip.name} sẽ xóa điểm dừng và hoạt động. Booking đã phát sinh vẫn còn hiệu lực.`
            : ''
        }
        cancelLabel="Giữ lại"
        confirmLabel="Xóa chuyến đi"
        onConfirm={async () => {
          try {
            await api.deleteTrip(user?.id ?? '', deleteId ?? '')
            if (useTripDraftStore.getState().draftKey === deleteId) clearDraft()
            setDeleteId(null)
            setMessage('Đã xóa chuyến đi.')
            await queryClient.invalidateQueries({ queryKey: queryKeys.myItineraries(user?.id) })
          } catch (deleteError) {
            setMessage(errorMessage(deleteError))
          }
        }}
      />
    </div>
  )
}
