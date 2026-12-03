export type DeleteTarget = { kind: 'stop' | 'activity'; id: string; stopId?: string }

export function formatTime24h(value: string) {
  return value.slice(11, 16) || '00:00'
}

export function formatShortDate(isoDate: string) {
  const [y, m, d] = isoDate.split('-')
  if (!y || !m || !d) return isoDate
  return `${d}/${m}/${y.slice(-2)}`
}
