import type { PlaceWeekday, PlaceWeeklyOpeningHours } from '@/types/domain'

export interface OpeningHourRow {
  key: string
  label: string
  value: string
  isToday: boolean
}

interface WeekdayMeta {
  key: PlaceWeekday
  label: string
  jsDay: number
  order: number
}

const WEEKDAYS: WeekdayMeta[] = [
  { key: 'monday', label: 'Thứ 2', jsDay: 1, order: 0 },
  { key: 'tuesday', label: 'Thứ 3', jsDay: 2, order: 1 },
  { key: 'wednesday', label: 'Thứ 4', jsDay: 3, order: 2 },
  { key: 'thursday', label: 'Thứ 5', jsDay: 4, order: 3 },
  { key: 'friday', label: 'Thứ 6', jsDay: 5, order: 4 },
  { key: 'saturday', label: 'Thứ 7', jsDay: 6, order: 5 },
  { key: 'sunday', label: 'Chủ nhật', jsDay: 0, order: 6 },
]

const WEEKDAY_ALIASES: Record<string, WeekdayMeta> = {
  monday: WEEKDAYS[0]!,
  mon: WEEKDAYS[0]!,
  'thu 2': WEEKDAYS[0]!,
  'thu hai': WEEKDAYS[0]!,
  t2: WEEKDAYS[0]!,
  tuesday: WEEKDAYS[1]!,
  tue: WEEKDAYS[1]!,
  tues: WEEKDAYS[1]!,
  'thu 3': WEEKDAYS[1]!,
  'thu ba': WEEKDAYS[1]!,
  t3: WEEKDAYS[1]!,
  wednesday: WEEKDAYS[2]!,
  wed: WEEKDAYS[2]!,
  'thu 4': WEEKDAYS[2]!,
  'thu tu': WEEKDAYS[2]!,
  t4: WEEKDAYS[2]!,
  thursday: WEEKDAYS[3]!,
  thu: WEEKDAYS[3]!,
  thur: WEEKDAYS[3]!,
  thurs: WEEKDAYS[3]!,
  'thu 5': WEEKDAYS[3]!,
  'thu nam': WEEKDAYS[3]!,
  t5: WEEKDAYS[3]!,
  friday: WEEKDAYS[4]!,
  fri: WEEKDAYS[4]!,
  'thu 6': WEEKDAYS[4]!,
  'thu sau': WEEKDAYS[4]!,
  t6: WEEKDAYS[4]!,
  saturday: WEEKDAYS[5]!,
  sat: WEEKDAYS[5]!,
  'thu 7': WEEKDAYS[5]!,
  'thu bay': WEEKDAYS[5]!,
  t7: WEEKDAYS[5]!,
  sunday: WEEKDAYS[6]!,
  sun: WEEKDAYS[6]!,
  'chu nhat': WEEKDAYS[6]!,
  cn: WEEKDAYS[6]!,
}

function normalizeLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
}

function matchWeekday(raw: string): WeekdayMeta | null {
  return WEEKDAY_ALIASES[normalizeLookupKey(raw)] ?? null
}

function formatOpeningValue(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim()
  if (Array.isArray(raw)) {
    const parts = raw
      .map(entry => formatOpeningValue(entry))
      .filter(Boolean)
    return parts.length ? parts.join(', ') : 'Đóng cửa'
  }
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    if (typeof record.start === 'string' && typeof record.end === 'string') {
      return `${record.start.trim()} – ${record.end.trim()}`
    }
    if (typeof record.open === 'string' && typeof record.close === 'string') {
      return `${record.open.trim()} – ${record.close.trim()}`
    }
  }
  return ''
}

