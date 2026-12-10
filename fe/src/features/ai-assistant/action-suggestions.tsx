import { useState } from 'react'
import { Check, Plus, X } from 'lucide-react'
import type { ChatActionValues, SuggestedChatAction } from '@/types/domain'

interface Props {
  actions: SuggestedChatAction[]
  busy: boolean
  disabledReason?: string
  onAction: (action: SuggestedChatAction, values: ChatActionValues) => Promise<void> | void
  onOther?: () => void
  onFreeText?: (message: string) => Promise<void> | void
}

export function ActionSuggestions({ actions, busy, disabledReason, onAction, onOther, onFreeText }: Props) {
  const [active, setActive] = useState<SuggestedChatAction | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [start, setStart] = useState('08:00')
  const [end, setEnd] = useState('21:00')
  const [date, setDate] = useState('')
  const [sending, setSending] = useState(false)
  const [interests, setInterests] = useState<string[]>([])
  const [month, setMonth] = useState('')
  const disabled = busy || sending || Boolean(disabledReason)
  const perform = async (action: SuggestedChatAction, values: ChatActionValues) => {
    if (disabled) return
    setSending(true)
    try { await onAction(action, values) } finally { setSending(false) }
  }
  const open = (action: SuggestedChatAction) => {
    if (disabled) return
    if (onFreeText && actions.every(item => /^Thích /.test(item.label))) {
      setInterests(current => current.includes(action.label) ? current.filter(label => label !== action.label) : [...current, action.label])
      return
    }
    if (action.kind === 'button') { void perform(action, {}); return }
    setActive(action)
    setSelected(Array.from({ length: action.minSelections }, () => ''))
    setStart(action.start ?? '08:00'); setEnd(action.end ?? '21:00'); setDate('')
  }
  const selectedValid = !active?.options.length || selected.every(Boolean) && new Set(selected).size === selected.length
  const valid = active && selectedValid && (active.kind !== 'date' || date) && (active.kind !== 'window' || start && end && start < end)
  const inputClass = 'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none'
  const labels = actions.map(action => action.label).join(' ')
  const multipleInterests = Boolean(onFreeText && actions.every(action => /^Thích /.test(action.label)))
  const months = Array.from({ length: 3 }, (_, offset) => {
    const now = new Date(), first = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    return { value: `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`, label: `Tháng ${first.getMonth() + 1} năm ${first.getFullYear()}` }
  })
  const question = actions.some(action => action.kind === 'date') ? 'Bạn dự định khởi hành khi nào?'
    : actions.some(action => action.kind === 'window') && actions.length === 1 ? 'Mỗi ngày bạn muốn đi chơi trong khung giờ nào?'
    : /Tự phân bổ|Ưu tiên/.test(labels) ? 'Bạn muốn dành nhiều thời gian hơn cho trải nghiệm nào?'
    : actions.every(action => /^Thích /.test(action.label)) ? 'Bạn thích trải nghiệm nào cho chuyến đi?'
    : actions.every(action => /^(Ô tô|Đi bộ|Xe đạp)$/.test(action.label)) ? 'Bạn di chuyển tại điểm đến bằng gì?'
    : actions.every(action => /^\d+ ngày$/.test(action.label)) ? 'Bạn muốn đi trong mấy ngày?'
    : actions.every(action => /^\d+ người$/.test(action.label)) ? 'Chuyến đi có bao nhiêu người?'
    : actions.every(action => ['Đà Nẵng', 'Hội An'].includes(action.label)) ? 'Bạn muốn đến đâu?'
    : 'Bạn muốn làm gì tiếp với lịch trình?'
  const chipClass = 'inline-flex max-w-full items-center gap-2 rounded-full border border-[#81958a] bg-white px-4 py-3 text-left text-sm leading-5 text-[#123c2c] transition hover:border-[#123c2c] hover:bg-[#f0f6f2] disabled:cursor-not-allowed disabled:opacity-50'
  if (!actions.length) return null
  return (
    <section aria-label="Gợi ý hành động tiếp theo" className="mt-3 space-y-3 rounded-2xl bg-white p-3">
      <p className="text-sm font-semibold leading-6 text-[#123c2c]">{question}</p>
      <div className="flex flex-wrap gap-2">
        {actions.map(action => <button key={action.id} type="button" disabled={disabled} onClick={() => open(action)}
          aria-pressed={multipleInterests ? interests.includes(action.label) : undefined}
          aria-expanded={action.kind === 'button' ? undefined : active?.id === action.id}
          className={chipClass + ' aria-pressed:border-[#123c2c] aria-pressed:bg-[#edf4ef]'}>{active?.id === action.id || interests.includes(action.label) ? <Check size={18} className="shrink-0" /> : <Plus size={18} className="shrink-0" />}<span>{action.label}</span></button>)}
        {onOther && <button type="button" disabled={disabled} className={chipClass} onClick={() => { setActive(null); onOther() }}><Plus size={18} />Khác</button>}
      </div>
      {multipleInterests && interests.length > 0 && <button type="button" disabled={disabled} className="rounded-full bg-[#123c2c] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50" onClick={async () => {
        if (disabled || !onFreeText) return
        setSending(true)
        try { await onFreeText(`Tôi thích ${interests.map(label => label.replace(/^Thích /, '')).join(', ')}`); setInterests([]) } finally { setSending(false) }
      }}>Tiếp tục với {interests.length} sở thích</button>}
      {disabledReason && <p className="mt-2 text-xs text-amber-800">{disabledReason}</p>}
      {active && <form className="mt-3 space-y-2 border-t border-blue-100 pt-3" onSubmit={event => {
        event.preventDefault(); if (!valid || disabled) return
        void perform(active, {
          ...(active.options.length ? { selectedIds: selected } : {}),
          ...(active.kind === 'window' ? { start, end } : {}),
          ...(active.kind === 'date' ? { date } : {}),
        })
      }}>
        <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold text-slate-800">{active.label}</p>
          <button type="button" onClick={() => setActive(null)} disabled={disabled} aria-label="Đóng lựa chọn" className="text-slate-500"><X size={15} /></button></div>
        {active.options.length > 0 && selected.map((value, index) => <label key={index} className="block space-y-1 text-xs text-slate-600">
          <span>{active.kind === 'compare' ? `Địa điểm ${index + 1}` : 'Chọn trong lịch hiện tại'}</span>
          {index >= active.minSelections && <button type="button" disabled={disabled} onClick={() => setSelected(current => current.filter((_, i) => i !== index))} className="ml-2 text-blue-700">Bỏ lựa chọn</button>}
          <select aria-label={active.kind === 'compare' ? `Địa điểm ${index + 1}` : 'Chọn trong lịch hiện tại'} value={value} disabled={disabled} className={inputClass}
            onChange={event => setSelected(current => current.map((item, i) => i === index ? event.target.value : item))}>
            <option value="">Chọn…</option>
            {active.options.map(option => <option key={option.id} value={option.id} disabled={selected.some((id, i) => i !== index && id === option.id)}>{option.label}</option>)}
          </select>
        </label>)}
        {active.kind === 'compare' && selected.length < active.maxSelections && <button type="button" disabled={disabled} onClick={() => setSelected(current => [...current, ''])} className="text-xs font-medium text-blue-700">+ Thêm địa điểm so sánh</button>}
        {active.kind === 'window' && <div className="flex flex-wrap gap-2">{[['08:00','18:00'],['08:00','22:00'],['09:00','20:00']].map(([from,to]) => <button key={[from,to].join('-')} type="button" disabled={disabled} aria-pressed={start===from && end===to} onClick={() => { setStart(from!); setEnd(to!) }} className="rounded-full border border-slate-300 px-3 py-2 text-xs text-[#123c2c] aria-pressed:border-[#123c2c] aria-pressed:bg-[#edf4ef]">{from}–{to}</button>)}</div>}
        {active.kind === 'window' && <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-xs text-slate-600"><span>Bắt đầu</span><input type="time" aria-label="Giờ bắt đầu" value={start} onChange={e => setStart(e.target.value)} disabled={disabled} className={inputClass} required /></label>
          <label className="space-y-1 text-xs text-slate-600"><span>Kết thúc</span><input type="time" aria-label="Giờ kết thúc" value={end} onChange={e => setEnd(e.target.value)} disabled={disabled} className={inputClass} required /></label>
        </div>}
        {active.kind === 'date' && <>
          <div className="flex flex-wrap gap-2">{months.map(item => <button key={item.value} type="button" disabled={disabled} aria-pressed={month === item.value} className={chipClass + ' aria-pressed:bg-[#edf4ef]'} onClick={() => { setMonth(item.value); setDate('') }}><Plus size={16} />{item.label}</button>)}</div>
          <label className="block space-y-1 text-xs text-slate-600"><span>Chọn ngày khởi hành cụ thể{month ? ` trong tháng ${month.slice(5)}/${month.slice(0, 4)}` : ''}</span><input type="date" aria-label="Ngày khởi hành" min={month ? `${month}-01` : undefined} max={month ? `${month}-${new Date(Number(month.slice(0,4)), Number(month.slice(5)), 0).getDate()}` : undefined} value={date} onChange={e => setDate(e.target.value)} className={inputClass} disabled={disabled} required /></label>
          {month && <button type="button" disabled={disabled} onClick={() => { setMonth(''); setDate('') }} className="text-xs text-[#123c2c] underline">Chọn tháng khác</button>}
        </>}
        <p className="text-[11px] text-slate-500">{active.kind === 'window' ? 'Chỉ thay đổi ngày đã chọn; giữ các điểm và các ngày khác. Nếu không xếp vừa, lịch hiện tại được giữ nguyên.' : 'Dùng dữ liệu của lịch hiện tại. Tra cứu và so sánh không thay đổi lịch.'}</p>
        <button type="submit" disabled={!valid || disabled} className="rounded-lg bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">{active.kind === 'compare' ? 'So sánh' : active.kind === 'window' ? 'Áp dụng giờ mới' : 'Thực hiện'}</button>
      </form>}
    </section>
  )
}

