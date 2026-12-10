"""Query and label specifications fixed before running retrieval methods."""
import re
import unicodedata
from functools import lru_cache

@lru_cache(maxsize=32768)
def fold(text):
    text=unicodedata.normalize('NFD',str(text).lower().replace('đ','d'))
    return re.sub(r'[^a-z0-9]+',' ',''.join(c for c in text if unicodedata.category(c)!='Mn')).strip()

CONCEPTS={
 'beach':['bãi biển','bãi tắm','beach'],
 'temple':['chùa','phật','pagoda','buddhist','temple','thiền','tịnh xá','tâm linh'],
 'museum':['bảo tàng','museum'], 'park':['công viên','park'],
 'waterfall':['thác nước','thác','waterfall'], 'bridge':['cầu','bridge'],
 'mountain':['núi','mountain','đỉnh','hill'], 'night_market':['chợ đêm','night market'],
 'cave':['hang động','hang','cave','grotto'], 'heritage':['di tích','di sản','cổ','heritage','historic'],
 'seafood':['hải sản','seafood','cá biển','tôm hùm'],
 'vegan':['chay','vegan','vegetarian'], 'coffee':['cà phê','cafe','coffee'],
 'mi_quang':['mì quảng','mỳ quảng'], 'banh_xeo':['bánh xèo'], 'banh_mi':['bánh mì','banh mi'],
 'pizza':['pizza','italian','món ý'], 'korean':['hàn quốc','korean'],
 'japanese':['nhật bản','nhật','japanese','sushi','ramen'],
 'vietnamese':['việt nam','vietnamese','món việt','ẩm thực việt'],
 'pool':['bể bơi','hồ bơi','pool','swimming'], 'spa':['spa','massage','mát xa'],
 'gym':['phòng tập','thể dục','gym','fitness'],
 'breakfast':['bữa sáng','điểm tâm','breakfast'], 'homestay':['homestay'],
 'quiet':['yên tĩnh','thanh tịnh','thanh bình','quiet','peaceful','tranquil'],
 'view':['ngắm cảnh','view','cảnh quan','panorama'],
 'family':['gia đình','trẻ em','family','kids','children'],
 'garden':['sân vườn','vườn','garden'], 'vegetables':['rau','vegetables','vegetarian','chay','vegan'],
 'resort':['resort','khu nghỉ dưỡng'], 'bar':['quầy bar','bar','pub'],
 'parking':['bãi đỗ xe','bãi đậu xe','chỗ đỗ xe','đỗ xe','đậu xe','parking'],
}

