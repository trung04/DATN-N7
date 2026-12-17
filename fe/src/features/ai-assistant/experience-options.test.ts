import { describe, expect, it } from 'vitest'
import { experienceOptions } from './experience-options'

describe('Experience priorities by city', () => {
  it('keeps all ten experiences available for every city', () => {
    const all = experienceOptions()
    expect(all).toHaveLength(10)
    for (const city of ['Đà Nẵng', 'Hội An', 'Huế', '']) {
      expect(new Set(experienceOptions(city))).toEqual(new Set(all))
    }
  })
  it('deprioritizes crafts in Da Nang and entertainment in Hue without removing them', () => {
    expect(experienceOptions('Đà Nẵng').at(-1)).toBe('Làng nghề, thủ công')
    expect(experienceOptions('Huế').at(-1)).toBe('Vui chơi, giải trí')
    expect(experienceOptions('Hội An')).toEqual(experienceOptions())
  })
  it('recognizes unaccented city names', () => {
    expect(experienceOptions('Da Nang')).toEqual(experienceOptions('Đà Nẵng'))
    expect(experienceOptions('Hue')).toEqual(experienceOptions('Huế'))
  })
})
