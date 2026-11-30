import { describe, expect, it } from 'vitest'
import { toChatDraft } from './planner-chat'
import type { PlannerChatReply } from '@/types/domain'

describe('Chat itinerary to existing template', () => {
  it('preserves stop order, timestamps and unknown costs', () => {
    const reply: PlannerChatReply = { conversationId: 'conversation', message: 'Lịch của bạn.', status: 'preview_created', saved: false,
      plan: { id: 'draft', version: 2, city: 'Đà Nẵng', startDate: '2026-12-15', partySize: 2, summary: 'Summary', warnings: ['Giờ mở cửa chưa xác minh'],
        days: [{ date: '2026-12-15', activities: [{ placeId: 'a', name: 'Biển', latitude: 16, longitude: 108,
          start: '2026-12-15T09:00:00+07:00', end: '2026-12-15T11:00:00+07:00', note: 'Tham quan' }] }] } }
    const result = toChatDraft(reply, 'user')!
    expect(result.stops[0]!.start).toBe(reply.plan!.days[0]!.activities[0]!.start)
    expect(result.stops[0]!.name).toBe('Biển')
    expect(result.activities[0]!.stopId).toBe(result.stops[0]!.id)
    expect(result.activities[0]!.cost).toBeNull()
    expect(result.trip.endDate).toBe('2026-12-15')
    expect(result.aiChat).toEqual({ conversationId: 'conversation', draftId: 'draft', version: 2 })
    expect(result.warnings).toEqual(reply.plan!.warnings)
  })
  it('does not replace the existing itinerary on clarification', () => {
    expect(toChatDraft({ conversationId: 'c', message: 'Bạn đi ngày nào?', status: 'needs_clarification', saved: false }, 'user')).toBeNull()
  })
})
