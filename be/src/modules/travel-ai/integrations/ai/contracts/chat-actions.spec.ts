import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChatTravelRequest } from '../../../dtos/requests/travel-ai.request';
import { readChat } from './travel-ai.contract';

const id = '40000000-0000-4000-8000-000000000003';
const action = {id, label: 'Chi tiết địa điểm', kind: 'select', options: [{id, label: 'Ngày 1 · Mỹ Khê'}], minSelections: 1, maxSelections: 1};
const envelope = {conversation_id: id, intent: 'view_trip', status: 'answered', message: 'Thông tin', message_source: 'workflow', trip: null, suggested_actions: [action]};

describe('Chat contextual action contracts', () => {
  it('accepts up to 200 discovery places and rejects oversized responses', () => {
    const pois = Array.from({length: 200}, (_, i) => ({place_id: `place-${i}`, place_type: 'Attraction', city: 'Đà Nẵng', score: .5, reasons: []}));
    const value = {...envelope, intent: 'place_search', discovery: {mode: 'search', pois}};
    expect(readChat(value, 'trip_planning', 'owner', 'search').discovery?.items).toHaveLength(200);
    expect(() => readChat({...value, discovery: {mode: 'search', pois: [...pois, {...pois[0], place_id: 'extra'}]}}, 'trip_planning', 'owner', 'search')).toThrow();
  });
  it('maps Gemini unavailability without blaming the catalog or exposing raw details', () => {
    const failed={...envelope,status:'temporarily_unavailable',failure_code:'LLM_UNAVAILABLE',message:'private upstream error'};
    try {
      readChat(failed,'trip_planning','owner');
      throw new Error('Expected Gemini failure');
    } catch (error) {
      expect(error).toMatchObject({code:'AI_GEMINI_UNAVAILABLE',category:'service_unavailable'});
      expect((error as Error).message).toContain('Gemini');
      expect((error as Error).message).not.toContain('private upstream error');
    }
  });
  it('maps routing unavailability to a specific sanitized message', () => {
    const failed={...envelope,status:'temporarily_unavailable',failure_code:'ROUTING_UNAVAILABLE',message:'untrusted upstream detail'};
    try {
      readChat(failed,'trip_planning','owner');
      throw new Error('Expected routing failure');
    } catch (error) {
      expect(error).toMatchObject({code:'AI_ROUTING_UNAVAILABLE',category:'service_unavailable'});
      expect((error as Error).message).toContain('thời gian di chuyển');
      expect((error as Error).message).not.toContain('untrusted upstream detail');
    }
    expect(() => readChat({...failed,failure_code:'untrusted'},'trip_planning','owner')).toThrow('Dịch vụ AI hoặc dữ liệu lập lịch tạm thời chưa sẵn sàng.');
  });
  it('accepts discovery results only for the explicitly selected mode', () => {
    const value={...envelope,intent:'place_search',discovery:{mode:'search',pois:[{place_id:id,place_type:'Attraction',city:'Đà Nẵng',score:.02,reasons:['Phù hợp']}]}};
    expect(readChat(value,'trip_planning','owner','search').discovery?.items).toHaveLength(1);
    expect(() => readChat(value,'trip_planning','owner')).toThrow();
    expect(() => readChat(value,'trip_planning','owner','recommendation')).toThrow();
  });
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
