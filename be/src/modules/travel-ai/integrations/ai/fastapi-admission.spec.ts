import { ConfigService } from '@nestjs/config';
import { FastApiTravelAiClient } from './fastapi-travel-ai.client';
import type { ChatInput } from '../../interfaces/travel-ai.integration';

const userId='40000000-0000-4000-8000-000000000003';
const chat: ChatInput={userId,message:'Lập lịch cho tôi',intent:'trip_planning',context:{}};
const answer=()=>Response.json({conversation_id:'conversation',intent:'general_chat',status:'answered',message:'Bạn cho mình ngày đi nhé?',message_source:'workflow',trip:null});
const recommendation={userId,query:'biển',preferences:['biển'],personalized:true};
const client=()=>new FastApiTravelAiClient(new ConfigService({AI_API_KEY:'test-only',AI_BASE_URL:'http://ai.test',AI_TIMEOUT_MS:120000}));
const requestUrl=(input: Parameters<typeof fetch>[0]): string=>typeof input==='string'?input:input instanceof URL?input.href:input.url;

describe('AI admission isolation',()=>{
  afterEach(()=>jest.restoreAllMocks());

  it('lets chat proceed while the same user background recommendation is pending',async()=>{
    let release!: (value: Response)=>void;
    const pending=new Promise<Response>(resolve=>{release=resolve;});
    const transport=jest.spyOn(globalThis,'fetch').mockImplementation(input=>
      requestUrl(input).endsWith('/recommendations')?pending:Promise.resolve(answer()));
    const service=client();
    const background=service.recommend(recommendation);
    try {
      await expect(service.chat(chat)).resolves.toMatchObject({status:'answered'});
      const body=transport.mock.calls[0][1]?.body;
      if (typeof body!=='string')throw new Error('Expected a serialized recommendation body');
      const sent=JSON.parse(body) as {user_id:string};
      expect(sent.user_id).toBe(userId);
    } finally {
      release(Response.json({user_id:userId,recommendations:[]}));
      await background;
    }
  });

  it('still rejects duplicate active planner requests and releases the lock afterward',async()=>{
    let release!: (value: Response)=>void;
    const pending=new Promise<Response>(resolve=>{release=resolve;});
    const transport=jest.spyOn(globalThis,'fetch').mockReturnValueOnce(pending).mockImplementation(()=>Promise.resolve(answer()));
    const service=client();const first=service.chat(chat);
    try {
      await expect(service.chat(chat)).rejects.toMatchObject({code:'AI_RATE_LIMITED'});
      expect(transport).toHaveBeenCalledTimes(1);
    } finally {release(answer());await first;}
    await expect(service.chat(chat)).resolves.toMatchObject({status:'answered'});
  });

  it('bounds background requests without consuming the remaining planner capacity',async()=>{
    const releases: Array<()=>void>=[];
    jest.spyOn(globalThis,'fetch').mockImplementation(input=>{
      if (!requestUrl(input).endsWith('/recommendations'))return Promise.resolve(answer());
      return new Promise<Response>(resolve=>{releases.push(()=>resolve(Response.json({user_id:userId,recommendations:[]})));});
    });
    const service=client();
    const background=Array.from({length:3},()=>service.recommend(recommendation));
    try {
      await expect(service.recommend(recommendation)).rejects.toMatchObject({code:'AI_RATE_LIMITED'});
      await expect(service.chat(chat)).resolves.toMatchObject({status:'answered'});
    } finally {releases.forEach(release=>release());await Promise.all(background);}
  });

  it('forwards AI_ROUTING_PROVIDER from platform settings to chat requests',async()=>{
    const transport=jest.spyOn(globalThis,'fetch').mockResolvedValue(answer());
    const settings={get:(key:string)=>key==='AI_ROUTING_PROVIDER'?'osrm':undefined} as never;
    const service=new FastApiTravelAiClient(
      new ConfigService({AI_API_KEY:'test-only',AI_BASE_URL:'http://ai.test',AI_TIMEOUT_MS:120000}),
      settings,
    );
    await expect(service.chat(chat)).resolves.toMatchObject({status:'answered'});
    const body=transport.mock.calls[0][1]?.body;
    if (typeof body!=='string')throw new Error('Expected a serialized chat body');
    const sent=JSON.parse(body) as {routing_provider?:string};
    expect(sent.routing_provider).toBe('osrm');
  });
});
