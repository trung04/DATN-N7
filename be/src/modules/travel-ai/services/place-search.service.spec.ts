import { PlaceSearchService } from './place-search.service';
import { SearchPlacesRequest } from '../dtos/requests/search-places.request';
import { TravelAiException } from '../exceptions/travel-ai.exceptions';
import type { TravelAiIntegration } from '../interfaces/travel-ai.integration';
import type { PlacesService } from '../../places/services/places.service';

describe('Semantic catalog integration', () => {
  const first='10000000-0000-4000-8000-000000000001';
  const second='10000000-0000-4000-8000-000000000002';
  const record=(id:string)=>({place:{id,name:id,status:'ACTIVE',city:'Đà Nẵng',averageRating:4,reviewCount:1,amenities:[],bestVisitTimes:[],suitableFor:[]},category:'ATTRACTION',primaryImageUrl:null,price:null});
  const searchPlaces=jest.fn();const resolveAiPlaceIds=jest.fn();const findPage=jest.fn();
  const service=new PlaceSearchService({searchPlaces} as unknown as TravelAiIntegration,
    {resolveAiPlaceIds,findPage} as unknown as PlacesService);
  const input=()=>Object.assign(new SearchPlacesRequest(),{search:'biển yên tĩnh',page:2,limit:2,relevance:true,sortBy:'name',sortOrder:'ASC'});
  beforeEach(()=>jest.resetAllMocks());
  it('maps non-UUID AI IDs, keeps rank and exposes backend IDs',async()=>{
    searchPlaces.mockResolvedValue({ids:['legacy-ai','hex-ai'],total:6,usedSemanticRanking:true,reasonsById:{'legacy-ai':['Phù hợp']}});
    resolveAiPlaceIds.mockResolvedValue({'legacy-ai':second,'hex-ai':first});
    findPage.mockResolvedValue({items:[record(first),record(second)],total:2});
    const result=await service.search(input());
    expect(result.data.map(x=>x.id)).toEqual([second,first]);
    expect(result.data[0].aiReason).toBe('Phù hợp');
    expect(result.meta).toEqual({page:2,limit:2,total:6});
    expect(searchPlaces).toHaveBeenCalledWith(expect.objectContaining({offset:2,limit:2,sortBy:'relevance'}));
  });
  it('does not fall back when AI returns a valid empty list',async()=>{
    searchPlaces.mockResolvedValue({ids:[],total:0,usedSemanticRanking:false});
    resolveAiPlaceIds.mockResolvedValue({});
    const result=await service.search(input());
    expect(result.searchMode).toBe('semantic');expect(result.data).toEqual([]);
    expect(findPage).not.toHaveBeenCalled();
  });
  it('falls back explicitly on upstream failure',async()=>{
    searchPlaces.mockRejectedValue(new TravelAiException('unavailable'));
    findPage.mockResolvedValue({items:[],total:0});
    const result=await service.search(input());
    expect(result.searchMode).toBe('keyword');expect(result.warnings.length).toBeGreaterThan(0);
    expect(resolveAiPlaceIds).not.toHaveBeenCalled();
  });
});
