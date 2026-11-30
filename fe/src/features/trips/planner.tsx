import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CalendarDays, Clock3, MapPin, PencilLine, Sparkles, Wallet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, Feedback, LoadingState } from '@/components/common'
import { travelImage } from '@/lib/travel-images'
import { addDay, currency, day, errorMessage, nights } from '@/lib/utils'
import { repo } from '@/services'
import { useSession } from '@/stores/session'
import { PlannerChatPanel, type PlannerChatHandle } from './planner-chat-panel'

export function PlannerPage() {
  const [params] = useSearchParams()
  const user = useSession(s => s.user)
  const draft = useSession(s => s.draft)
  const setDraft = useSession(s => s.setDraft)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const chat = useRef<PlannerChatHandle>(null)
  const [activeDay, setActiveDay] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [messageKind, setMessageKind] = useState<'error' | 'success'>('error')
  const form = { city: draft?.trip.city || params.get('city') || 'Đà Nẵng' }
  const tell = (value: string, kind: 'error' | 'success' = 'error') => { setMessage(value); setMessageKind(kind) }

  const save = async () => {
    if (!draft) return
    if (draft.aiChat) { await chat.current?.send('Lưu lịch trình vừa tạo'); return }
    if (!user || user.role !== 'tourist') { navigate('/dang-nhap?returnTo=' + encodeURIComponent('/ai/trip-planner')); return }
    setBusy(true)
    try {
      const trip = await repo.savePlannedTrip(user.id, draft)
      setDraft(null)
      await queryClient.invalidateQueries({ queryKey: ['my-itineraries', user.id] })
      navigate('/trips/' + trip.id)
    } catch (error) { tell(errorMessage(error)) } finally { setBusy(false) }
  }

  const days = draft ? Array.from({ length: Math.max(0, nights(draft.trip.startDate, draft.trip.endDate) + 1) }, (_, index) => addDay(draft.trip.startDate, index)) : []
  const selectedDate = days[Math.min(activeDay, days.length - 1)]
  const dayStops = draft?.stops.filter(stop => stop.start.startsWith(selectedDate ?? '')).sort((a, b) => a.start.localeCompare(b.start)) ?? []

  return <div className="bg-white">
    <section className="container-app pt-8 md:pt-12"><div className="relative overflow-hidden rounded-[28px] bg-[#1E3A5F] text-white">
      {travelImage(form.city) && <img src={travelImage(form.city)} alt={'Ảnh ' + form.city} className="absolute inset-0 h-full w-full object-cover opacity-50" />}
      <div className="absolute inset-0 bg-gradient-to-r from-[#102947]/95 via-[#173858]/85 to-[#173858]/30" />
      <div className="relative max-w-3xl px-6 py-12 sm:px-10 md:py-16 lg:px-14">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-semibold"><Sparkles size={15} />Trợ lý lập lịch trình</span>
        <h1 className="mt-5 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-5xl">Chuyến đi của bạn, theo cách bạn thích</h1>
        <p className="mt-4 max-w-xl text-base leading-7 text-white/90">Cho chúng tôi biết bạn muốn đi đâu. Công cụ sẽ chọn địa điểm trong danh mục, sắp xếp theo giờ mở cửa và giải thích từng gợi ý.</p>
        <div className="mt-6 flex flex-wrap gap-2 text-xs text-white/90"><span className="rounded-full bg-white/15 px-3 py-1.5">01 · Chọn nhu cầu</span><span className="rounded-full bg-white/15 px-3 py-1.5">02 · Xem lịch từng ngày</span><span className="rounded-full bg-white/15 px-3 py-1.5">03 · Tinh chỉnh & lưu</span></div>
      </div>
    </div></section>

    <div className="container-app section-pad grid items-start gap-7 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
      <PlannerChatPanel key={user?.id ?? 'guest'} ref={chat} user={user} initial={draft?.aiChat}
        onBusy={setBusy} onPlan={plan => { setDraft(plan); setActiveDay(0); setMessage('') }}
        onReset={() => { setDraft(null); setActiveDay(0); setMessage('') }}
        onLogin={() => navigate('/dang-nhap?returnTo=' + encodeURIComponent('/ai/trip-planner'))} />

      <section aria-live="polite" className="min-w-0">
        {message && <div className="mb-5"><Feedback message={message} kind={messageKind} /></div>}
        {busy && !draft ? <LoadingState label="Đang chọn địa điểm và sắp xếp theo giờ mở cửa..." /> : draft ? <>
          <Card className="overflow-hidden">
            <div className={travelImage(draft.trip.city) ? 'grid md:grid-cols-[minmax(0,1fr)_210px]' : ''}><div className="p-6 sm:p-7"><p className="text-xs font-bold uppercase tracking-[.15em] text-[#5D8BA5]">Lịch trình của bạn · bản nháp</p><h2 className="mt-2 text-2xl font-semibold text-[#1E3A5F]">{draft.trip.name}</h2><p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600"><CalendarDays size={16} />{day(draft.trip.startDate)} – {day(draft.trip.endDate)}<span>· {draft.trip.adults + draft.trip.children} khách</span></p><p className="mt-4 text-sm leading-6 text-slate-600">{draft.explanation}</p></div>{travelImage(draft.trip.city) && <img src={travelImage(draft.trip.city)} alt={'Ảnh ' + draft.trip.city} className="hidden h-full min-h-52 w-full object-cover md:block" />}</div>
            <div className="grid gap-4 border-t border-slate-100 bg-[#FBFCFE] p-6 sm:grid-cols-[1fr_auto] sm:items-center"><div>{draft.totalCost === null ? <><span className="text-sm text-slate-500">Ngân sách</span><p className="mt-1 text-2xl font-semibold text-[#1E3A5F]">{draft.trip.budget > 0 ? currency(draft.trip.budget) : 'Chưa đặt ngân sách'}</p><p className="mt-1 text-xs text-slate-600">Lịch gợi ý chưa có ước tính chi phí.</p></> : <><span className="text-sm text-slate-500">Tổng chi phí ước tính</span><p className="mt-1 text-2xl font-semibold text-[#1E3A5F]">{currency(draft.totalCost)}</p><p className={'mt-1 text-xs ' + (draft.totalCost > draft.trip.budget ? 'text-amber-800' : 'text-emerald-700')}>{draft.totalCost > draft.trip.budget ? 'Vượt ngân sách ' + currency(draft.totalCost - draft.trip.budget) : 'Trong ngân sách dự kiến ' + currency(draft.trip.budget)}</p></>}</div><Button disabled={busy} onClick={save}>{draft.aiChat ? 'Lưu lịch AI' : 'Lưu lịch trình'}<ArrowRight size={17} /></Button></div>
            {!!draft.warnings?.length && <details className="border-t border-slate-100 px-6 py-4 text-sm text-slate-700"><summary className="cursor-pointer font-semibold">Lưu ý về lịch gợi ý</summary><ul className="mt-2 list-disc space-y-1 pl-5">{draft.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
            {draft.costBreakdown && <div className="grid gap-3 border-t border-slate-100 px-6 py-5 text-sm sm:grid-cols-3"><CostPart label="Lưu trú" value={draft.costBreakdown.lodging} /><CostPart label="Ăn uống" value={draft.costBreakdown.food} /><CostPart label="Vé tham quan" value={draft.costBreakdown.activities} /></div>}
          </Card>
          <div className="mt-7 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-[#5D8BA5]">Khám phá theo ngày</p><h2 className="mt-1 text-2xl font-semibold text-[#1E3A5F]">Lịch trình từng ngày</h2></div><Button size="sm" variant="secondary" disabled={busy} onClick={() => void chat.current?.send('Lập lại lịch theo các yêu cầu đã thống nhất.')}><Sparkles size={16} />Tạo lại</Button></div>
          <div role="tablist" aria-label="Chọn ngày trong lịch trình" className="mt-4 flex gap-2 overflow-x-auto pb-2">{days.map((date, index) => <button key={date} role="tab" aria-selected={index === activeDay} className={'shrink-0 rounded-xl border px-4 py-2.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F] ' + (index === activeDay ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-[#EAF0F6]')} onClick={() => setActiveDay(index)}><strong className="block">Ngày {index + 1}</strong><span className="text-xs opacity-80">{day(date)}</span></button>)}</div>
          <div role="tabpanel" className="mt-3 grid gap-3">{dayStops.length ? dayStops.map(stop => {
            const activity = draft.activities.find(item => item.stopId === stop.id)
            return <Card key={stop.id} className="overflow-hidden"><div className="grid sm:grid-cols-[88px_minmax(0,1fr)]"><div className="flex items-center gap-2 bg-[#EAF0F6] px-5 py-3 text-sm font-semibold text-[#1E3A5F] sm:flex-col sm:justify-center sm:gap-0"><Clock3 size={16} className="sm:mb-2" /><span>{stop.start.slice(11, 16)}</span><span className="text-xs font-normal">đến {stop.end.slice(11, 16)}</span></div><div className="min-w-0 p-5"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-lg font-semibold text-[#1E3A5F]">{stop.name}</h3><p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><MapPin size={13} />{stop.address || 'Địa điểm trong lịch trình'}</p></div>{activity && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{activity.cost === null ? 'Chưa có giá' : activity.cost ? currency(activity.cost) + '/khách' : 'Miễn phí'}</span>}</div><p className="mt-3 text-sm leading-6 text-slate-600">{draft.reasons?.[stop.id] ?? stop.note}</p>{activity && !draft.aiChat && <label className="mt-4 flex items-center gap-2 text-sm text-slate-600"><PencilLine size={15} className="shrink-0" /><span className="sr-only">Tên hoạt động tại {stop.name}</span><input aria-label={'Tên hoạt động tại ' + stop.name} value={activity.name} onChange={event => setDraft({ ...draft, activities: draft.activities.map(item => item.id === activity.id ? { ...item, name: event.target.value } : item) })} /></label>}</div></div></Card>
          }) : <Card className="p-6 text-sm text-slate-500">Chưa có địa điểm phù hợp giờ mở cửa trong ngày này.</Card>}</div>
          <div className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-500"><Wallet size={15} className="mt-0.5 shrink-0" /><p>Chi phí chỉ hiển thị khi có dữ liệu. Bạn có thể yêu cầu đổi địa điểm hoặc giờ tham quan ngay trong khung chat.</p></div>
        </> : <Card className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center"><div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#EAF0F6] text-[#1E3A5F]"><CalendarDays size={28} /></div><h2 className="mt-5 text-xl font-semibold text-[#1E3A5F]">Lịch trình của bạn sẽ xuất hiện ở đây</h2><p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">Trò chuyện với trợ lý ở bên trái. Khi đủ thông tin, lịch trình sẽ hiện theo từng ngày tại đây.</p><Link to="/explore" className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-[#1E3A5F] hover:underline">Xem địa điểm trong danh mục <ArrowRight size={15} /></Link></Card>}
      </section>
    </div>
  </div>
}

function CostPart({ label, value }: { label: string; value: number }) {
  return <div className="flex justify-between gap-3 sm:block"><span className="text-slate-500">{label}</span><strong className="font-semibold text-[#1E3A5F] sm:mt-1 sm:block">{currency(value)}</strong></div>
}
