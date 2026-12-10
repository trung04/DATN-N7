import { forwardRef, useEffect, useImperativeHandle, useState } from 'react'
import { Check, Plus } from 'lucide-react'

const groups = [
  { key: 'city', question: 'Bạn muốn đi đâu?', label: 'Điểm đến', options: ['Đà Nẵng', 'Hội An', 'Huế'] },
  { key: 'days', question: 'Bạn muốn đi trong mấy ngày?', label: 'Số ngày đi', options: ['1 ngày', '2 ngày', '3 ngày'] },
  { key: 'party', question: 'Chuyến đi có bao nhiêu người?', label: 'Số người', options: ['1 người', '2 người', '4 người'] },
  { key: 'transport', question: 'Bạn di chuyển tại điểm đến bằng gì?', label: 'Phương tiện tại điểm đến', options: ['Ô tô', 'Đi bộ', 'Xe đạp'] },
  { key: 'window', question: 'Mỗi ngày bạn đi chơi từ mấy giờ đến mấy giờ?', label: 'Khung giờ tham quan mỗi ngày', options: ['08:00–18:00', '08:00–22:00', '09:00–20:00'] },
  { key: 'interests', question: 'Bạn thích những trải nghiệm nào?', label: 'Sở thích', options: ['Biển', 'Ẩm thực, hải sản', 'Chùa, tâm linh', 'Di tích, văn hóa', 'Ngắm cảnh, hoàng hôn', 'Yên tĩnh, nghỉ ngơi'], multi: true },
  { key: 'focus', question: 'Bạn muốn phân bổ thời gian thế nào?', label: 'Phân bổ thời gian', options: ['Tự phân bổ thời gian'] },
]
const chip = 'inline-flex max-w-full items-center gap-2 rounded-full border border-[#81958a] bg-white px-4 py-2.5 text-left text-sm leading-5 text-[#123c2c] transition hover:bg-[#f0f6f2] aria-pressed:border-[#123c2c] aria-pressed:bg-[#edf4ef] disabled:opacity-50'

export interface TripAnswerEntry { key: string; label: string; value: string; custom?: boolean }
export interface TripAnswersHandle { clear: () => void; remove: (key: string) => void }
export const TripAnswers = forwardRef<TripAnswersHandle, { busy: boolean; onChange: (entries: TripAnswerEntry[]) => void; onOther?: () => void }>(function TripAnswers({ busy, onChange, onOther }, ref) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, boolean>>({})
  const disabled = busy
  const choose = (key: string, value: string, multi = false) => setAnswers(current => ({ ...current, [key]: multi
    ? current[key]?.includes(value) ? current[key]!.filter(item => item !== value) : [...(current[key] ?? []), value]
    : current[key]?.includes(value) ? [] : [value] }))
  const entries = [
    ...Object.keys(other).filter(key => other[key]).map(key => ({key:`other:${key}`,label:groups.find(group=>group.key===key)!.label,value:'Khác',custom:true})),
    ...groups.flatMap(group => {
      const values = answers[group.key] ?? []
      return values.length ? [{ key: group.key, label: group.label, value: values.join(', ') }] : []
    }),
  ]
  const otherField = (key: string, question: string) => <>
    <button type="button" className={chip} disabled={disabled} aria-pressed={Boolean(other[key])} onClick={() => {
      setOther(current => current[key] ? {} : {[key]:true})
      if (!other[key]) onOther?.()
      if (!other[key] && !groups.find(group => group.key === key)?.multi) setAnswers(current => ({ ...current, [key]: [] }))
    }}>{other[key] ? <Check size={17} /> : <Plus size={17} />}Khác<span className="sr-only">: {question}</span></button>
  </>
  const signature = JSON.stringify(entries)
  useEffect(() => { onChange(JSON.parse(signature) as TripAnswerEntry[]) }, [signature, onChange])
  useImperativeHandle(ref, () => ({
    clear: () => { setAnswers({}); setOther({}) },
    remove: key => {
      if (key.startsWith('other:')) setOther(current => ({ ...current, [key.slice(6)]:false }))
      else setAnswers(current => ({ ...current, [key]: [] }))
    },
  }))
  return <div aria-label="Câu hỏi cho chuyến đi" className="space-y-6 rounded-2xl bg-white px-1 py-3">
    <div><h3 className="font-semibold text-[#123c2c]">Cùng chuẩn bị chuyến đi của bạn</h3><p className="mt-1 text-xs leading-5 text-slate-500">Chọn các mục bạn đã biết rồi gửi một lần. Mục đã nói trong hội thoại có thể bỏ trống.</p></div>
    {groups.map(group => <section key={group.key} className="space-y-3"><h4 className="text-sm font-semibold text-[#123c2c]">{group.question}</h4><div className="flex flex-wrap gap-2">
      {group.options.map(option => <button key={option} type="button" disabled={disabled} className={chip} aria-pressed={answers[group.key]?.includes(option) ?? false} onClick={() => { choose(group.key, option, Boolean(group.multi)); if (!group.multi) setOther(current => ({ ...current, [group.key]: false })) }}>{answers[group.key]?.includes(option) ? <Check size={17} className="shrink-0" /> : <Plus size={17} className="shrink-0" />}{option}</button>)}
      {otherField(group.key, group.question)}
    </div></section>)}
  </div>
})
