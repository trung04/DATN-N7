import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, RotateCcw, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AssistantMessage } from './types'
import { ActionSuggestions } from './action-suggestions'
import { TripAnswers, type TripAnswerEntry, type TripAnswersHandle } from './trip-answers'
import type { ChatActionValues, SuggestedChatAction } from '@/types/domain'

interface Props {
  title?: string
  subtitle?: string
  placeholder?: string
  quickChips: string[]
  messages: AssistantMessage[]
  busy: boolean
  activeResultTurnId?: string | null
  headerAddon?: ReactNode
  emptyGuide?: ReactNode
  collectTripAnswers?: boolean
  footerNote?: ReactNode
  onSend: (message: string) => Promise<void> | void
  onAction?: (action: SuggestedChatAction, values: ChatActionValues) => Promise<void> | void
  actionDisabledReason?: string
  onReset: () => void
  onClose?: () => void
  onOpenResultTurn?: (turnId: string) => void
  className?: string
}

export function TravelAssistantChatPanel({
  title = 'Trợ lý AI',
  subtitle,
  placeholder = 'Hỏi bất cứ điều gì về điểm đến, ẩm thực, trải nghiệm...',
  quickChips,
  messages,
  busy,
  activeResultTurnId,
  headerAddon,
  emptyGuide,
  collectTripAnswers = false,
  footerNote,
  onSend,
  onAction,
  actionDisabledReason,
  onReset,
  onClose,
  onOpenResultTurn,
  className = '',
}: Props) {
  const [draft, setDraft] = useState('')
  const [tripAnswers, setTripAnswers] = useState<TripAnswerEntry[]>([])
  const answersRef = useRef<TripAnswersHandle>(null)
  const [resetNotice, setResetNotice] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const resetTimerRef = useRef<number | null>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' })
  }, [messages.length, busy])

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
    }
  }, [])

  const submit = async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || busy) return
    setDraft('')
    setResetNotice('')
    await onSend(trimmed)
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    void sendComposer()
  }
  const sendComposer = async () => {
    if (busy) return
    const selected = collectTripAnswers ? tripAnswers : []
    const known = selected.filter(entry => !entry.custom)
    const custom = selected.find(entry => entry.custom)
    const freeText = draft.trim() ? (custom ? `${custom.label}: ${draft.trim()}` : draft.trim()) : ''
    const message = [known.length ? 'Yêu cầu lập lịch trình của tôi:\n' + known.map(entry => `${entry.label}: ${entry.value}.`).join('\n') : '', freeText].filter(Boolean).join('\n')
    if (!message) return
    answersRef.current?.clear()
    setTripAnswers([])
    try { await submit(message) }
    catch { setDraft(message) }
  }

  const handleReset = () => {
    setDraft('')
    answersRef.current?.clear()
    setTripAnswers([])
    onReset()
    setResetNotice('Đã bắt đầu hội thoại mới.')
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
    resetTimerRef.current = window.setTimeout(() => setResetNotice(''), 2200)
  }

  const appendChip = (chip: string) => {
    const clean = chip.replace(/^\+\s*/, '').trim()
    setDraft(current => (current.trim() ? `${current.trim()}, ${clean.toLowerCase()}` : clean))
  }

  const hasContentToReset = messages.length > 0 || Boolean(draft.trim()) || busy
  const latestAssistantId = [...messages].reverse().find(item => item.role === 'assistant')?.id

  return (
    <aside
      aria-label={title}
      className={
        'relative flex min-h-[540px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:h-full lg:min-h-0 ' +
        className
      }
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1E3A5F] text-white">
            <Sparkles size={15} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="truncate text-[11px] text-slate-500">{subtitle}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!hasContentToReset}
            className="h-8 gap-1 px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-[#1E3A5F] disabled:opacity-40"
            aria-label="Hội thoại mới"
            title="Bắt đầu hội thoại mới"
            onClick={handleReset}
          >
            <RotateCcw size={14} />
            <span>Mới</span>
          </Button>
          {onClose && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="hidden h-8 w-8 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:inline-flex"
              aria-label="Đóng khung trợ lý AI"
              title="Thu gọn trợ lý AI"
              onClick={onClose}
            >
              <X size={16} />
            </Button>
          )}
        </div>
      </header>

      {headerAddon && (
        <div className="relative z-20 shrink-0 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2">
          {headerAddon}
        </div>
      )}

      {resetNotice && (
        <div
          role="status"
          className="shrink-0 border-b border-[#D7E3EE] bg-[#EAF0F6]/70 px-3.5 py-1.5 text-[11px] font-medium text-[#1E3A5F]"
        >
          {resetNotice}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3.5 [scrollbar-gutter:stable]">
        {messages.length === 0 ? (
          <div className="space-y-3.5">
            {emptyGuide ?? (
              <div className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-3.5">
                <p className="text-sm font-semibold text-slate-900">
                  Bạn đang muốn khám phá đâu hôm nay?
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Mô tả điểm đến, ẩm thực hay trải nghiệm mong muốn. Mình sẽ gợi ý địa điểm phù hợp từ danh mục.
                </p>
              </div>
            )}
            {quickChips.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium text-slate-500">Gợi ý nhanh</p>
                <div className="flex flex-wrap gap-1.5">
                  {quickChips.map(chip => (
                    <button
                      key={chip}
                      type="button"
                      disabled={busy}
                      onClick={() => appendChip(chip)}
                      className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-[#1E3A5F] hover:bg-[#EAF0F6] hover:text-[#1E3A5F] disabled:opacity-50"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3.5" aria-live="polite">
            {messages.map(item => {
              const showTurnLink =
                Boolean(item.resultTurnId && onOpenResultTurn) &&
                item.resultTurnId !== activeResultTurnId
              return (
                <div
                  key={item.id}
                  className={item.role === 'user' ? 'flex justify-end' : 'space-y-1.5'}
                >
                  {item.role === 'user' ? (
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-100 px-3.5 py-2 text-sm leading-6 text-slate-900">
                      {item.text}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div
                        className={
                          'rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-sm leading-6 ' +
                          (item.error
                            ? 'border border-red-200 bg-red-50 text-red-800'
                            : 'border border-slate-200/80 bg-[#F8FAFC] text-slate-800')
                        }
                      >
                        <p className="whitespace-pre-wrap break-words">
                          {item.text.split(/(\*\*[^*\n]+\*\*)/g).map((part, index) =>
                            /^\*\*[^*\n]+\*\*$/.test(part)
                              ? <strong key={index}>{part.slice(2, -2)}</strong>
                              : part,
                          )}
                        </p>
                        {item.degraded && !item.error && (
                          <p className="mt-1.5 text-[11px] text-slate-500">
                            Phản hồi nhanh từ hệ thống gợi ý (AI diễn giải đang tạm bận).
                          </p>
                        )}
                      </div>

                      {!collectTripAnswers && onAction && item.id === latestAssistantId && item.suggestedActions && <ActionSuggestions actions={item.suggestedActions} busy={busy} disabledReason={actionDisabledReason} onAction={onAction} onFreeText={submit} onOther={() => { composerRef.current?.focus(); composerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }) }} />}
                      {item.resultTurnId && onOpenResultTurn && (
                        <button
                          type="button"
                          onClick={() => onOpenResultTurn(item.resultTurnId!)}
                          className={
                            'text-xs font-semibold text-[#1E3A5F] hover:underline ' +
                            (showTurnLink ? 'inline-block' : 'inline-block lg:hidden')
                          }
                        >
                          Xem danh sách kết quả
                          {typeof item.resultCount === 'number' ? ` (${item.resultCount})` : ''} →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}

            {busy && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-slate-600"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#1E3A5F]" />
                Đang xử lý yêu cầu của bạn…
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
        {collectTripAnswers && <TripAnswers ref={answersRef} busy={busy} onChange={setTripAnswers} onOther={() => composerRef.current?.focus()} />}
      </div>

      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-slate-200 bg-white p-3"
      >
        <div className={'rounded-2xl border-2 bg-white p-2 shadow-xs ' + (collectTripAnswers ? 'border-[#168c45] focus-within:border-[#123c2c]' : 'border-[#1E3A5F]/75 focus-within:border-[#1E3A5F]')}>
          {collectTripAnswers && tripAnswers.length > 0 && <ul aria-label="Câu trả lời đã chọn" className="mb-2 grid max-h-48 gap-1.5 overflow-y-auto">
            {tripAnswers.map(entry => <li key={entry.key} className="flex items-center justify-between gap-2 rounded-lg bg-[#e4e6e4] px-3 py-2 text-xs text-[#123c2c]">
              <span>↳ <strong>{entry.label}:</strong> {entry.value}</span>
              <button type="button" aria-label={`Bỏ ${entry.label}`} disabled={busy} onClick={() => answersRef.current?.remove(entry.key)} className="shrink-0 p-1"><X size={14} /></button>
            </li>)}
          </ul>}
          <textarea
            ref={composerRef}
            rows={2}
            value={draft}
            maxLength={2000}
            disabled={busy}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void sendComposer()
              }
            }}
            placeholder={collectTripAnswers && tripAnswers.some(entry=>entry.custom) ? `Nhập ${tripAnswers.find(entry=>entry.custom)!.label.toLowerCase()} khác tại đây…` : collectTripAnswers && tripAnswers.length ? 'Bổ sung thêm điều bạn mong muốn…' : placeholder}
            aria-label="Nhập câu hỏi cho trợ lý AI"
            className="!mt-0 !min-h-[42px] !w-full resize-none !border-0 !bg-transparent !p-1 text-sm leading-5 text-slate-900 placeholder:text-slate-400 focus:!outline-none focus:!ring-0"
          />
          <div className={collectTripAnswers ? 'mt-1 grid gap-2' : 'mt-1 flex items-center justify-between gap-2'}>
            <span className="text-[11px] text-slate-500">
              Enter để gửi · Shift+Enter xuống dòng
            </span>
            <button
              type="submit"
              disabled={busy || (!draft.trim() && !(collectTripAnswers && tripAnswers.some(entry=>!entry.custom)))}
              aria-label="Gửi tin nhắn"
              className={collectTripAnswers ? 'w-full rounded-full bg-[#123c2c] px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300' : 'flex h-8 w-8 items-center justify-center rounded-full bg-[#1E3A5F] text-white transition hover:bg-[#294E7B] disabled:cursor-not-allowed disabled:bg-slate-300'}
            >
              {collectTripAnswers ? 'Gửi câu trả lời' : <ArrowUp size={16} />}
            </button>
          </div>
        </div>
        {footerNote && <div className="mt-2">{footerNote}</div>}
      </form>
    </aside>
  )
}
