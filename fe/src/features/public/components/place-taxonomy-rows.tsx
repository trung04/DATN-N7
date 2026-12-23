interface PlaceTaxonomyRowsProps {
  categories: string[]
  topics: string[]
  maxCategories?: number
  maxTopics?: number
}

function dedupeNonEmpty(items: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of items) {
    const clean = raw.trim()
    if (!clean) continue
    const key = clean.toLocaleLowerCase('vi')
    if (seen.has(key)) continue
    seen.add(key)
    result.push(clean)
  }
  return result
}

export function PlaceTaxonomyRows({
  categories,
  topics,
  maxCategories = 2,
  maxTopics = 3,
}: PlaceTaxonomyRowsProps) {
  const uniqueCategories = dedupeNonEmpty(categories)
  const uniqueTopics = dedupeNonEmpty(topics)

  if (!uniqueCategories.length && !uniqueTopics.length) return null

  const visibleCategories = uniqueCategories.slice(0, maxCategories)
  const hiddenCategories = uniqueCategories.slice(maxCategories)
  const visibleTopics = uniqueTopics.slice(0, maxTopics)
  const hiddenTopics = uniqueTopics.slice(maxTopics)

  return (
    <div className="space-y-1.5">
      {visibleCategories.length > 0 && (
        <div
          aria-label="Loại hình địa điểm"
          className="flex flex-nowrap items-center gap-1.5 overflow-hidden"
        >
          {visibleCategories.map(category => (
            <span
              key={category}
              title={category}
              className="max-w-[160px] shrink-0 truncate rounded-full bg-brand-teal-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-teal"
            >
              {category}
            </span>
          ))}
          {hiddenCategories.length > 0 && (
            <span
              title={hiddenCategories.join(', ')}
              aria-label={`Còn ${hiddenCategories.length} loại hình khác: ${hiddenCategories.join(', ')}`}
              className="shrink-0 rounded-full bg-brand-navy-soft px-2 py-0.5 text-[11px] font-bold text-brand-navy"
            >
              …
            </span>
          )}
        </div>
      )}

      {visibleTopics.length > 0 && (
        <div
          aria-label="Chủ đề địa điểm"
          className="flex flex-nowrap items-center gap-1.5 overflow-hidden"
        >
          {visibleTopics.map(topic => (
            <span
              key={topic}
              title={topic}
              className="max-w-[130px] shrink-0 truncate rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600"
            >
              {topic}
            </span>
          ))}
          {hiddenTopics.length > 0 && (
            <span
              title={hiddenTopics.join(', ')}
              aria-label={`Còn ${hiddenTopics.length} chủ đề khác: ${hiddenTopics.join(', ')}`}
              className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600"
            >
              …
            </span>
          )}
        </div>
      )}
    </div>
  )
}
