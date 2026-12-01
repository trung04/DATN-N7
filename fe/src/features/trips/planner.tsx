import { DateField } from '@/components/ui/date-input'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AlertTriangle, ArrowRight, MapPin, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, ErrorState, Feedback, FormField, LoadingState } from '@/components/common'
import { useMyPreference, usePublicPlaceOptions } from '@/hooks/data'
import { travelImage } from '@/lib/travel-images'
import { errorMessage, nights, todayPlus } from '@/lib/utils'
import { repo, isMock } from '@/services'
import { useSession } from '@/stores/session'
import { useTripDraftStore } from '@/stores/trip-draft'
import type { PlannerInput } from '@/types/domain'
import { detectFormPromptConflicts } from './draft-merge'

const interests = ['Biển', 'Thiên nhiên', 'Ẩm thực', 'Văn hóa', 'Mua sắm', 'Nghỉ dưỡng', 'Khám phá']
const defaultInput: PlannerInput = {
  city: 'Đà Nẵng',
  startDate: todayPlus(7),
  endDate: todayPlus(9),
  adults: 2,
  children: 0,
  budget: 6000000,
  interests: ['Biển', 'Ẩm thực'],
  style: 'Cân bằng',
  note: '',
}

export function PlannerPage() {
  const [params] = useSearchParams()
  const { data: catalog, isLoading: catalogLoading, error: catalogError } = usePublicPlaceOptions()
  const { data: preferences } = useMyPreference()
  const user = useSession(s => s.user)
  const plannerSeedPois = useSession(s => s.plannerSeedPois)
  const setPlannerSeedPois = useSession(s => s.setPlannerSeedPois)
  const existingNewDraft = useTripDraftStore(s => (s.mode === 'new' && s.trip ? s.trip : null))
  const initFromAiPreview = useTripDraftStore(s => s.initFromAiPreview)
  const navigate = useNavigate()

  const [form, setForm] = useState<PlannerInput>(() => {
    const seedCity = params.get('city') || plannerSeedPois[0]?.city
    return {
      ...defaultInput,
      ...(seedCity ? { city: seedCity } : {}),
    }
  })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [messageKind, setMessageKind] = useState<'error' | 'success'>('error')

  const cityOptions = useMemo(
    () => [...new Set([form.city, ...(catalog?.cities ?? [])].filter(Boolean))],
    [catalog?.cities, form.city],
  )
  const conflicts = useMemo(
    () => detectFormPromptConflicts(form, cityOptions),
    [cityOptions, form],
  )

  const set = <K extends keyof PlannerInput>(key: K, value: PlannerInput[K]) =>
    setForm(prev => ({ ...prev, [key]: value }))
  const tell = (value: string, kind: 'error' | 'success' = 'error') => {
    setMessage(value)
    setMessageKind(kind)
  }

  const applyAllConflictPatches = () => {
    setForm(prev => {
      let next = { ...prev }
      for (const conflict of conflicts) {
        next = { ...next, ...conflict.patch }
      }
      return next
    })
  }

  const generate = async () => {
    if (!isMock && !user) {
      navigate('/dang-nhap?returnTo=' + encodeURIComponent('/ai/trip-planner'))
      return
    }
    if (!isMock && user?.role !== 'tourist') {
      tell('Vui lòng dùng tài khoản du khách để tạo lịch trình bằng AI.')
      return
    }
    const duration = nights(form.startDate, form.endDate) + 1
    if (
      !form.city.trim() ||
      form.startDate < todayPlus(0) ||
      duration < 1 ||
      duration > 10 ||
      form.adults < 1 ||
      form.children < 0 ||
      form.budget <= 0
    ) {
      tell('Kiểm tra điểm đến, ngày đi (tối đa 10 ngày), số khách và ngân sách.')
      return
    }

    setBusy(true)
    setMessage('')
    try {
      const seedNames = plannerSeedPois
        .filter(poi => poi.city.toLowerCase() === form.city.toLowerCase())
        .map(poi => poi.name)
      const seedText = seedNames.length
        ? `Ưu tiên ghé qua: ${seedNames.join(', ')}.`
        : ''
      const combinedNote = [seedText, form.note.trim()].filter(Boolean).join(' ')
      const planner: PlannerInput = { ...form, note: combinedNote }
      const userPrompt = `Lập lịch trình ${form.city} từ ${form.startDate} đến ${form.endDate} cho ${form.adults} người lớn${form.children ? ` và ${form.children} trẻ em` : ''}. Sở thích: ${form.interests.join(', ')}. Phong cách: ${form.style}. ${combinedNote}`.trim()

      const result = await repo.chat({
        intent: 'trip_planning',
        planner,
        message: userPrompt,
      })

      if (result.result.type !== 'trip_preview' || !result.result.preview) {
        tell(result.message || 'AI cần thêm thông tin để lập lịch trình. Vui lòng kiểm tra lại yêu cầu.', 'error')
        return
      }

      const ownerKey = user?.id ?? 'guest'
      initFromAiPreview(ownerKey, result.result.preview, {
        conversationId: result.conversationId,
        userPrompt,
        assistantMessage: result.message,
        degraded: result.degraded,
        interests: form.interests,
      })
      setPlannerSeedPois([])
      navigate('/trips/draft')
    } catch (error) {
      tell(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-white">
      <section className="container-app pt-8 md:pt-10">
        <div className="relative overflow-hidden rounded-[28px] bg-[#1E3A5F] text-white">
          {travelImage(form.city) && (
            <img
              src={travelImage(form.city)}
              alt={'Ảnh ' + form.city}
              className="absolute inset-0 h-full w-full object-cover opacity-45"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-[#102947]/95 via-[#173858]/85 to-[#173858]/30" />
          <div className="relative max-w-3xl px-6 py-10 sm:px-10 md:py-12">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-semibold">
              <Sparkles size={15} />
              Trợ lý lập lịch trình AI
            </span>
            <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              Tạo bản nháp lịch trình bằng AI
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-white/90 sm:text-base">
              Nhập nhu cầu chuyến đi để AI tạo nhanh bản nháp. Sau đó bạn sẽ chỉnh sửa trực tiếp cùng bản đồ, khay lịch trình và chatbot trước khi bấm lưu.
            </p>
            <div className="mt-5 flex flex-wrap gap-2 text-xs text-white/90">
              <span className="rounded-full bg-white/15 px-3 py-1.5">01 · Nhập nhu cầu</span>
              <span className="rounded-full bg-white/15 px-3 py-1.5">02 · Sửa bản nháp cùng Map & Chatbot</span>
              <span className="rounded-full bg-white/15 px-3 py-1.5">03 · Bấm Lưu khi ưng ý</span>
            </div>
          </div>
        </div>
      </section>

      <div className="container-app section-pad max-w-4xl">
        {existingNewDraft && (
          <Card className="mb-6 flex flex-wrap items-center justify-between gap-3 border-[#1E3A5F]/30 bg-[#EAF0F6]/70 p-4">
            <div className="text-sm text-[#1E3A5F]">
              <strong>Bạn đang có một bản nháp chưa lưu:</strong> {existingNewDraft.name} ({existingNewDraft.city})
            </div>
            <Button asChild size="sm" className="bg-[#1E3A5F] hover:bg-[#294E7B]">
              <Link to="/trips/draft">
                Mở lại bản nháp
                <ArrowRight size={15} />
              </Link>
            </Button>
          </Card>
        )}

        <section
          aria-labelledby="planner-form-title"
          className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5 shadow-sm sm:p-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3EDF4] text-[#1E3A5F]">
                <MapPin size={19} />
              </div>
              <div>
                <h2 id="planner-form-title" className="text-xl font-semibold text-[#1E3A5F]">
                  Thiết kế chuyến đi
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Các thông số bên dưới làm cấu hình chuẩn cho bản nháp đầu tiên.
                </p>
              </div>
            </div>
            <Button asChild variant="secondary" size="sm">
              <Link to="/trips/new">Hoặc tạo thủ công</Link>
            </Button>
          </div>

          {plannerSeedPois.length > 0 && (
            <div className="mt-5 rounded-xl border border-[#1E3A5F]/20 bg-white p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#1E3A5F]">
                  Địa điểm mang từ trang Khám phá ({plannerSeedPois.length})
                </p>
                <button
                  type="button"
                  onClick={() => setPlannerSeedPois([])}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Bỏ tất cả
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {plannerSeedPois.map(poi => (
                  <span
                    key={poi.id}
                    className="inline-flex items-center gap-1 rounded-full bg-[#EAF0F6] px-2.5 py-1 text-xs font-medium text-[#1E3A5F]"
                  >
                    {poi.name}
                    <button
                      type="button"
                      aria-label={`Bỏ ${poi.name}`}
                      onClick={() =>
                        setPlannerSeedPois(plannerSeedPois.filter(item => item.id !== poi.id))
                      }
                      className="rounded-full hover:bg-[#1E3A5F]/15"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {catalogLoading ? (
            <LoadingState />
          ) : catalogError ? (
            <div className="mt-6">
              <ErrorState message={errorMessage(catalogError)} />
            </div>
          ) : (
            <>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <FormField label="Điểm đến">
                  <select value={form.city} onChange={e => set('city', e.target.value)}>
                    {cityOptions.map(city => (
                      <option key={city}>{city}</option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Phong cách">
                  <select value={form.style} onChange={e => set('style', e.target.value)}>
                    <option>Tiết kiệm</option>
                    <option>Cân bằng</option>
                    <option>Thoải mái</option>
                    <option>Nghỉ dưỡng</option>
                  </select>
                </FormField>
                <DateField
                  label="Ngày bắt đầu"
                  min={todayPlus(0)}
                  value={form.startDate}
                  onChange={value => set('startDate', value)}
                />
                <DateField
                  label="Ngày kết thúc"
                  min={form.startDate}
                  value={form.endDate}
                  onChange={value => set('endDate', value)}
                />
                <FormField label="Người lớn">
                  <input
                    type="number"
                    min="1"
                    max="12"
                    value={form.adults}
                    onChange={e => set('adults', Number(e.target.value))}
                  />
                </FormField>
                <FormField label="Trẻ em">
                  <input
                    type="number"
                    min="0"
                    max="10"
                    value={form.children}
                    onChange={e => set('children', Number(e.target.value))}
                  />
                </FormField>
                <div className="sm:col-span-2">
                  <FormField label="Ngân sách dự kiến (VND)">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={form.budget}
                      onChange={e => set('budget', Number(e.target.value))}
                    />
                  </FormField>
                </div>
              </div>

              <fieldset className="mt-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <legend className="text-sm font-semibold text-slate-700">
                    Bạn thích trải nghiệm nào?
                  </legend>
                  {preferences?.preference && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setForm(prev => ({
                          ...prev,
                          interests: [
                            ...preferences.preference!.categories,
                            ...preferences.preference!.topics,
                          ].map(item => item.name),
                          budget: preferences.preference!.budget,
                          style: preferences.preference!.style,
                        }))
                      }
                    >
                      Dùng sở thích đã lưu
                    </Button>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {interests.map(value => (
                    <label
                      key={value}
                      className={
                        'cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#1E3A5F] ' +
                        (form.interests.includes(value)
                          ? 'border-[#1E3A5F] bg-[#EAF0F6] font-semibold text-[#1E3A5F]'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-[#8AA6BB]')
                      }
                    >
                      <input
                        className="sr-only"
                        type="checkbox"
                        checked={form.interests.includes(value)}
                        onChange={() =>
                          set(
                            'interests',
                            form.interests.includes(value)
                              ? form.interests.filter(x => x !== value)
                              : [...form.interests, value],
                          )
                        }
                      />
                      {value}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="mt-5">
                <FormField
                  label="Mong muốn thêm (tùy chọn)"
                  hint="Dùng để nêu nhịp độ, khung giờ hoặc địa điểm muốn ghé/tránh. Điểm đến, số ngày và số khách sẽ ưu tiên theo các ô Form ở trên."
                >
                  <textarea
                    value={form.note}
                    onChange={e => set('note', e.target.value)}
                    placeholder="Ví dụ: ưu tiên buổi sáng đi biển, không đi bảo tàng, đi từ 08:30 đến 17:30..."
                  />
                </FormField>
              </div>

              {conflicts.length > 0 && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        Phát hiện khác biệt giữa Form và ô &ldquo;Mong muốn thêm&rdquo;:
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {conflicts.map(conflict => (
                          <li key={conflict.field}>{conflict.message}</li>
                        ))}
                      </ul>
                      <p className="mt-1.5 text-amber-800">
                        Khi bấm Tạo lịch trình, hệ thống sẽ áp dụng theo giá trị của Form (hoặc bạn cập nhật Form khớp với ghi chú ngay bên dưới).
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="mt-2 h-7 border-amber-400 bg-white text-xs text-amber-900 hover:bg-amber-100"
                        onClick={applyAllConflictPatches}
                      >
                        Cập nhật Form theo ghi chú
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {message && (
                <div className="mt-4">
                  <Feedback message={message} kind={messageKind} />
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs leading-5 text-slate-500">
                  Kết quả mở ở chế độ bản nháp — bạn có thể chỉnh tay, trò chuyện với AI và chỉ lưu khi hài lòng.
                </p>
                <Button
                  size="lg"
                  disabled={busy}
                  onClick={() => void generate()}
                  className="bg-[#1E3A5F] hover:bg-[#294E7B]"
                >
                  <Sparkles size={18} />
                  {busy ? 'Đang tạo bản nháp lịch trình...' : 'Tạo lịch trình'}
                  <ArrowRight size={17} />
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
