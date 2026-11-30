import { readChat } from './travel-ai.contract';

const response = () => ({ conversation_id: 'conversation', message: 'Lịch đã sẵn sàng.', status: 'preview_created',
  extraction: { private_data: 'not for frontend' }, trip: {
    user_id: 'tourist', preview_only: true, timezone: 'Asia/Ho_Chi_Minh', draft_id: 'draft', version: 1,
    city: 'Đà Nẵng', start_date: '2026-12-15', party_size: 2, summary: 'Một ngày tham quan.', warnings: [],
    days: [{ date: '2026-12-15', activities: [{ place_id: 'place', name: 'Bãi biển', latitude: 16, longitude: 108,
      start_time: '2026-12-15T09:00:00+07:00', end_time: '2026-12-15T10:00:00+07:00', notes: [] }] }],
  } });

describe('Travel chat contract', () => {
  it('maps a confirmed itinerary and excludes internal extraction', () => {
    const result = readChat(response(), 'tourist');
    expect(result.plan?.days[0].activities[0].start).toBe('2026-12-15T09:00:00+07:00');
    expect(result).not.toHaveProperty('extraction');
    expect(result.saved).toBe(false);
  });
  it('rejects an itinerary belonging to another user', () => {
    expect(() => readChat(response(), 'another-user')).toThrow();
  });
  it('rejects invalid times and coordinates', () => {
    const result = response(); result.trip.days[0].activities[0].end_time = '2026-12-15T08:00:00+07:00';
    expect(() => readChat(result, 'tourist')).toThrow();
    const other = response(); other.trip.days[0].activities[0].latitude = 100;
    expect(() => readChat(other, 'tourist')).toThrow();
  });
  it('accepts a clarification without inventing a plan', () => {
    expect(readChat({ conversation_id: 'conversation', status: 'needs_clarification', message: 'Bạn đi ngày nào?' }, 'tourist').plan).toBeUndefined();
  });
});
