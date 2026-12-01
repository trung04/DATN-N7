import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, Layers, Maximize2, Plus, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AssistantMessage } from './types'

interface Props {
  title?: string
  subtitle?: string
  placeholder?: string
  quickChips: string[]
  messages: AssistantMessage[]
  busy: boolean
  activeResultTurnId?: string | null
  headerAddon?: ReactNode
  footerNote?: ReactNode
  onSend: (message: string) => Promise<void> | void
  onReset: () => void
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
  footerNote,
  onSend,
  onReset,
  onOpenResultTurn,
  className = '',
}: Props) {
  const [draft, setDraft] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' })
  }, [messages.length, busy])

  const submit = async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || busy) return
    setDraft('')
    await onSend(trimmed)
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit(draft)
  }

  const appendChip = (chip: string) => {
    const clean = chip.replace(/^\+\s*/, '').trim()
    setDraft(current => (current.trim() ? `${current.trim()}, ${clean.toLowerCase()}` : clean))
  }

  return (
    <aside
      aria-label={title}
      className={
        'flex min-h-[540px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:h-full lg:min-h-0 ' +
        className
      }
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1E3A5F] text-white">
            <Sparkles size={16} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
          </div>
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-8 w-8 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          aria-label="Hội thoại mới"
          title="Hội thoại mới"
          onClick={onReset}
        >
          <Plus size={18} />
        </Button>
      </header>

      {headerAddon && (
        <div className="shrink-0 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
          {headerAddon}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 [scrollbar-gutter:stable]">
        {messages.length === 0 ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-4">
              <p className="text-sm font-semibold text-slate-900">
                Bạn đang muốn khám phá đâu hôm nay?
              </p>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">
                Mô tả điểm đến, sở thích ăn uống hay trải nghiệm mong muốn. Mình sẽ gợi ý địa điểm phù hợp và hiển thị trực tiếp trên bản đồ.
              </p>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-slate-500">Gợi ý nhanh</p>
              <div className="flex flex-wrap gap-2">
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
          </div>
        ) : (
          <div className="space-y-4" aria-live="polite">
            <div className="flex flex-wrap gap-1.5">
              {quickChips.map(chip => (
                <button
                  key={chip}
                  type="button"
                  disabled={busy}
                  onClick={() => appendChip(chip)}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-[#1E3A5F] hover:bg-[#EAF0F6] hover:text-[#1E3A5F] disabled:opacity-50"
                >
                  + {chip}
                </button>
              ))}
            </div>

            {messages.map(item => (
              <div
                key={item.id}
                className={item.role === 'user' ? 'flex justify-end' : 'space-y-2'}
              >
                {item.role === 'user' ? (
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-100 px-3.5 py-2.5 text-sm leading-6 text-slate-900">
                    {item.text}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div
                      className={
                        'rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-sm leading-6 ' +
                        (item.error
                          ? 'border border-red-200 bg-red-50 text-red-800'
                          : 'border border-slate-200/80 bg-[#F8FAFC] text-slate-800')
                      }
                    >
                      <p className="whitespace-pre-wrap break-words">{item.text}</p>
                      {item.degraded && !item.error && (
                        <p className="mt-1.5 text-[11px] text-slate-500">
                          Phản hồi nhanh từ hệ thống gợi ý (AI diễn giải đang tạm bận).
                        </p>
                      )}
                    </div>

                    {item.resultTurnId && onOpenResultTurn && (
                      <button
                        type="button"
                        onClick={() => onOpenResultTurn(item.resultTurnId!)}
                        className={
                          'flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition ' +
                          (activeResultTurnId === item.resultTurnId
                            ? 'border-[#1E3A5F] bg-[#EAF0F6] font-semibold text-[#1E3A5F]'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-[#1E3A5F] hover:bg-slate-50')
                        }
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Layers size={15} className="shrink-0" />
                          <span className="truncate">
                            Mở kết quả cho &ldquo;{item.resultLabel}&rdquo;
                            {typeof item.resultCount === 'number' ? ` (${item.resultCount})` : ''}
                          </span>
                        </span>
                        <Maximize2 size={14} className="shrink-0 opacity-70" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {busy && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-slate-600"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#1E3A5F]" />
                Đang tìm địa điểm phù hợp trong danh mục...
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-slate-200 bg-white p-3"
      >
        <div className="rounded-2xl border-2 border-[#1E3A5F]/75 bg-white p-2 shadow-xs focus-within:border-[#1E3A5F]">
          <textarea
            rows={2}
            value={draft}
            maxLength={2000}
            disabled={busy}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void submit(draft)
              }
            }}
            placeholder={placeholder}
            aria-label="Nhập câu hỏi cho trợ lý AI"
            className="!mt-0 !min-h-[44px] !w-full resize-none !border-0 !bg-transparent !p-1 text-sm leading-5 text-slate-900 placeholder:text-slate-400 focus:!outline-none focus:!ring-0"
          />
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              Enter để gửi · Shift+Enter xuống dòng
            </span>
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              aria-label="Gửi tin nhắn"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1E3A5F] text-white transition hover:bg-[#294E7B] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <ArrowUp size={16} />
            </button>
          </div>
        </div>
        {footerNote && <div className="mt-2">{footerNote}</div>}
      </form>
    </aside>
  )
}