# Each tuple is query text, venue type, required concepts. Texts are authored,
# not selected based on the measured ranker outputs.
SIMPLE=[
 ('Tìm bãi biển để tắm và nghỉ ngơi','Attraction',['beach']),
 ('Tôi muốn tham quan các ngôi chùa','Attraction',['temple']),
 ('Tìm bảo tàng để tham quan','Attraction',['museum']),
 ('Có công viên nào để đi dạo không?','Attraction',['park']),
 ('Tôi muốn khám phá thác nước','Attraction',['waterfall']),
 ('Tìm các cây cầu để tham quan','Attraction',['bridge']),
 ('Tìm điểm tham quan trên núi','Attraction',['mountain']),
 ('Có chợ đêm nào để khám phá?','Attraction',['night_market']),
 ('Tôi muốn tham quan hang động','Attraction',['cave']),
 ('Gợi ý những di tích và công trình cổ','Attraction',['heritage']),
 ('Tìm nhà hàng hải sản','Restaurant',['seafood']),
 ('Tôi cần tìm quán ăn chay','Restaurant',['vegan']),
 ('Tìm một quán cà phê','Restaurant',['coffee']),
 ('Quán mì Quảng ở đâu?','Restaurant',['mi_quang']),
 ('Tìm quán bán bánh xèo','Restaurant',['banh_xeo']),
 ('Tôi muốn ăn bánh mì','Restaurant',['banh_mi']),
 ('Tìm nhà hàng phục vụ pizza','Restaurant',['pizza']),
 ('Tôi muốn ăn món Hàn Quốc','Restaurant',['korean']),
 ('Tìm nhà hàng món Nhật','Restaurant',['japanese']),
 ('Tôi muốn thưởng thức món Việt','Restaurant',['vietnamese']),
 ('Tìm khách sạn có hồ bơi','Hotel',['pool']),
 ('Tôi muốn khách sạn có spa','Hotel',['spa']),
 ('Tìm khách sạn có phòng tập thể dục','Hotel',['gym']),
 ('Khách sạn nào phục vụ bữa sáng?','Hotel',['breakfast']),
 ('Tôi muốn ở homestay','Hotel',['homestay']),
]
MULTI=[
 ('Tìm khách sạn có hồ bơi và spa','Hotel',['pool','spa']),
 ('Khách sạn có hồ bơi và phòng tập thể dục','Hotel',['pool','gym']),
 ('Tôi cần khách sạn có spa và phòng tập','Hotel',['spa','gym']),
 ('Khách sạn phục vụ bữa sáng và có hồ bơi','Hotel',['breakfast','pool']),
 ('Khách sạn có spa, hồ bơi và phòng gym','Hotel',['spa','pool','gym']),
 ('Tìm khu nghỉ dưỡng có hồ bơi','Hotel',['resort','pool']),
 ('Khu nghỉ dưỡng có dịch vụ spa','Hotel',['resort','spa']),
 ('Tìm homestay có hồ bơi','Hotel',['homestay','pool']),
 ('Homestay có không gian sân vườn','Hotel',['homestay','garden']),
 ('Khách sạn có hồ bơi và bãi đỗ xe','Hotel',['pool','parking']),
 ('Tôi muốn khách sạn có spa và phục vụ bữa sáng','Hotel',['spa','breakfast']),
 ('Nhà hàng món Việt có hải sản','Restaurant',['vietnamese','seafood']),
 ('Nhà hàng món Việt có món chay','Restaurant',['vietnamese','vegan']),
 ('Quán cà phê có sân vườn','Restaurant',['coffee','garden']),
 ('Quán cà phê có không gian yên tĩnh','Restaurant',['coffee','quiet']),
 ('Quán ăn chay có sân vườn','Restaurant',['vegan','garden']),
 ('Nhà hàng hải sản phù hợp gia đình','Restaurant',['seafood','family']),
 ('Nhà hàng Nhật có phục vụ hải sản','Restaurant',['japanese','seafood']),
 ('Tìm quán vừa có cà phê vừa có quầy bar','Restaurant',['coffee','bar']),
 ('Quán món Việt có bánh mì','Restaurant',['vietnamese','banh_mi']),
 ('Chùa có không gian yên tĩnh','Attraction',['temple','quiet']),
 ('Chùa ở khu vực núi để ngắm cảnh','Attraction',['temple','mountain','view']),
 ('Công viên có không gian vườn cây','Attraction',['park','garden']),
 ('Điểm tham quan có núi và hang động','Attraction',['mountain','cave']),
 ('Di tích có yếu tố chùa hoặc đền','Attraction',['heritage','temple']),
]
PARAPHRASE=[
 ('Muốn xuống nước rồi nằm nghỉ trên bờ cát','Attraction',['beach']),
 ('Tôi muốn tìm nơi lễ Phật và vãn cảnh','Attraction',['temple']),
 ('Nơi trưng bày hiện vật để tìm hiểu chuyện xưa','Attraction',['museum']),
 ('Chỗ công cộng có cây xanh để tản bộ','Attraction',['park']),
 ('Muốn xem dòng nước đổ từ trên cao giữa thiên nhiên','Attraction',['waterfall']),
 ('Công trình bắc qua sông có thể ghé ngắm','Attraction',['bridge']),
 ('Tôi thích lên cao khám phá địa hình đồi núi','Attraction',['mountain']),
 ('Nơi có nhiều gian hàng hoạt động khi trời tối','Attraction',['night_market']),
 ('Muốn khám phá khoảng không tự nhiên bên trong lòng núi','Attraction',['cave']),
 ('Tìm những dấu tích kiến trúc được lưu lại từ xưa','Attraction',['heritage']),
 ('Tôi muốn ăn tôm, cua và các món từ biển','Restaurant',['seafood']),
 ('Tôi không ăn thịt cá, cần quán chuyên món thực vật','Restaurant',['vegan']),
 ('Muốn tìm chỗ uống một ly espresso','Restaurant',['coffee']),
 ('Muốn ăn món mì đặc trưng xứ Quảng','Restaurant',['mi_quang']),
 ('Tìm quán làm món bánh bột gạo đổ chảo ăn kèm rau sống','Restaurant',['banh_xeo']),
 ('Muốn mua ổ bánh có nhân để ăn nhanh','Restaurant',['banh_mi']),
 ('Tôi muốn ăn bánh nướng kiểu Ý phủ phô mai','Restaurant',['pizza']),
 ('Tôi muốn thử kimchi và đồ ăn xứ Hàn','Restaurant',['korean']),
 ('Chỗ nào phục vụ sushi hoặc ramen?','Restaurant',['japanese']),
 ('Muốn thưởng thức ẩm thực truyền thống nước mình','Restaurant',['vietnamese']),
 ('Nơi lưu trú có chỗ để bơi lội','Hotel',['pool']),
 ('Muốn ở nơi có dịch vụ massage thư giãn','Hotel',['spa']),
 ('Tôi muốn giữ thói quen tập luyện khi đi nghỉ','Hotel',['gym']),
 ('Nơi lưu trú có phục vụ bữa ăn đầu ngày','Hotel',['breakfast']),
 ('Tôi thích kiểu lưu trú homestay thay vì khách sạn lớn','Hotel',['homestay']),
]
NEGATIVE=[
 ('Tìm khách sạn có sân trượt tuyết trong nhà','Hotel',['sân trượt tuyết trong nhà','indoor ski']),
 ('Khách sạn có rạp chiếu phim IMAX riêng','Hotel',['imax']),
 ('Tìm khách sạn có đài quan sát thiên văn chuyên dụng','Hotel',['đài quan sát thiên văn','astronomical observatory']),
 ('Khách sạn có trường đua ngựa trong khuôn viên','Hotel',['trường đua ngựa','horse racing track']),
 ('Khách sạn có đường đua kart trong nhà','Hotel',['indoor kart','đường đua kart trong nhà']),
 ('Nhà hàng phục vụ món ăn trên khinh khí cầu','Restaurant',['khinh khí cầu','hot air balloon']),
 ('Nhà hàng có biểu diễn cá heo tại bàn ăn','Restaurant',['biểu diễn cá heo','dolphin show']),
 ('Nhà hàng nằm trong một tàu ngầm đang hoạt động','Restaurant',['tàu ngầm','submarine restaurant']),
 ('Quán cà phê có sân trượt băng thật trong nhà','Restaurant',['sân trượt băng','ice skating']),
 ('Nhà hàng có khu trải nghiệm đi bộ ngoài không gian','Restaurant',['đi bộ ngoài không gian','spacewalk']),
 ('Điểm tham quan có đường đua xe Công thức 1','Attraction',['công thức 1','formula 1','formula one']),
 ('Tôi muốn tham quan bảo tàng hóa thạch khủng long chuyên biệt','Attraction',['hóa thạch khủng long','dinosaur fossil']),
 ('Điểm du lịch có đường hầm trượt tuyết bằng băng thật','Attraction',['đường hầm trượt tuyết','ski tunnel']),
 ('Tìm khu tham quan có trải nghiệm ngắm cực quang tự nhiên','Attraction',['cực quang','aurora']),
 ('Tôi muốn tham quan mỏ kim cương đang khai thác','Attraction',['mỏ kim cương','diamond mine']),
]

