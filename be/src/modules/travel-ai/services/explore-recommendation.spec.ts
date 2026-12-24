import { TravelAiService } from './travel-ai.service';
import { TravelAiException } from '../exceptions/travel-ai.exceptions';

const id = '30000000-0000-4000-8000-000000000002';
const actor = {userId: 'real-user', isGuest: false};
describe('Explore recommendation orchestration', () => {
  const ai = {recommend: jest.fn(), recordInteraction: jest.fn(), chat: jest.fn()};
  const places = {resolveAiPlaceIds: jest.fn(), findActiveDetailsByIds: jest.fn(), findPage: jest.fn(), findCatalogOptions: jest.fn(), findDetailsById: jest.fn()};
  const preferences = {findForUser: jest.fn()};
  const favorites = {findMine: jest.fn()};
  let service: TravelAiService;
  const record = () => ({place: {id, name: 'Real place', status: 'ACTIVE', city: 'Da Nang', averageRating: 4.8, reviewCount: 20, sourceProvider: 'AI_CATALOG', externalProviderId: 'opaque-ai-id'}, categories: [], topics: [], images: []});
  beforeEach(() => {
    jest.resetAllMocks();
    service = new TravelAiService(ai as never, places as never, {} as never, preferences as never, favorites as never);
    ai.recommend.mockResolvedValue([{placeId: 'opaque-ai-id', type: 'Hotel', city: 'Da Nang', score: .8, reasons: ['Fits']}]);
    places.resolveAiPlaceIds.mockResolvedValue({'opaque-ai-id': id, [id]: id});
    places.findActiveDetailsByIds.mockResolvedValue([record()]);
    preferences.findForUser.mockResolvedValue({categories: [{name: 'Old preference'}], topics: []});
  });
  it('forwards the trip city as context without overriding the query or authenticated identity', async () => {
    ai.chat.mockResolvedValue({conversationId:'discovery',status:'answered',message:'Found',messageSource:'workflow',degraded:false,discovery:{items:[]}});
    const result=await service.exploreChat(actor,{mode:'search',message:'/search Món địa phương',city:'Đà Nẵng'});
    expect(ai.chat).toHaveBeenCalledWith(expect.objectContaining({userId:actor.userId,chatMode:'search',message:'/search Món địa phương',context:{preferences:[],city:'Đà Nẵng'}}));
    expect(result.result).toEqual({type:'recommendation',pois:[]});
    expect(ai.recommend).not.toHaveBeenCalled();
  });
  it('hydrates opaque AI IDs using database data, including hotel-category POIs', async () => {
    const result = await service.exploreRecommendations(actor, {preferences: ['New preference'], city: 'Da Nang'});
    expect(result.source).toBe('ai');
    expect(result.items[0]).toMatchObject({id, name: 'Real place', type: 'destination', category: 'Khách sạn'});
    expect(ai.recommend).toHaveBeenCalledWith(expect.objectContaining({userId: actor.userId, personalized: true, preferences: ['New preference'], city: 'Da Nang'}));
  });
  it('keeps catalog place ID, non-bookable type, and hotel category label for discovery cards', async () => {
    ai.chat.mockResolvedValue({conversationId:'hotel-discovery',status:'answered',message:'Found',messageSource:'workflow',degraded:false,discovery:{items:[{placeId:'opaque-ai-id',type:'Hotel',city:'Da Nang',score:.8,reasons:['Fits']}]}});
    const result=await service.exploreChat(actor,{mode:'search',message:'/search villa Hoi An'});
    expect(result.result).toMatchObject({type:'recommendation',pois:[{id,type:'destination',category:'Khách sạn',name:'Real place'}]});
  });
  it('uses cold-start mode for guests without loading another user profile', async () => {
    await service.exploreRecommendations({userId: 'guest-test', isGuest: true}, {});
    expect(preferences.findForUser).not.toHaveBeenCalled();
    expect(ai.recommend).toHaveBeenCalledWith(expect.objectContaining({personalized: false}));
  });
  it('passes an explicit broad type instead of treating it as a taxonomy category', async () => {
    places.findPage.mockResolvedValue({items:[{place:record().place}],total:1});
    await service.exploreRecommendations(actor,{categoryCode:'HOTEL'});
    expect(ai.recommend).toHaveBeenCalledWith(expect.objectContaining({placeType:'Hotel',inferPlaceType:false}));
    expect(places.findCatalogOptions).not.toHaveBeenCalled();
  });
  it('enables query-based type inference only when no type is selected', async () => {
    await service.exploreRecommendations(actor,{query:'hotel with pool'});
    expect(ai.recommend).toHaveBeenCalledWith(expect.objectContaining({inferPlaceType:true,placeType:undefined}));
  });
  it('does not turn an AI empty result into unrelated fallback results', async () => {
    ai.recommend.mockResolvedValue([]);
    expect((await service.exploreRecommendations(actor, {})).items).toEqual([]);
    expect(places.findPage).not.toHaveBeenCalled();
  });
  it('labels rating fallback when the AI provider fails', async () => {
    ai.recommend.mockRejectedValue(new TravelAiException('timeout'));
    places.findPage.mockResolvedValue({items: [{place: record().place}], total: 1});
    expect(await service.exploreRecommendations(actor, {})).toMatchObject({source: 'rating_fallback', personalized: false, items: [{id}]});
  });
  it('drops inactive or unknown provider IDs', async () => {
    places.resolveAiPlaceIds.mockResolvedValue({});
    expect((await service.exploreRecommendations(actor, {})).items).toEqual([]);
  });
  it('derives favorite state and AI ID on the server', async () => {
    places.findDetailsById.mockResolvedValue(record());
    favorites.findMine.mockResolvedValue([{targetId: id, targetType: 'PLACE'}]);
    await service.recordInteraction(actor.userId, {placeId: id, action: 'favorite'});
    expect(ai.recordInteraction).toHaveBeenCalledWith(actor.userId, expect.objectContaining({place_id: 'opaque-ai-id', action: 'favorite', active: true}));
  });
});
