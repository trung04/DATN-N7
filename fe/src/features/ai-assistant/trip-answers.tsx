import { forwardRef, useEffect, useImperativeHandle, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import type { TripAnswerEntry, TripAnswersHandle } from './types'
import { experienceOptions, extraHoiAnExperiences, hoiAnExperiences } from './experience-options'
import { suggestionChipClass } from './suggestion-styles'

const DEFAULT_CITY_OPTIONS = ['Đà Nẵng', 'Hội An', 'Huế']

const groups = [
  { key: 'city', question: 'Bạn muốn đi đâu?', label: 'Điểm đến', options: DEFAULT_CITY_OPTIONS },
  { key: 'days', question: 'Bạn muốn đi trong mấy ngày?', label: 'Số ngày đi', options: ['1 ngày', '2 ngày', '3 ngày'] },
  {
    key: 'interests',
    question: 'Bạn thích những trải nghiệm nào?',
    label: 'Sở thích',
    options: experienceOptions(),
    multi: true,
  },
  { key: 'pace', question: 'Bạn muốn chuyến đi có nhịp độ như thế nào?', label: 'Nhịp độ du lịch', options: ['Thư thả', 'Cân bằng', 'Khám phá tối đa'] },
]

const chip = suggestionChipClass

export const TripAnswers = forwardRef<
  TripAnswersHandle,
  { busy: boolean; onChange: (entries: TripAnswerEntry[]) => void; onOther?: () => void; knownCity?: string; knownDays?: boolean; paceOnly?: boolean; cityOptions?: readonly string[] }
>(function TripAnswers({ busy, onChange, onOther, knownCity, knownDays, paceOnly = false, cityOptions }, ref) {
  const resolvedCityOptions = cityOptions?.length ? cityOptions : DEFAULT_CITY_OPTIONS
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, boolean>>({})
  const [showAllExperiences, setShowAllExperiences] = useState(false)
  const city = knownCity || answers.city?.[0] || ''
  const isHoiAn = city.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase() === 'hoi an'
  const cityExperiences = isHoiAn
    ? [...hoiAnExperiences.slice(0, 3), ...extraHoiAnExperiences.filter(option => showAllExperiences || answers.interests?.includes(option)), hoiAnExperiences[3]]
    : experienceOptions(city).filter((option, index) => showAllExperiences || index < 5 || answers.interests?.includes(option))

  const choose = (key: string, value: string, multi = false) =>
    setAnswers(current => ({
      ...current,
      [key]: multi
        ? current[key]?.includes(value)
          ? current[key]!.filter(item => item !== value)
          : [...(current[key] ?? []), value]
        : current[key]?.includes(value)
          ? []
          : [value],
    }))

  const entries: TripAnswerEntry[] = [
    ...Object.keys(other)
      .filter(key => other[key])
      .map(key => ({
        key: `other:${key}`,
        label: groups.find(group => group.key === key)!.label,
        value: key === 'pace' ? 'Tùy chỉnh' : 'Khác',
        custom: true,
      })),
    ...groups.flatMap(group => {
      const values = answers[group.key] ?? []
      return values.length ? [{ key: group.key, label: group.label, value: values.join(', ') }] : []
    }),
  ]

  const signature = JSON.stringify(entries)
  useEffect(() => {
    onChange(JSON.parse(signature) as TripAnswerEntry[])
  }, [signature, onChange])

  useImperativeHandle(ref, () => ({
    clear: () => {
      setAnswers({})
      setOther({})
      setShowAllExperiences(false)
    },
    remove: key => {
      if (key.startsWith('other:')) {
        setOther(current => ({ ...current, [key.slice(6)]: false }))
      } else {
        setAnswers(current => ({ ...current, [key]: [] }))
      }
    },
  }))

  return (
    <div aria-label="Câu hỏi cho chuyến đi" className="space-y-5 bg-white py-1">
      {groups.filter(group => (!paceOnly || group.key === 'pace') && !(group.key === 'city' && knownCity) && !(group.key === 'days' && knownDays)).map(group => (
        <section key={group.key} className="space-y-3">
          <h4 className="text-base font-semibold leading-6 text-brand-navy">{paceOnly ? 'Bạn muốn đổi nhịp độ chuyến đi như thế nào?' : group.key === 'interests' && isHoiAn ? 'Bạn muốn khám phá gì ở Hội An?' : group.question}</h4>
          <div className={group.key === 'interests' && isHoiAn
            ? 'flex flex-wrap gap-x-2.5 gap-y-2'
            : 'flex flex-wrap gap-x-2.5 gap-y-2'}>
            {(group.key === 'interests' ? cityExperiences : group.key === 'city' ? resolvedCityOptions : group.options).map(option => {
              const pressed = answers[group.key]?.includes(option) ?? false
              return (
                <button
                  key={option}
                  type="button"
                  disabled={busy}
                  className={isHoiAn && group.key === 'interests' && option === hoiAnExperiences[3] ? `${chip} min-w-0 basis-[calc(100%-8rem)]` : chip}
                  aria-pressed={pressed}
                  onClick={() => {
                    choose(group.key, option, Boolean(group.multi))
                    if (!group.multi) setOther(current => ({ ...current, [group.key]: false }))
                  }}
                >
                  {pressed ? <Check size={22} strokeWidth={1.5} className="shrink-0" /> : <Plus size={24} strokeWidth={1.3} className="shrink-0" />}
                  {option}
                </button>
              )
            })}
            <button
              type="button"
              className={chip}
              disabled={busy}
              aria-pressed={Boolean(other[group.key])}
              onClick={() => {
                setOther(current => (current[group.key] ? {} : { [group.key]: true }))
                if (!other[group.key]) onOther?.()
                if (!other[group.key] && !group.multi) {
                  setAnswers(current => ({ ...current, [group.key]: [] }))
                }
              }}
            >
              {other[group.key] ? <Check size={22} strokeWidth={1.5} /> : <Plus size={24} strokeWidth={1.3} />}
              {group.key === 'pace' ? 'Tùy chỉnh' : 'Khác'}
              <span className="sr-only">: {group.question}</span>
            </button>
          </div>
          {group.key === 'pace' && (
            <p className="text-xs leading-5 text-slate-500">
              Thư thả: 09:00–18:00, 2–3 điểm · Cân bằng: 09:00–20:00, 4–5 điểm · Khám phá tối đa: 08:00–22:00, 5–7 điểm/ngày. Giờ bạn chọn được ưu tiên. Bạn vẫn có thể thêm/bớt điểm hoặc nhập yêu cầu tùy chỉnh.
            </p>
          )}
          {group.key === 'interests' && (
            <button type="button" disabled={busy} aria-expanded={showAllExperiences}
              className="text-xs font-medium text-[#1E3A5F] underline underline-offset-2"
              onClick={() => setShowAllExperiences(current => !current)}>
              {showAllExperiences ? 'Thu gọn' : 'Xem thêm trải nghiệm'}
            </button>
          )}
        </section>
      ))}
    </div>
  )
})