def make_queries(catalog):
    queries=[]
    def add(text,kind,criteria,category,family,city='Đà Nẵng',target=None):
        queries.append({'query_id':f'Q{len(queries)+1:03d}','query':text,
            'filters':{'city':city,'place_type':kind},'infer_filters':False,
            'category':category,'family':family,'criteria':criteria,'target_name':target,
            'split':'validation' if family%5==0 else 'test'})
    for i,(text,kind,criteria) in enumerate(SIMPLE):add(text,kind,criteria,'simple',i)
    for i,(text,kind,criteria) in enumerate(MULTI):add(text,kind,criteria,'multi',25+i)
    for i,(text,kind,criteria) in enumerate(PARAPHRASE):add(text,kind,criteria,'paraphrase',i)
    for kind in ('Attraction','Restaurant','Hotel'):
        candidates=sorted((p for p in catalog if p['city']=='Đà Nẵng' and p['place_type']==kind and
            8<=len(p['name'])<=85 and re.search(r'[a-zA-ZÀ-ỹ]',p['name']) and not re.search(r'[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]',p['name'])),
            key=lambda p:(-p.get('review_count',0),p['place_id']))
        chosen=[];seen=set()
        for p in candidates:
            if fold(p['name']) not in seen:chosen.append(p);seen.add(fold(p['name']))
            if len(chosen)==5:break
        assert len(chosen)==5
        for p in chosen:
            family=50+sum(q['category']=='entity' for q in queries)
            add(p['name'],kind,[],'entity',family,target=p['name'])
    entities=[q for q in queries if q['category']=='entity']
    for i,q in enumerate(entities):
        text=fold(q['target_name'])
        if i%3==1:
            words=text.split();longest=max(range(len(words)),key=lambda j:len(words[j]))
            word=words[longest]
            if len(word)>3:words[longest]=word[:1]+word[2:]
            text=' '.join(words)
        elif i%3==2:text='  '+text.upper().replace(' ','  ')+'  '
        add(text,q['filters']['place_type'],[],'noisy',q['family'],target=q['target_name'])
    for i,(text,kind,terms) in enumerate(NEGATIVE):
        key=f'unsupported_{i}';CONCEPTS[key]=terms
        add(text,kind,[key],'no_evidence',65+i)
    assert len(queries)==120
    return queries

