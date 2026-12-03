import { Compass, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SEMANTIC_QUERY_EXAMPLES } from './explore-mappers'

export interface ExploreSearchHeaderProps {
  q: string
  keyword: string
  searchMode: 'keyword' | 'semantic'
  semanticActive: boolean
  city: string
  category: string
  sort: string
  filtersOpen: boolean
  cities: string[]
  categories: Array<{ code: string; name: string }>
  onKeywordChange: (value: string) => void
  onSubmitKeyword: () => void
  onClearKeyword: () => void
  onSelectSemanticExample: (example: string) => void
  onChangeSearchMode: (mode: 'keyword' | 'semantic') => void
  onToggleFilters: () => void
  onUpdateFilter: (key: string, value: string) => void
}

export function ExploreSearchHeader({
  q,
  keyword,
  searchMode,
  semanticActive,
  city,
  category,
  sort,
  filtersOpen,
  cities,
  categories,
  onKeywordChange,
  onSubmitKeyword,
  onClearKeyword,
  onSelectSemanticExample,
  onChangeSearchMode,
  onToggleFilters,
  onUpdateFilter,
}: ExploreSearchHeaderProps) {
  return (
    <header className="shrink-0 border-b border-slate-200 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
            <Compass size={17} className="shrink-0 text-[#1E3A5F]" />
            <span className="truncate">Khám phá điểm đến</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Chế độ tìm kiếm"
            className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5 text-xs"
          >
            <button
              type="button"
              aria-pressed={searchMode === 'keyword'}
              onClick={() => onChangeSearchMode('keyword')}
              className={
                'rounded-full px-3 py-1 font-semibold transition '
                + (searchMode === 'keyword'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900')
              }
            >
              Tìm từ khóa
            </button>
            <button
              type="button"
              aria-pressed={searchMode === 'semantic'}
              onClick={() => onChangeSearchMode('semantic')}
              className={
                'inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold transition '
                + (searchMode === 'semantic'
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900')
              }
            >
              <Sparkles size={12} />
              Tìm ngữ nghĩa AI
            </button>
          </div>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-xs text-slate-600"
            onClick={onToggleFilters}
          >
            <SlidersHorizontal size={14} />
            {filtersOpen ? 'Ẩn lọc' : 'Bộ lọc'}
          </Button>
        </div>
      </div>

      <form
        onSubmit={event => {
          event.preventDefault()
          onSubmitKeyword()
        }}
        className="mt-2.5 flex items-center gap-2"
      >
        <div className="relative min-w-0 flex-1">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            aria-label="Tìm địa điểm"
            placeholder={
              searchMode === 'semantic'
                ? 'Mô tả trải nghiệm bạn muốn, vd: quán cà phê yên tĩnh ngắm biển...'
                : 'Nhập tên địa điểm, địa chỉ (hỗ trợ không dấu, vd: bien my khe)...'
            }
            value={keyword}
            maxLength={200}
            onChange={event => onKeywordChange(event.target.value)}
            className="!mt-0 !h-10 !pl-9 !pr-8 !text-sm"
          />
          {keyword && (
            <button
              type="button"
              aria-label="Xóa từ khóa"
              onClick={onClearKeyword}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <Button type="submit" className="h-10 shrink-0 bg-[#1E3A5F] px-4 hover:bg-[#294E7B]">
          Tìm kiếm
        </Button>
      </form>

      {searchMode === 'semantic' && !q && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
          <span>Thử tìm theo ngữ nghĩa:</span>
          {SEMANTIC_QUERY_EXAMPLES.map(example => (
            <button
              key={example}
              type="button"
              onClick={() => onSelectSemanticExample(example)}
              className="rounded-full border border-[#D7E3EE] bg-[#EAF0F6]/70 px-2.5 py-0.5 font-medium text-[#1E3A5F] transition hover:bg-[#EAF0F6]"
            >
              {example}
            </button>
          ))}
        </div>
      )}

      {filtersOpen && (
        <div className="mt-2.5 grid gap-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 sm:grid-cols-3">
          <label className="text-xs font-medium text-slate-700">
            Thành phố
            <select
              value={city}
              onChange={event => onUpdateFilter('city', event.target.value)}
              className="!mt-1 !h-9 !text-xs"
            >
              <option value="">Tất cả</option>
              {cities.map(value => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>

          <label className="text-xs font-medium text-slate-700">
            Loại hình
            <select
              value={category}
              onChange={event => onUpdateFilter('category', event.target.value)}
              className="!mt-1 !h-9 !text-xs"
            >
              <option value="">Tất cả</option>
              {categories.map(option => (
                <option key={option.code} value={option.code}>{option.name}</option>
              ))}
            </select>
          </label>

          <label className="text-xs font-medium text-slate-700">
            Sắp xếp
            <select
              value={sort}
              onChange={event => onUpdateFilter('sort', event.target.value)}
              className="!mt-1 !h-9 !text-xs"
            >
              {semanticActive && <option value="relevance">Phù hợp nhất (AI)</option>}
              <option value="name">Tên A–Z</option>
              <option value="rating">Đánh giá cao</option>
            </select>
          </label>
        </div>
      )}
    </header>
  )
}
