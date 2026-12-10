import 'reflect-metadata';
import { PlaceEntity } from '../../../../places/entities/place.entity';
import { toTravelPlan } from '../../../mappers/travel-plan.mapper';
import { readPreview } from './travel-ai.contract';

const id='40000000-0000-4000-8000-000000000003';
function envelope(metrics=true) {
  return {draft_id:id,result:{trip_id:id,user_id:'owner',preview_only:true,saved:false,
    timezone:'Asia/Ho_Chi_Minh',status:'planned',city:'Đà Nẵng',start_date:'2099-12-15',party_size:2,summary:'Lịch',warnings:[],days:[{
      date:'2099-12-15',...(metrics?{total_distance_km:5.3,total_travel_minutes:17,return_leg:{distance_km:1.5,duration_minutes:5}}:{}),
      activities:[0,1].map(i=>({place_id:`p${i}`,start_time:`2099-12-15T${i?11:9}:00:00+07:00`,end_time:`2099-12-15T${i?12:10}:00:00+07:00`,notes:[],
        ...(metrics?{distance_from_previous_km:i?3.8:0,travel_time_from_previous:i?12:0}:{})}))
    }]}};
}
describe('Routing metrics through the AI facade',()=>{
  it('keeps day totals, directed legs, zero and return-leg metrics in the public preview',()=>{
    const preview=readPreview(envelope(),'owner');
    const input={city:'Đà Nẵng',startDate:'2099-12-15',endDate:'2099-12-15',adults:2,children:0,budget:1,interests:[],style:'Cân bằng',note:''};
    const result=toTravelPlan('owner',input,preview,preview.days[0].activities.map(activity=>({activity,
      place:Object.assign(new PlaceEntity(),{id:activity.placeId,name:activity.placeId,address:'Đà Nẵng',latitude:16,longitude:108})})));
    expect(result.stops[0]).toMatchObject({distanceKmFromPrevious:0,travelMinutesFromPrevious:0});
    expect(result.stops[1]).toMatchObject({distanceKmFromPrevious:3.8,travelMinutesFromPrevious:12});
    expect(result.routingDays).toEqual([{date:'2099-12-15',totalDistanceKm:5.3,totalTravelMinutes:17,returnLeg:{distanceKm:1.5,travelMinutes:5}}]);
  });
  it('does not invent zero metrics for older responses and rejects negative metrics',()=>{
    const legacy=readPreview(envelope(false),'owner');
    expect(legacy.days[0].totalTravelMinutes).toBeNull();
    expect(legacy.days[0].activities[0].distanceKmFromPrevious).toBeNull();
    const bad=envelope();Object.assign(bad.result.days[0].activities[1],{distance_from_previous_km:-1});
    expect(()=>readPreview(bad,'owner')).toThrow();
  });
});
