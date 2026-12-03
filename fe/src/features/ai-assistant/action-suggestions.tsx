import { useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import type { ChatActionValues, SuggestedChatAction } from '@/types/domain'

interface Props {
  actions: SuggestedChatAction[]
  busy: boolean
  disabledReason?: string
  onAction: (action: SuggestedChatAction, values: ChatActionValues) => Promise<void> | void
}

export function ActionSuggestions({ actions, busy, disabledReason, onAction }: Props) {
  const [active, setActive] = useState<SuggestedChatAction | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [start, setStart] = useState('08:00')
  const [end, setEnd] = useState('21:00')
  const [date, setDate] = useState('')
  const [sending, setSending] = useState(false)
  const disabled = busy || sending || Boolean(disabledReason)
  const perform = async (action: SuggestedChatAction, values: ChatActionValues) => {
    if (disabled) return
    setSending(true)
    try { await onAction(action, values) } finally { setSending(false) }
  }
  const open = (action: SuggestedChatAction) => {
    if (disabled) return
    if (action.kind === 'button') { void perform(action, {}); return }
    setActive(action)
    setSelected(Array.from({ length: action.minSelections }, () => ''))
    setStart(action.start ?? '08:00'); setEnd(action.end ?? '21:00'); setDate('')
  }
  const selectedValid = !active?.options.length || selected.every(Boolean) && new Set(selected).size === selected.length
  const valid = active && selectedValid && (active.kind !== 'date' || date) && (active.kind !== 'window' || start && end && start < end)
  const inputClass = 'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none'
  if (!actions.length) return null
  return (
    <section aria-label="Gợi ý hành động tiếp theo" className="mt-2 rounded-xl border border-blue-100 bg-blue-50/60 p-3">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#1E3A5F]"><Sparkles size={13} />AI có thể giúp gì tiếp?</p>
      <div className="flex flex-wrap gap-1.5">
        {actions.map(action => <button key={action.id} type="button" disabled={disabled} onClick={() => open(action)}
          className="rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-[#1E3A5F] transition hover:border-blue-400 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50">{action.label}</button>)}
      </div>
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
        {active.kind === 'window' && <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-xs text-slate-600"><span>Bắt đầu</span><input type="time" aria-label="Giờ bắt đầu" value={start} onChange={e => setStart(e.target.value)} disabled={disabled} className={inputClass} required /></label>
          <label className="space-y-1 text-xs text-slate-600"><span>Kết thúc</span><input type="time" aria-label="Giờ kết thúc" value={end} onChange={e => setEnd(e.target.value)} disabled={disabled} className={inputClass} required /></label>
        </div>}
        {active.kind === 'date' && <label className="block space-y-1 text-xs text-slate-600"><span>Ngày khởi hành</span><input type="date" aria-label="Ngày khởi hành" value={date} onChange={e => setDate(e.target.value)} className={inputClass} disabled={disabled} required /></label>}
        <p className="text-[11px] text-slate-500">{active.kind === 'window' ? 'Chỉ thay đổi ngày đã chọn; giữ các điểm và các ngày khác. Nếu không xếp vừa, lịch hiện tại được giữ nguyên.' : 'Dùng dữ liệu của lịch hiện tại. Tra cứu và so sánh không thay đổi lịch.'}</p>
        <button type="submit" disabled={!valid || disabled} className="rounded-lg bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">{active.kind === 'compare' ? 'So sánh' : active.kind === 'window' ? 'Áp dụng giờ mới' : 'Thực hiện'}</button>
      </form>}
    </section>
  )
}
