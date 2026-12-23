import { Map as MapIcon, Menu, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react'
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
  mapOpen: boolean
  cities: string[]
  categories: Array<{ code: string; name: string }>
  onOpenNavDrawer: () => void
  onKeywordChange: (value: string) => void
  onSubmitKeyword: () => void
  onClearKeyword: () => void
  onSelectSemanticExample: (example: string) => void
  onChangeSearchMode: (mode: 'keyword' | 'semantic') => void
  onToggleFilters: () => void
  onCloseFilters: () => void
  onToggleMap: () => void
  onUpdateFilter: (key: string, value: string) => void
  onResetFilters: () => void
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
  mapOpen,
  cities,
  categories,
  onOpenNavDrawer,
  onKeywordChange,
  onSubmitKeyword,
  onClearKeyword,
  onSelectSemanticExample,
  onChangeSearchMode,
  onToggleFilters,
  onCloseFilters,
  onToggleMap,
  onUpdateFilter,
  onResetFilters,
}: ExploreSearchHeaderProps) {
  const activeFilterCount = Number(Boolean(city)) + Number(Boolean(category)) + Number(sort !== 'name' && sort !== 'relevance')
  const selectedCategoryName = categories.find(item => item.code === category)?.name

  return (
    <div className="rounded-2xl border border-slate-200 bg-white/95 px-3.5 py-3 shadow-[0_14px_34px_-16px_rgba(15,23,42,0.18)] backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-label="Mở menu điều hướng"
          title="Menu điều hướng"
          onClick={onOpenNavDrawer}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-brand-navy transition hover:border-brand-navy hover:bg-brand-navy-soft"
        >
          <Menu size={18} />
        </button>

        <form
          onSubmit={event => {
            event.preventDefault()
            onSubmitKeyword()
          }}
          className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-full border border-slate-200 bg-brand-surface pl-3.5 pr-1 focus-within:border-brand-navy focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-navy/10"
        >
          <Search size={15} className="shrink-0 text-slate-400" />
          <input
            aria-label="Tìm địa điểm"
            placeholder={
              searchMode === 'semantic'
                ? 'Mô tả trải nghiệm bạn muốn tìm...'
                : 'Nhập tên địa điểm, địa chỉ (hỗ trợ không dấu)...'
            }
            value={keyword}
            maxLength={200}
            onChange={event => onKeywordChange(event.target.value)}
            className="!mt-0 !h-8 !min-h-0 flex-1 !border-0 !bg-transparent !p-0 !text-sm !shadow-none focus:!ring-0"
          />
          {keyword && (
            <button
              type="button"
              aria-label="Xóa từ khóa"
              onClick={onClearKeyword}
              className="rounded-full p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            >
              <X size={14} />
            </button>
          )}
          <Button type="submit" size="sm" className="h-8 shrink-0 rounded-full px-4 text-xs">
            Tìm kiếm
          </Button>
        </form>

        <div
          role="group"
          aria-label="Chế độ tìm kiếm"
          className="inline-flex h-10 shrink-0 items-center rounded-full border border-slate-200 bg-slate-100 p-1 text-xs"
        >
          <button
            type="button"
            aria-pressed={searchMode === 'keyword'}
            onClick={() => onChangeSearchMode('keyword')}
            className={
              'rounded-full px-3 py-1 font-semibold transition '
              + (searchMode === 'keyword'
                ? 'bg-white text-brand-navy shadow-xs'
                : 'text-slate-600 hover:text-brand-navy')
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
                ? 'bg-brand-navy text-white shadow-xs'
                : 'text-slate-600 hover:text-brand-navy')
            }
          >
            <Sparkles size={12} />
            Tìm ngữ nghĩa AI
          </button>
        </div>

        <div className="relative">
          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={onToggleFilters}
            className={
              'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition '
              + (filtersOpen || activeFilterCount > 0
                ? 'border-brand-navy bg-brand-navy-soft text-brand-navy'
                : 'border-slate-200 bg-white text-slate-700 hover:border-brand-navy hover:text-brand-navy')
            }
          >
            <SlidersHorizontal size={14} />
            {filtersOpen ? 'Ẩn lọc' : 'Bộ lọc'}
            {activeFilterCount > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-navy px-1 text-[11px] font-bold text-white tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>

          {filtersOpen && (
            <div className="absolute right-0 top-[calc(100%+10px)] z-50 w-[min(340px,calc(100vw-32px))] rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_24px_48px_-16px_rgba(15,23,42,0.22)]">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h2 className="text-sm font-bold text-brand-navy">Bộ lọc địa điểm</h2>
                <button
                  type="button"
                  aria-label="Đóng bộ lọc"
                  onClick={onCloseFilters}
                  className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="grid gap-3 py-3.5">
                <label className="text-xs font-semibold text-slate-700">
                  Thành phố
                  <select
                    value={city}
                    onChange={event => onUpdateFilter('city', event.target.value)}
                    className="!mt-1 !h-9 !min-h-0 !text-xs"
                  >
                    <option value="">Tất cả</option>
                    {cities.map(value => (
                      <option key={value} value={value}>{value}</option>
                    ))}
                  </select>
                </label>

                <label className="text-xs font-semibold text-slate-700">
                  Loại hình
                  <select
                    value={category}
                    onChange={event => onUpdateFilter('category', event.target.value)}
                    className="!mt-1 !h-9 !min-h-0 !text-xs"
                  >
                    <option value="">Tất cả</option>
                    {categories.map(option => (
                      <option key={option.code} value={option.code}>{option.name}</option>
                    ))}
                  </select>
                </label>

                <label className="text-xs font-semibold text-slate-700">
                  Sắp xếp
                  <select
                    value={sort}
                    onChange={event => onUpdateFilter('sort', event.target.value)}
                    className="!mt-1 !h-9 !min-h-0 !text-xs"
                  >
                    {semanticActive && <option value="relevance">Phù hợp nhất (AI)</option>}
                    <option value="name">Tên A–Z</option>
                    <option value="rating">Đánh giá cao</option>
                  </select>
                </label>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="text-xs font-semibold text-slate-600 hover:text-brand-navy hover:underline"
                >
                  Xóa tất cả
                </button>
                <Button type="button" size="sm" className="h-8 rounded-full px-4 text-xs" onClick={onCloseFilters}>
                  Áp dụng
                </Button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          aria-label={mapOpen ? 'Ẩn bản đồ' : 'Hiện bản đồ'}
          onClick={onToggleMap}
          className="hidden h-10 shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 text-xs font-semibold text-brand-navy transition hover:border-brand-navy hover:bg-brand-navy-soft lg:inline-flex"
        >
          <MapIcon size={14} />
          <span>{mapOpen ? 'Ẩn bản đồ' : 'Mở bản đồ'}</span>
        </button>
      </div>

      {(categories.length > 0 || city || selectedCategoryName) && (
        <div
          aria-label="Lọc nhanh theo loại hình"
          className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]"
        >
          <button
            type="button"
            aria-pressed={!category}
            onClick={() => onUpdateFilter('category', '')}
            className={
              'shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition '
              + (!category
                ? 'border-brand-navy bg-brand-navy text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:border-brand-navy hover:text-brand-navy')
            }
          >
            Tất cả
          </button>
          {categories.map(option => {
            const active = category === option.code
            return (
              <button
                key={option.code}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateFilter('category', active ? '' : option.code)}
                className={
                  'shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition '
                  + (active
                    ? 'border-brand-navy bg-brand-navy text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-brand-navy hover:text-brand-navy')
                }
              >
                {option.name}
              </button>
            )
          })}

          {(city || selectedCategoryName) && (
            <>
              <span className="mx-1 h-4 w-px shrink-0 bg-slate-200" aria-hidden="true" />
              {city && (
                <button
                  type="button"
                  onClick={() => onUpdateFilter('city', '')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-navy-soft px-2.5 py-1 text-xs font-semibold text-brand-navy hover:bg-brand-navy hover:text-white"
                >
                  {city}
                  <X size={11} />
                </button>
              )}
              {selectedCategoryName && (
                <button
                  type="button"
                  onClick={() => onUpdateFilter('category', '')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-navy-soft px-2.5 py-1 text-xs font-semibold text-brand-navy hover:bg-brand-navy hover:text-white"
                >
                  {selectedCategoryName}
                  <X size={11} />
                </button>
              )}
            </>
          )}
        </div>
      )}

      {searchMode === 'semantic' && !q && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
          <span>Thử tìm theo ngữ nghĩa:</span>
          {SEMANTIC_QUERY_EXAMPLES.map(example => (
            <button
              key={example}
              type="button"
              onClick={() => onSelectSemanticExample(example)}
              className="rounded-full border border-slate-200 bg-brand-navy-soft px-2.5 py-0.5 font-medium text-brand-navy transition hover:border-brand-navy hover:bg-brand-navy hover:text-white"
            >
              {example}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
