import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { LoaderCircle, MessageCircle, Plus, Send, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { sendPlannerChat } from '@/services/api/client'
import { errorMessage, todayPlus } from '@/lib/utils'
import { toChatDraft } from './planner-chat'
import type { PlannerResult, User } from '@/types/domain'

export interface PlannerChatHandle { send: (text: string) => Promise<void> }
interface Props {
  user: User | null; initial?: PlannerResult['aiChat']; onPlan: (plan: PlannerResult) => void;
  onBusy: (busy: boolean) => void; onReset: () => void; onLogin: () => void;
}
const greeting = 'Bạn muốn đi đâu? Cho mình biết ngày khởi hành, số ngày và trải nghiệm yêu thích; mình sẽ hỏi thêm phần còn thiếu rồi xếp lịch cho bạn.'

export const PlannerChatPanel = forwardRef<PlannerChatHandle, Props>(function PlannerChatPanel({ user, initial, onPlan, onBusy, onReset, onLogin }, ref) {
  const [messages, setMessages] = useState([{ role: 'assistant', text: initial ? 'Lịch trình của bạn đang ở bên phải. Bạn muốn điều chỉnh ngày, địa điểm hay trải nghiệm nào?' : greeting }])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [context, setContext] = useState({ conversationId: initial?.conversationId, draftId: initial?.draftId, expectedVersion: initial?.version })
  const sending = useRef(false)
  const mounted = useRef(true)
  const request = useRef<AbortController | null>(null)
  const history = useRef<HTMLDivElement>(null)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; request.current?.abort(); onBusy(false) }
  }, [onBusy])
  useEffect(() => { if (history.current) history.current.scrollTop = history.current.scrollHeight }, [messages, busy])

  const send = async (value: string) => {
    const text = value.trim()
    if (!text || sending.current) return
    if (!user) { onLogin(); return }
    if (user.role !== 'tourist') return
    sending.current = true; setBusy(true); onBusy(true); setInput('')
    request.current = new AbortController()
    setMessages(previous => [...previous, { role: 'user', text }])
    try {
      const reply = await sendPlannerChat({ message: text, ...context }, request.current.signal)
      if (!mounted.current) return
      setMessages(previous => [...previous, { role: 'assistant', text: reply.message }])
      if (reply.status === 'new_trip') {
        onReset(); setContext({ conversationId: reply.conversationId, draftId: undefined, expectedVersion: undefined })
      } else {
        setContext(previous => ({ ...previous, conversationId: reply.conversationId,
          ...(reply.plan ? { draftId: reply.plan.id, expectedVersion: reply.plan.version } : {}) }))
        const plan = toChatDraft(reply, user.id)
        if (plan) onPlan(plan)
      }
    } catch (error) {
      if (!mounted.current) return
      setMessages(previous => [...previous, { role: 'assistant', text: errorMessage(error) }])
      setInput(text)
    } finally { sending.current = false; request.current = null; if (mounted.current) { setBusy(false); onBusy(false) } }
  }
  useImperativeHandle(ref, () => ({ send }))

  return <section aria-label="Trò chuyện lập lịch trình" className="flex h-[680px] max-h-[85vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#F8FAFC] shadow-sm lg:sticky lg:top-24">
    <div className="flex items-center gap-3 border-b border-slate-200 bg-white p-5">
      <div className="rounded-xl bg-[#E3EDF4] p-2.5 text-[#1E3A5F]"><MessageCircle size={22} /></div>
      <div className="min-w-0 flex-1"><h2 className="font-semibold text-[#1E3A5F]">Trợ lý hành trình</h2><p className="mt-0.5 text-xs text-slate-500">Cùng bạn lên kế hoạch cho từng ngày</p></div>
      <button type="button" aria-label="Bắt đầu chuyến đi mới" title="Chuyến đi mới" disabled={busy} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-40" onClick={() => { onReset(); setContext({ conversationId: undefined, draftId: undefined, expectedVersion: undefined }); setMessages([{ role: 'assistant', text: greeting }]); setInput('') }}><Plus size={20} /></button>
    </div>
    <div ref={history} role="log" aria-label="Nội dung hội thoại" aria-live="polite" className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
      {messages.map((message, index) => <div key={index} className={'flex ' + (message.role === 'user' ? 'justify-end' : 'justify-start')}><div className={'max-w-[94%] rounded-2xl px-4 py-3 text-sm leading-6 ' + (message.role === 'user' ? 'rounded-br-md bg-[#1E3A5F] text-white' : 'rounded-bl-md border border-slate-100 bg-white text-slate-700 shadow-sm')}><span className="mb-1 block text-[11px] font-semibold opacity-65">{message.role === 'user' ? 'Bạn' : 'Trợ lý hành trình'}</span><p className="whitespace-pre-wrap break-words">{message.text}</p></div></div>)}
      {busy && <div role="status" className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin" />Đang chuẩn bị hành trình…</div>}
    </div>
    <form className="border-t border-slate-200 bg-white p-4" onSubmit={event => { event.preventDefault(); void send(input) }}>
      {messages.length === 1 && <button type="button" disabled={busy} onClick={() => setInput(`Lập lịch Đà Nẵng 3 ngày từ ${todayPlus(7)}, 2 người, đi ô tô, từ 8h đến 20h. Tôi thích biển và ẩm thực, ưu tiên thời gian cho biển.`)} className="mb-3 flex items-center gap-2 rounded-xl border border-[#D6E1EB] px-3 py-2 text-left text-xs leading-5 text-[#1E3A5F] hover:bg-[#F0F5FA]"><Sparkles size={15} className="shrink-0" />Thử lên lịch Đà Nẵng, thích biển và ẩm thực</button>}
      {!user && <p className="mb-2 text-xs text-slate-500">Đăng nhập để trò chuyện và lưu hành trình của bạn.</p>}
      {user && user.role !== 'tourist' && <p className="mb-2 text-xs text-amber-700">Vui lòng sử dụng tài khoản du khách.</p>}
      <div className="flex items-end gap-2"><textarea aria-label="Tin nhắn cho trợ lý" placeholder="Bạn muốn chuyến đi như thế nào?" maxLength={2000} rows={2} value={input} disabled={busy} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(input) } }} className="min-h-20 flex-1 resize-none rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm" /><Button type="submit" aria-label="Gửi tin nhắn" disabled={busy || !input.trim() || (!!user && user.role !== 'tourist')} className="mb-1 h-11 w-11 shrink-0 p-0">{busy ? <LoaderCircle size={18} className="animate-spin" /> : <Send size={18} />}</Button></div>
      <p className="mt-2 text-[11px] text-slate-400">Enter để gửi · Shift + Enter để xuống dòng</p>
    </form>
  </section>
})
