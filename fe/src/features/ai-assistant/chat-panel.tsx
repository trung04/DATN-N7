import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, Plus, RotateCcw, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ChatActionValues, SuggestedChatAction } from '@/types/domain'
import { ActionSuggestions } from './action-suggestions'
import { TripAnswers } from './trip-answers'
import { ItineraryRefinements } from './itinerary-refinements'
import { displayChatMessage } from './chat-message-display'
import { ChatResponse } from './chat-response'
import { suggestionChipClass } from './suggestion-styles'
import { CommandMenu } from './command-menu'
import { matchingCommands, resolvePlannerCommand, type PlannerCommand } from './planner-commands'
import type { AssistantMessage, TripAnswerEntry, TripAnswersHandle } from './types'

interface Props {
  city?: string
  title?: string
  subtitle?: string
  placeholder?: string
  quickChips: string[]
  messages: AssistantMessage[]
  busy: boolean
  activeResultTurnId?: string | null
  headerAddon?: ReactNode
  emptyGuide?: ReactNode
  footerNote?: ReactNode
  showTripAnswers?: boolean
  hasItinerary?: boolean
  cityOptions?: readonly string[]
  actionDisabledReason?: string
  onAction?: (action: SuggestedChatAction, values: ChatActionValues) => Promise<void> | void
  onSend: (message: string) => Promise<void> | void
  onReset: () => void
  onClose?: () => void
  onOpenResultTurn?: (turnId: string) => void
  className?: string
}

