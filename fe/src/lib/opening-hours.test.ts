import { describe, expect, it } from 'vitest'
import { parseOpeningHoursRows, summarizeOpeningHours } from './opening-hours'

describe('opening-hours parser', () => {
  it('parses Vietnamese JSON object strings in Mon-Sun order and marks today', () => {
    const raw = JSON.stringify({
      'thứ năm': 'Mở cửa cả ngày',
      'thứ sáu': 'Mở cửa cả ngày',
      'thứ bảy': '06:00 – 22:00',
      'chủ nhật': '06:00 – 22:00',
      'thứ hai': '07:00 – 21:00',
      'thứ ba': '07:00 – 21:00',
      'thứ tư': '07:00 – 21:00',
    })

    // Tuesday = jsDay 2
    const rows = parseOpeningHoursRows(raw, null, 2)
    expect(rows.map(r => r.label)).toEqual([
      'Thứ 2',
      'Thứ 3',
      'Thứ 4',
      'Thứ 5',
      'Thứ 6',
      'Thứ 7',
      'Chủ nhật',
    ])
    expect(rows.find(r => r.isToday)?.label).toBe('Thứ 3')
    expect(summarizeOpeningHours(raw, null, 2)).toBe('Hôm nay: 07:00 – 21:00')
  })

  it('collapses uniform 7-day JSON hours into a clean single-line summary', () => {
    const raw = JSON.stringify({
      'thứ năm': 'Mở cửa cả ngày',
      'thứ sáu': 'Mở cửa cả ngày',
      'thứ bảy': 'Mở cửa cả ngày',
      'chủ nhật': 'Mở cửa cả ngày',
      'thứ hai': 'Mở cửa cả ngày',
      'thứ ba': 'Mở cửa cả ngày',
      'thứ tư': 'Mở cửa cả ngày',
    })

    expect(summarizeOpeningHours(raw, null, 1)).toBe('Mở cửa cả ngày')
  })

  it('prefers structured weekly data over raw display text', () => {
    const rows = parseOpeningHoursRows(
      '{"thứ hai": "ignored"}',
      {
        monday: [{ start: '08:00', end: '17:00' }],
        sunday: [],
      },
      1,
    )
    expect(rows).toHaveLength(7)
    expect(rows[0]).toMatchObject({ label: 'Thứ 2', value: '08:00 – 17:00', isToday: true })
    expect(rows[6]).toMatchObject({ label: 'Chủ nhật', value: 'Đóng cửa', isToday: false })
  })

  it('handles simple plain text and delimited lines', () => {
    expect(parseOpeningHoursRows('08:00 - 22:00', null, 1)).toEqual([
      { key: 'row-0', label: 'Hằng ngày', value: '08:00 - 22:00', isToday: false },
    ])
    expect(summarizeOpeningHours('08:00 - 22:00', null, 1)).toBe('08:00 - 22:00')
    expect(parseOpeningHoursRows('Thứ 2: 08:00 - 17:00; Thứ 3: 09:00 - 18:00', null, 1)).toEqual([
      { key: 'monday', label: 'Thứ 2', value: '08:00 - 17:00', isToday: true },
      { key: 'tuesday', label: 'Thứ 3', value: '09:00 - 18:00', isToday: false },
    ])
  })
})