@lru_cache(maxsize=32768)
def evidence_text(text):
    # Accent folding belongs to entity lookup, not semantic evidence: "hàng"
    # is not "hang", "Đông" is not "động", and "chạy" is not "chay".
    return ' '+re.sub(r'[\W_]+',' ',unicodedata.normalize('NFC',str(text)).casefold()).strip()+' '

def has(text,terms):
    value=evidence_text(text)
    for term in terms:
        needle=evidence_text(term)
        start=0
        while (position:=value.find(needle,start))>=0:
            prefix=value[max(0,position-60):position]
            # Explicit local negation is not positive catalog evidence.
            if not re.search(r'(?:không có|không hỗ trợ|không cung cấp|không phục vụ|chưa có|no|without)\s*$',prefix):return True
            start=position+1
    return False

def label(query,place):
    if query['target_name']:
        return (3,'normalized entity match') if fold(place['name'])==fold(query['target_name']) else (0,'different entity')
    structured=' '.join([place['name'],*place.get('categories',[]),*place.get('tags',[]),*place.get('amenities',[])])
    description=place.get('description') or ''
    terms=[CONCEPTS[c] for c in query['criteria']]
    hit_struct=[has(structured,t) or (concept=='cave' and evidence_text(place['name']).startswith(' động '))
                for concept,t in zip(query['criteria'],terms)]
    hit_all=[strong or has(structured+' '+description,t) for strong,t in zip(hit_struct,terms)]
    if all(hit_struct):return 3,'all concepts in structured catalog fields'
    if all(hit_all):return 2,'all concepts supported including description'
    if any(hit_all):return 1,'only some required concepts supported'
    return 0,'no supporting catalog evidence; not verified absence in real world'
