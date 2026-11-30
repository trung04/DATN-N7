import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlannerChatPanel } from './planner-chat-panel'
import { sendPlannerChat } from '@/services/api/client'
import type { PlannerChatReply, User } from '@/types/domain'

vi.mock('@/services/api/client', () => ({ sendPlannerChat: vi.fn() }))
const user = { id: 'tourist', role: 'tourist' } as User
describe('Planner chat panel', () => {
  afterEach(cleanup)
  beforeEach(() => vi.mocked(sendPlannerChat).mockReset())
  it('continues the same conversation and keeps the plan on request failure', async () => {
    const events = userEvent.setup(), onPlan = vi.fn()
    vi.mocked(sendPlannerChat).mockResolvedValueOnce({ conversationId: 'conversation', message: 'Bạn đi ngày nào?', status: 'needs_clarification', saved: false }).mockRejectedValueOnce(new Error('Không kết nối được'))
    render(<PlannerChatPanel user={user} onPlan={onPlan} onBusy={vi.fn()} onReset={vi.fn()} onLogin={vi.fn()} />)
    const input = screen.getByRole('textbox', { name: 'Tin nhắn cho trợ lý' })
    await events.type(input, 'Đi Đà Nẵng{Enter}')
    await screen.findByText('Bạn đi ngày nào?')
    await events.type(input, 'Ngày mai{Enter}')
    await screen.findByText('Không kết nối được')
    expect(sendPlannerChat).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Ngày mai', conversationId: 'conversation' }), expect.any(AbortSignal))
    expect(onPlan).not.toHaveBeenCalled()
    await waitFor(() => expect(input).toHaveValue('Ngày mai'))
  })
  it('requests login before making an anonymous AI call', async () => {
    const events = userEvent.setup(), onLogin = vi.fn()
    render(<PlannerChatPanel user={null} onPlan={vi.fn()} onBusy={vi.fn()} onReset={vi.fn()} onLogin={onLogin} />)
    await events.type(screen.getByRole('textbox'), 'Xin chào{Enter}')
    expect(onLogin).toHaveBeenCalledOnce(); expect(sendPlannerChat).not.toHaveBeenCalled()
  })
  it('cancels an in-flight request when the chat is unmounted', async () => {
    const events = userEvent.setup(), onPlan = vi.fn()
    let resolve!: (reply: PlannerChatReply) => void
    vi.mocked(sendPlannerChat).mockReturnValue(new Promise<PlannerChatReply>(done => { resolve = done }))
    const view = render(<PlannerChatPanel user={user} onPlan={onPlan} onBusy={vi.fn()} onReset={vi.fn()} onLogin={vi.fn()} />)
    await events.type(screen.getByRole('textbox'), 'Lập lịch{Enter}')
    const signal = vi.mocked(sendPlannerChat).mock.calls[0]![1]!
    view.unmount()
    expect(signal.aborted).toBe(true)
    resolve({ conversationId: 'old-user-conversation', message: 'Ready', status: 'preview_created', saved: false,
      plan: { id: 'draft', version: 1, city: 'Đà Nẵng', startDate: '2026-12-15', partySize: 2,
        summary: 'Ready', warnings: [], days: [{ date: '2026-12-15', activities: [] }] } })
    await Promise.resolve()
    expect(onPlan).not.toHaveBeenCalled()
  })
})
