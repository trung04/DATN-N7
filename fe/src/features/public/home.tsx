import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowRight, BookmarkCheck, Route, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HotelDestinationSearch } from '@/components/hotel-destination-search'
import { HotelSearchForm } from '@/components/hotel-search-form'
import { DetailLink, ErrorState, LoadingState } from '@/components/common'
import { DestinationCard, HotelCard } from './catalog'
import { useFeaturedHotels, usePublicAmenities, usePublicPlaceOptions, usePublicPlaces } from '@/hooks/data'
import { errorMessage, nights, todayPlus } from '@/lib/utils'
import { heroImage, travelImage } from '@/lib/travel-images'
import { hotelSearchParams, type HotelSearchSelection } from '@/lib/hotel-search'
import { getTopCities } from '@/lib/featured-cities'
import { buildPriceFilterOptions } from '@/lib/price-filters'
import { usePublicRoomsCatalog } from '@/hooks/data'

export function HomePage() {
  const placeOptions = usePublicPlaceOptions()
  const featuredHotels = useFeaturedHotels(4)
  const featuredPlaces = usePublicPlaces({ page: 1, limit: 4, sortBy: 'averageRating', sortOrder: 'DESC' })
  const amenities = usePublicAmenities()
  const [filtersOpened, setFiltersOpened] = useState(false)
  const roomsCatalog = usePublicRoomsCatalog(filtersOpened)
  const topCities = getTopCities(placeOptions.data, 4)
  const priceOptions = buildPriceFilterOptions((roomsCatalog.data ?? []).map(room => room.basePrice))
  const isLoading = placeOptions.isPending || featuredHotels.isPending || featuredPlaces.isPending
  const error = placeOptions.error ?? featuredHotels.error ?? featuredPlaces.error
  const navigate = useNavigate()
  const [city, setCity] = useState('')
  const [destination, setDestination] = useState<HotelSearchSelection | null>(null)
  const [filters, setFilters] = useState(() => new URLSearchParams({ checkIn: todayPlus(7), checkOut: todayPlus(9), adults: '2', rooms: '1' }))
  const updateFilters = (values: Record<string, string>) => setFilters(previous => {
    const next = new URLSearchParams(previous)
    Object.entries(values).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key))
    return next
  })
  const [searchError, setSearchError] = useState('')

  const searchHotels = (event: FormEvent) => {
    event.preventDefault()
    const checkIn = filters.get('checkIn') ?? todayPlus(7)
    const checkOut = filters.get('checkOut') ?? todayPlus(9)
    const adults = Number(filters.get('adults') ?? 2)
    if (checkIn < todayPlus(0) || nights(checkIn, checkOut) < 1 || adults < 1) {
      setSearchError('Kiểm tra ngày nhận, trả phòng và số khách.')
      return
    }
    setSearchError('')
    const params = new URLSearchParams(filters)
    Object.entries(hotelSearchParams(destination, city)).forEach(([key, value]) => { if (value) params.set(key, value) })
    navigate('/hotels?' + params)
  }

  return <div className="home-page bg-brand-surface">
    <section className="home-hero-container pb-4">
      <div className="home-hero relative flex items-center overflow-hidden bg-brand-navy text-white">
        <img src={heroImage} alt="Bờ biển Đà Nẵng" className="absolute inset-0 h-full w-full object-cover object-center opacity-75" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0F2942]/92 via-brand-navy/68 to-transparent" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0F2942]/75 via-[#0F2942]/20 to-transparent" />
        <div className="container-travel relative z-10 w-full">
          <div className="home-hero-content pb-20 pt-28">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/15 px-3.5 py-1.5 text-xs font-medium tracking-wide backdrop-blur-md"><Sparkles size={14} />Khám phá Việt Nam theo cách của bạn</span>
            <h1 className="mt-6 text-3xl font-extrabold leading-[1.15] tracking-tight sm:text-4xl lg:text-5xl">Khám phá hành trình phù hợp với bạn</h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-100/90 md:text-lg">Tìm nơi ở, chọn trải nghiệm yêu thích và sắp xếp từng ngày thành một chuyến đi thật dễ hình dung.</p>
            <div className="mt-8 flex flex-wrap gap-3.5"><Button asChild size="lg" className="rounded-xl bg-white px-6 text-brand-navy shadow-lg hover:bg-slate-50"><Link to="/ai/trip-planner"><Sparkles size={18} className="text-brand-teal" />Lập lịch trình với AI</Link></Button><Button asChild size="lg" variant="secondary" className="rounded-xl border-white/30 bg-white/10 px-6 text-white backdrop-blur-md hover:bg-white/20"><Link to="/explore">Khám phá điểm đến<ArrowRight size={17} /></Link></Button></div>
          </div>
        </div>
      </div>
      <HotelSearchForm className="home-search -mt-10" values={filters} onChange={updateFilters} onSubmit={searchHotels} error={searchError}
        availableAmenities={amenities.data ?? []}
        maxPriceOptions={priceOptions}
        onToggleFilters={setFiltersOpened}
        destination={<HotelDestinationSearch value={city} onChange={value => { setCity(value); setDestination(null) }} onSelect={selection => { setCity(selection.label); setDestination(selection) }} />} />
      {topCities.length > 0 && <div className="home-popular mt-4 flex flex-wrap items-center justify-center gap-2 text-lg text-slate-500"><span className="font-medium text-slate-600">Điểm đến phổ biến:</span>{topCities.map(x => <Link key={x} to={'/explore?city=' + encodeURIComponent(x)} className="rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 transition hover:border-brand-navy hover:text-brand-navy">{x}</Link>)}</div>}
    </section>

    {isLoading ? <LoadingState /> : error ? <div className="container-travel section-pad"><ErrorState message={errorMessage(error)} /></div> : <>
      <section className="container-travel section-pad">
        <SectionHeading eyebrow="Truyền cảm hứng" title="Bắt đầu từ một nơi bạn muốn đến" description="Từ biển xanh đến phố cổ, chọn điểm đến rồi tạo hành trình của riêng bạn." to="/explore" link="Xem tất cả" />
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">{topCities.map(cityName => {
          const count = placeOptions.data?.cityCounts?.[cityName] ?? 0
          return <Link key={cityName} to={'/explore?city=' + encodeURIComponent(cityName)} className="group relative flex aspect-[4/5] items-end overflow-hidden rounded-2xl bg-slate-200 p-6 text-white shadow-[0_12px_32px_-12px_rgba(15,23,42,0.14)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy sm:aspect-[3/4]"><img src={travelImage(cityName)} alt={'Ảnh ' + cityName} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" /><span className="absolute inset-0 bg-gradient-to-t from-slate-900/80 via-slate-900/20 to-transparent" /><span className="relative"><strong className="block text-xl font-bold">{cityName}</strong><span className="mt-0.5 block text-sm text-slate-200 tabular-nums">{count} địa điểm trong danh mục</span></span><span className="relative ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 backdrop-blur-md transition-colors group-hover:bg-white group-hover:text-brand-navy"><ArrowRight size={17} /></span></Link>
        })}</div>
      </section>
      <section className="bg-slate-100/80 py-16"><div className="container-travel">
        <div className="mx-auto mb-10 max-w-2xl text-center">
          <h2 className="text-2xl font-bold tracking-tight text-brand-navy md:text-3xl">Lên lịch trình tự động cùng AI</h2>
          <p className="mt-3 text-sm leading-6 text-slate-600 md:text-base">
            Tạo lịch trình theo từng ngày từ danh sách địa điểm thực tế trong hệ thống.
          </p>
        </div>
        <div className="grid gap-6 md:grid-cols-3">{[
          ['01', '01 Chọn chuyến đi', 'Chọn điểm đến và số ngày dự kiến; mô tả thêm sở thích nếu muốn.', Route],
          ['02', '02 AI gợi ý lịch trình', 'AI sắp xếp các điểm tham quan theo từng ngày và tuyến đường hợp lý.', Sparkles],
          ['03', '03 Tinh chỉnh & lưu lịch trình', 'Thêm, bớt hoặc sắp xếp lại địa điểm, chia sẻ và lưu vào chuyến đi của bạn.', BookmarkCheck],
        ].map(([number, title, text, Icon]) => {
          const StepIcon = Icon as typeof Route
          return (
            <div key={number as string} className="rounded-2xl border border-slate-200/80 bg-white p-7 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_20px_40px_-14px_rgba(30,58,95,0.14)]">
              <div className="mb-5 flex items-center justify-between">
                <span className="inline-flex h-7 items-center justify-center rounded-full bg-brand-teal-soft px-3 text-xs font-bold text-brand-teal tabular-nums">{number as string}</span>
                <StepIcon size={24} strokeWidth={1.85} className="text-brand-navy" />
              </div>
              <h3 className="text-lg font-bold text-brand-navy">{title as string}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{text as string}</p>
            </div>
          )
        })}</div>
        <div className="mt-9 text-center">
          <Button asChild size="lg" className="rounded-xl px-6">
            <Link to="/ai/trip-planner">
              <Sparkles size={17} />
              Bắt đầu lập lịch trình với AI
              <ArrowRight size={17} />
            </Link>
          </Button>
        </div>
      </div></section>
      <section className="container-travel section-pad"><SectionHeading eyebrow="Nơi ở" title="Khách sạn cho hành trình sắp tới" description="So sánh tiện nghi và mức giá trước khi chọn phòng." to="/hotels" link="Tìm khách sạn" /><div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{(featuredHotels.data ?? []).map(item => <HotelCard key={item.id} item={item} price={item.minPrice ?? 0} />)}</div></section>
      <section className="border-t border-slate-200/80 bg-white"><div className="container-travel section-pad"><SectionHeading eyebrow="Trải nghiệm" title="Khám phá điểm đến nổi bật" description="Tìm những địa điểm phù hợp cho hành trình sắp tới." to="/explore" link="Khám phá thêm" /><div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{(featuredPlaces.data?.data ?? []).map(item => <DestinationCard key={item.id} item={item} />)}</div></div></section>
    </>}
  </div>
}

function SectionHeading({ eyebrow, title, description, to, link }: { eyebrow: string; title: string; description: string; to: string; link: string }) {
  return <div className="mb-8 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-brand-teal">{eyebrow}</p><h2 className="mt-2 text-2xl font-bold tracking-tight text-brand-navy md:text-3xl">{title}</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">{description}</p></div><DetailLink to={to}>{link}</DetailLink></div>
}
