import { describe, expect, it } from 'vitest'
import { formatRatingScore, ratingLabel } from './rating-display'

describe('rating-display', () => {
  it('maps scores to concise Vietnamese labels', () => {
    expect(ratingLabel(4.8)).toBe('Xuất sắc')
    expect(ratingLabel(4.2)).toBe('Rất tốt')
    expect(ratingLabel(3.6)).toBe('Tốt')
    expect(ratingLabel(3.0)).toBe('Khá')
    expect(ratingLabel(2.4)).toBe('Trung bình')
  })

  it('formats numeric scores to one decimal place', () => {
    expect(formatRatingScore(4)).toBe('4.0')
    expect(formatRatingScore(4.75)).toBe('4.8')
  })
})