function capitalizeLabel(label: string): string {
  const trimmed = label.trim()
  if (!trimmed) return trimmed
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

function parseJsonDisplay(raw: string, todayJsDay: number): OpeningHourRow[] | null {
  if (!raw.startsWith('{') && !raw.startsWith('[')) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }

  if (parsed && !Array.isArray(parsed) && typeof parsed === 'object') {
    const entries = Object.entries(parsed as Record<string, unknown>)
    if (!entries.length) return []

    const mapped: Array<OpeningHourRow & { order: number }> = []
    entries.forEach(([rawKey, rawVal], index) => {
      const value = formatOpeningValue(rawVal)
      if (!value) return
      const weekday = matchWeekday(rawKey)
      mapped.push({
        key: weekday?.key ?? `json-${index}`,
        label: weekday?.label ?? capitalizeLabel(rawKey),
        value,
        isToday: weekday ? weekday.jsDay === todayJsDay : false,
        order: weekday ? weekday.order : 100 + index,
      })
    })

    mapped.sort((a, b) => a.order - b.order)
    return mapped.map(({ key, label, value, isToday }) => ({
      key,
      label,
      value,
      isToday,
    }))
  }

  if (Array.isArray(parsed)) {
    const items = parsed
      .map(item => (typeof item === 'string' ? item.trim() : formatOpeningValue(item)))
      .filter(Boolean)
    if (!items.length) return []
    return parseDelimitedParts(items, todayJsDay)
  }

  return null
}

function parseDelimitedParts(parts: string[], todayJsDay: number): OpeningHourRow[] {
  const mapped = parts.map((part, index) => {
    const separator = part.indexOf(':')
    const candidateLabel = separator > 0 && separator < 24 ? part.slice(0, separator).trim() : ''
    if (candidateLabel && /[A-Za-zÀ-ỹ]/u.test(candidateLabel)) {
      const value = part.slice(separator + 1).trim()
      const weekday = matchWeekday(candidateLabel)
      return {
        key: weekday?.key ?? `row-${index}`,
        label: weekday?.label ?? capitalizeLabel(candidateLabel),
        value: value || part,
        isToday: weekday ? weekday.jsDay === todayJsDay : false,
        order: weekday ? weekday.order : 100 + index,
        isWeekday: Boolean(weekday),
      }
    }
    return {
      key: `row-${index}`,
      label: parts.length === 1 ? 'Hằng ngày' : `Khung giờ ${index + 1}`,
      value: part,
      isToday: false,
      order: 100 + index,
      isWeekday: false,
    }
  })

  if (mapped.every(item => item.isWeekday)) {
    mapped.sort((a, b) => a.order - b.order)
  }

  return mapped.map(({ key, label, value, isToday }) => ({
    key,
    label,
    value,
    isToday,
  }))
}

export function parseOpeningHoursRows(
  display?: string | null,
  weekly?: PlaceWeeklyOpeningHours | null,
  todayJsDay: number = new Date().getDay(),
): OpeningHourRow[] {
  if (weekly && Object.keys(weekly).length > 0) {
    return WEEKDAYS.map(entry => {
      const periods = weekly[entry.key]
      const value =
        periods && periods.length > 0
          ? periods.map(p => `${p.start} – ${p.end}`).join(', ')
          : periods
            ? 'Đóng cửa'
            : 'Chưa rõ'
      return {
        key: entry.key,
        label: entry.label,
        value,
        isToday: entry.jsDay === todayJsDay,
      }
    })
  }

  const raw = display?.trim()
  if (!raw) return []

  const jsonRows = parseJsonDisplay(raw, todayJsDay)
  if (jsonRows) return jsonRows

  const parts = raw
    .split(/[;\n|]+/)
    .map(part => part.trim())
    .filter(Boolean)

  return parseDelimitedParts(parts, todayJsDay)
}

export function summarizeOpeningHours(
  display?: string | null,
  weekly?: PlaceWeeklyOpeningHours | null,
  todayJsDay: number = new Date().getDay(),
): string | null {
  const rows = parseOpeningHoursRows(display, weekly, todayJsDay)
  if (!rows.length) return null

  const normalizedValues = new Set(rows.map(row => row.value.trim().toLowerCase()))
  if (normalizedValues.size === 1) {
    return rows[0]!.value
  }

  const todayRow = rows.find(row => row.isToday)
  if (todayRow) {
    return `Hôm nay: ${todayRow.value}`
  }

  return rows[0]!.value
}