export function TravelAssistantChatPanel({
  city,
  title = 'Trợ lý AI',
  subtitle,
  placeholder = 'Hỏi bất cứ điều gì về điểm đến, ẩm thực, trải nghiệm...',
  quickChips,
  messages,
  busy,
  activeResultTurnId,
  headerAddon,
  emptyGuide,
  footerNote,
  showTripAnswers = false,
  hasItinerary = false,
  cityOptions,
  actionDisabledReason,
  onAction,
  onSend,
  onReset,
  onClose,
  onOpenResultTurn,
  className = '',
}: Props) {
  const [draft, setDraft] = useState('')
  const requirementMessages = messages.filter(message => message.role === 'user' && !/^\/(?!plan\b)\w+/i.test(message.text.trim()))
  const knownCities = cityOptions?.length ? cityOptions : ['Đà Nẵng', 'Hội An', 'Huế']
  const lastCity = [...requirementMessages].reverse().map(message => {
    const matches = knownCities.filter(name => message.text.toLocaleLowerCase('vi').includes(name.toLocaleLowerCase('vi')))
    return matches.length === 1 ? matches[0] : undefined
  }).find(Boolean)
  const knownCity = lastCity || city?.trim()
  const knownDays = requirementMessages.some(message => /\b(?:[1-9]|1[0-4])\s+ngày\b(?!\s*(?:nữa|nua))/i.test(message.text))
  const [resetNotice, setResetNotice] = useState('')
  const [otherQuestion, setOtherQuestion] = useState('')
  const [otherIsAddition, setOtherIsAddition] = useState(false)
  const [composerMenuOpen, setComposerMenuOpen] = useState(false)
  const [commandError, setCommandError] = useState('')
  const [tripAnswerEntries, setTripAnswerEntries] = useState<TripAnswerEntry[]>([])
  const turnStartRef = useRef<HTMLDivElement>(null)
  const messageScrollRef = useRef<HTMLDivElement>(null)
  const turnStartId = [...messages].reverse().find(item => item.role === 'user')?.id ?? messages.at(-1)?.id
  const latestMessageId = messages.at(-1)?.id
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const commandMenuRef = useRef<HTMLDivElement>(null)
  const tripAnswersRef = useRef<TripAnswersHandle>(null)
  const resetTimerRef = useRef<number | null>(null)

  const handleTripAnswersChange = useCallback((entries: TripAnswerEntry[]) => {
    setTripAnswerEntries(entries)
  }, [])

  useEffect(() => {
    const panel = messageScrollRef.current
    const message = turnStartRef.current
    if (!panel || !message) return
    const top = panel.scrollTop + message.getBoundingClientRect().top - panel.getBoundingClientRect().top - 14
    panel.scrollTo?.({ top: Math.max(0, top), behavior: 'smooth' })
  }, [turnStartId, latestMessageId])

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
    }
  }, [])

  const submit = async (text: string, includeOtherContext = true) => {
    const command = resolvePlannerCommand(text, hasItinerary)
    if (command.kind === 'help') {
      setDraft('/')
      setCommandError('')
      setComposerMenuOpen(true)
      inputRef.current?.focus()
      return
    }
    if (command.kind === 'error') {
      setCommandError(command.message)
      return
    }
    const content = command.kind === 'message' ? command.message : text
    const useOtherContext = includeOtherContext && command.kind === 'plain'
    const selectedAnswers = tripAnswerEntries
      .filter(entry => !entry.custom || entry.key === 'other:pace')
      .map(entry => `${hasItinerary && (entry.key === 'pace' || entry.key === 'other:pace') ? 'Đổi nhịp độ du lịch thành' : entry.label}: ${entry.value}`)
    const typed = useOtherContext && otherQuestion && content.trim()
      ? otherIsAddition
        ? `Đề xuất thêm ${otherQuestion.includes('ăn uống') ? 'một quán ăn' : 'một điểm tham quan'} ${content.trim()} vào lịch trình hiện tại, áp dụng nếu phù hợp. Giữ các ràng buộc đã chốt và kiểm tra khung giờ trước khi đề xuất.`
        : `Về lịch trình hiện tại — ${otherQuestion} Trả lời: ${content.trim()}`
      : content.trim()
    const combined = command.kind === 'message'
      ? [content.trim(), ...(content.startsWith('/plan ') ? selectedAnswers : [])].filter(Boolean).join('. ')
      : [selectedAnswers.join(', '), typed].filter(Boolean).join('. ')
    if (!combined || busy) return
    setCommandError('')
    setComposerMenuOpen(false)
    setDraft('')
    setResetNotice('')
    setOtherQuestion('')
    tripAnswersRef.current?.clear()
    setTripAnswerEntries([])
    await onSend(combined)
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit(draft)
  }

  const handleReset = () => {
    setCommandError('')
    setComposerMenuOpen(false)
    setOtherQuestion('')
    setDraft('')
    tripAnswersRef.current?.clear()
    setTripAnswerEntries([])
    onReset()
    setResetNotice('Đã bắt đầu hội thoại mới.')
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
    resetTimerRef.current = window.setTimeout(() => setResetNotice(''), 2200)
  }

  const appendChip = (chip: string) => {
    const clean = chip.replace(/^\+\s*/, '').trim()
    setDraft(current => (current.trim() ? `${current.trim()}, ${clean.toLowerCase()}` : clean))
  }

  const chooseOther = (question = 'Bạn muốn làm gì tiếp với lịch trình?', addition = false) => {
    setOtherQuestion(question)
    setOtherIsAddition(addition)
    inputRef.current?.focus()
  }

  const chooseCommand = (command: PlannerCommand) => {
    const content = draft.trimStart().startsWith('/') ? draft.replace(/^\s*\/\S*\s*/, '') : draft.trim()
    setDraft(`${command.name} ${content}`)
    setOtherQuestion('')
    setCommandError('')
    setComposerMenuOpen(false)
    inputRef.current?.focus()
  }

  const hasContentToReset =
    hasItinerary || messages.length > 0 || Boolean(draft.trim()) || tripAnswerEntries.length > 0 || busy
  const lastAssistantId = [...messages].reverse().find(m => m.role === 'assistant')?.id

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

      <div ref={messageScrollRef} className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3.5 [scrollbar-gutter:stable]">
        {messages.length === 0 ? (
          <div className="space-y-3.5">
            {showTripAnswers ? (
              <TripAnswers
                knownCity={knownCity}
                knownDays={knownDays}
                cityOptions={cityOptions}
                ref={tripAnswersRef}
                busy={busy}
                onChange={handleTripAnswersChange}
                onOther={() => inputRef.current?.focus()}
              />
            ) : (
              emptyGuide ?? (
                <div className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-3.5">
                  <p className="text-sm font-semibold text-slate-900">
                    Bạn đang muốn khám phá đâu hôm nay?
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    Mô tả điểm đến, ẩm thực hay trải nghiệm mong muốn. Mình sẽ gợi ý địa điểm phù hợp từ danh mục.
                  </p>
                </div>
              )
            )}
            {quickChips.length > 0 && (
              <div>
                <p className="mb-3 text-base font-semibold text-brand-navy">Gợi ý nhanh</p>
                <div className="flex flex-wrap gap-2">
                  {quickChips.map(chip => (
                    <button
                      key={chip}
                      type="button"
                      disabled={busy}
                      onClick={() => appendChip(chip)}
                      className={suggestionChipClass}
                    >
                      <Plus size={20} strokeWidth={1.3} className="shrink-0" />{chip.replace(/^Lập lịch (.+) (\d+) ngày$/, '$1 · $2 ngày')}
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
                  ref={item.id === turnStartId ? turnStartRef : undefined}
                  className={item.role === 'user' ? 'flex justify-end' : 'space-y-1.5'}
                >
                  {item.role === 'user' ? (
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-100 px-3.5 py-2 text-sm leading-6 text-slate-900">
                      {displayChatMessage(item.text)}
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
                        <ChatResponse text={item.text} />
                        {item.degraded && !item.error && (
                          <p className="mt-1.5 text-[11px] text-slate-500">
                            Phản hồi nhanh từ hệ thống gợi ý (AI diễn giải đang tạm bận).
                          </p>
                        )}
                      </div>

                      {item.id === lastAssistantId &&
                        !showTripAnswers &&
                        item.suggestedActions &&
                        item.suggestedActions.length > 0 &&
                        !item.suggestedActions.every(action => ['Chi tiết địa điểm', 'So sánh địa điểm', 'Đổi giờ một ngày', 'Tối ưu lại lịch', 'Hoàn tác lần sửa cuối'].includes(action.label)) &&
                        onAction && (
                          <ActionSuggestions
                            actions={item.suggestedActions}
                            busy={busy}
                            disabledReason={actionDisabledReason}
                            onAction={onAction}
                            onOther={question => chooseOther(question)}
                            onFreeText={onSend}
                          />
                        )}

                      {item.id === lastAssistantId && hasItinerary && !item.error &&
                        !item.suggestedActions?.some(action => action.label === 'Áp dụng phương án') && (
                          <ItineraryRefinements
                            city={city?.trim() || knownCity}
                            disabled={busy || Boolean(actionDisabledReason)}
                            onSuggest={message => { void submit(message, false) }}
                            onOther={question => chooseOther(question, true)}
                          />
                        )}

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

            {showTripAnswers && !busy && <TripAnswers knownCity={knownCity} knownDays={knownDays} cityOptions={cityOptions} ref={tripAnswersRef} busy={busy} onChange={handleTripAnswersChange} onOther={() => inputRef.current?.focus()} />}
            {hasItinerary && !showTripAnswers && !busy && <TripAnswers paceOnly ref={tripAnswersRef} busy={busy} onChange={handleTripAnswersChange} onOther={() => inputRef.current?.focus()} />}
            {busy && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-slate-600"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#1E3A5F]" />
                Đang tìm địa điểm phù hợp trong danh mục...
              </div>
            )}
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="shrink-0 bg-white px-3 pt-3 pb-2"
      >
        {tripAnswerEntries.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {tripAnswerEntries.map(entry => (
              <span
                key={entry.key}
                className="inline-flex items-center gap-1 rounded-full bg-[#EAF0F6] px-2.5 py-0.5 text-[11px] font-medium text-[#1E3A5F]"
              >
                <span>
                  {entry.label}: {entry.value}
                </span>
                <button
                  type="button"
                  aria-label={`Bỏ ${entry.label}`}
                  onClick={() => tripAnswersRef.current?.remove(entry.key)}
                  className="text-slate-500 hover:text-slate-900"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="relative rounded-[32px] border-2 border-[#008b2b] bg-white p-2.5 shadow-[0_2px_12px_rgba(0,0,0,0.16)]">
          {otherQuestion && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-[#EAF0F6] px-2.5 py-2 text-xs text-[#1E3A5F]">
              <span>Khác · {otherQuestion}</span>
              <button type="button" aria-label="Bỏ câu hỏi khác" onClick={() => setOtherQuestion('')}><X size={14} /></button>
            </div>
          )}
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            maxLength={2000}
            disabled={busy}
            onChange={event => {
              setDraft(event.target.value)
              setCommandError('')
              setComposerMenuOpen(/^\/\S*$/.test(event.target.value.trimStart()))
            }}
            onKeyDown={event => {
              if (event.key === 'Escape') { setComposerMenuOpen(false); return }
              if (event.key === 'ArrowDown' && composerMenuOpen) {
                event.preventDefault()
                commandMenuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
                return
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void submit(draft)
              }
            }}
            placeholder={otherQuestion ? 'Nhập điều bạn muốn bổ sung hoặc chỉnh sửa trong lịch...' : placeholder}
            aria-label="Nhập câu hỏi cho trợ lý AI"
            className="!mt-0 !min-h-[28px] !w-full resize-none !border-0 !bg-transparent !px-1 !py-0.5 !text-[18px] leading-6 text-[#183a26] placeholder:text-[#949b96] focus:!outline-none focus:!ring-0"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <button type="button" disabled={busy} aria-label="Thêm yêu cầu" aria-haspopup="menu" aria-expanded={composerMenuOpen}
              onClick={() => setComposerMenuOpen(current => !current)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-navy text-white disabled:opacity-50">
              <Plus size={27} strokeWidth={1.5} />
            </button>
            {composerMenuOpen && (
              <CommandMenu commands={matchingCommands(draft)} hasPlan={hasItinerary} menuRef={commandMenuRef}
                onChoose={chooseCommand} onClose={() => { setComposerMenuOpen(false); inputRef.current?.focus() }} />
            )}
            <button
              type="submit"
              disabled={busy || (!draft.trim() && !tripAnswerEntries.some(e => !e.custom))}
              aria-label="Gửi tin nhắn"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-navy text-white transition hover:bg-brand-navy-hover disabled:cursor-not-allowed disabled:bg-[#bdbdbd] disabled:text-[#858585]"
            >
              <ArrowUp size={27} strokeWidth={1.6} />
            </button>
          </div>
        </div>
        {commandError && <p role="alert" className="mt-2 px-2 text-xs leading-5 text-red-700">{commandError}</p>}
        {footerNote && <div className="mt-2">{footerNote}</div>}
      </form>
    </aside>
  )
}
