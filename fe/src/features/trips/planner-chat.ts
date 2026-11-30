import type { PlannerChatReply, PlannerResult } from '@/types/domain'

export function toChatDraft(reply: PlannerChatReply, userId: string): PlannerResult | null {
  const plan = reply.plan
  if (!plan) return null
  const stops = plan.days.flatMap((day, dayIndex) => day.activities.map((activity, index) => ({
    id: `${plan.id}-${dayIndex}-${index}`, tripId: plan.id, placeId: activity.placeId, name: activity.name,
    address: '', lat: activity.latitude, lng: activity.longitude, start: activity.start, end: activity.end,
    order: dayIndex * 30 + index + 1, note: activity.note,
  })))
  return {
    trip: { id: plan.id, userId, name: `Hành trình ${plan.city}`, city: plan.city, startDate: plan.startDate,
      endDate: plan.days.at(-1)?.date ?? plan.startDate, adults: plan.partySize, children: 0,
      budget: 0, note: '', source: 'demo-planner', status: 'DRAFT' },
    stops, activities: stops.map(stop => ({ id: `${stop.id}-activity`, stopId: stop.id, placeId: stop.placeId,
      name: stop.name, start: stop.start, end: stop.end, order: 1, note: stop.note, cost: null })),
    totalCost: null, explanation: reply.message, warnings: plan.warnings,
    aiChat: { conversationId: reply.conversationId, draftId: plan.id, version: plan.version },
  }
}
