import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChatTravelRequest } from '../../../dtos/requests/travel-ai.request';
import { readChat } from './travel-ai.contract';

const id = '40000000-0000-4000-8000-000000000003';
const action = {id, label: 'Chi tiết địa điểm', kind: 'select', options: [{id, label: 'Ngày 1 · Mỹ Khê'}], minSelections: 1, maxSelections: 1};
const envelope = {conversation_id: id, intent: 'view_trip', status: 'answered', message: 'Thông tin', message_source: 'workflow', trip: null, suggested_actions: [action]};

describe('Chat contextual action contracts', () => {
  it('preserves safe action descriptors through the AI bridge', () => {
    const response = readChat(envelope, 'trip_planning', 'owner');
    expect(response.suggestedActions).toEqual([action]);
    expect(response.preview).toBeNull();
  });
  it('rejects arbitrary kinds and unbounded descriptors from upstream', () => {
    expect(() => readChat({...envelope, suggested_actions: [{...action, kind: 'run_code'}]}, 'trip_planning', 'owner')).toThrow();
    expect(() => readChat({...envelope, suggested_actions: Array(5).fill(action)}, 'trip_planning', 'owner')).toThrow();
  });
  it('validates nested click values and rejects client-selected tools', async () => {
    const valid = plainToInstance(ChatTravelRequest, {message: 'Chi tiết địa điểm', intent: 'trip_planning', actionId: id, actionValues: {selectedIds: [id]}});
    expect(await validate(valid, {whitelist: true, forbidNonWhitelisted: true})).toHaveLength(0);
    const invalid = plainToInstance(ChatTravelRequest, {message: 'Click', intent: 'trip_planning', actionId: id, actionValues: {tool: 'save_trip'}});
    expect((await validate(invalid, {whitelist: true, forbidNonWhitelisted: true})).length).toBeGreaterThan(0);
  });
});
