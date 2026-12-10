import { forwardRef, useEffect, useImperativeHandle, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import type { TripAnswerEntry, TripAnswersHandle } from './types'

const groups = [
  { key: 'city', question: 'Bạn muốn đi đâu?', label: 'Điểm đến', options: ['Đà Nẵng', 'Hội An', 'Huế'] },
  { key: 'days', question: 'Bạn muốn đi trong mấy ngày?', label: 'Số ngày đi', options: ['1 ngày', '2 ngày', '3 ngày'] },
  { key: 'party', question: 'Chuyến đi có bao nhiêu người?', label: 'Số người', options: ['1 người', '2 người', '4 người'] },
  { key: 'transport', question: 'Bạn di chuyển tại điểm đến bằng gì?', label: 'Phương tiện', options: ['Ô tô', 'Đi bộ', 'Xe đạp'] },
  { key: 'window', question: 'Mỗi ngày bạn đi chơi từ mấy giờ?', label: 'Khung giờ', options: ['08:00–18:00', '08:00–22:00', '09:00–20:00'] },
  {
    key: 'interests',
    question: 'Bạn thích những trải nghiệm nào?',
    label: 'Sở thích',
    options: ['Biển', 'Ẩm thực, hải sản', 'Chùa, tâm linh', 'Di tích, văn hóa', 'Ngắm cảnh, hoàng hôn', 'Yên tĩnh, nghỉ ngơi'],
    multi: true,
  },
  { key: 'focus', question: 'Bạn muốn phân bổ thời gian thế nào?', label: 'Phân bổ thời gian', options: ['Tự phân bổ thời gian'] },
]

const chip =
  'inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-left text-xs font-medium leading-5 text-[#1E3A5F] transition hover:border-[#1E3A5F] hover:bg-[#EAF0F6] aria-pressed:border-[#1E3A5F] aria-pressed:bg-[#EAF0F6] disabled:opacity-50'

export const TripAnswers = forwardRef<
  TripAnswersHandle,
  { busy: boolean; onChange: (entries: TripAnswerEntry[]) => void; onOther?: () => void }
>(function TripAnswers({ busy, onChange, onOther }, ref) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, boolean>>({})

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
        value: 'Khác',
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
    <div aria-label="Câu hỏi cho chuyến đi" className="space-y-4 rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-3">
      <div>
        <h3 className="text-sm font-semibold text-[#1E3A5F]">Cùng chuẩn bị chuyến đi của bạn</h3>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          Chọn nhanh các mục bạn đã biết rồi gửi một lần, hoặc nhập trực tiếp bên dưới.
        </p>
      </div>
      {groups.map(group => (
        <section key={group.key} className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-700">{group.question}</h4>
          <div className="flex flex-wrap gap-1.5">
            {group.options.map(option => {
              const pressed = answers[group.key]?.includes(option) ?? false
              return (
                <button
                  key={option}
                  type="button"
                  disabled={busy}
                  className={chip}
                  aria-pressed={pressed}
                  onClick={() => {
                    choose(group.key, option, Boolean(group.multi))
                    if (!group.multi) setOther(current => ({ ...current, [group.key]: false }))
                  }}
                >
                  {pressed ? <Check size={13} className="shrink-0" /> : <Plus size={13} className="shrink-0" />}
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
              {other[group.key] ? <Check size={13} /> : <Plus size={13} />}
              Khác
              <span className="sr-only">: {group.question}</span>
            </button>
          </div>
        </section>
      ))}
    </div>
  )
})
