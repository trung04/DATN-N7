const images = {
  coast: '/images/da-nang-coast.jpg',
  highlands: '/images/da-lat-pines.jpg',
  oldTown: '/images/hoi-an-lanterns.jpg',
  heritage: '/images/hue-citadel.jpg',
  food: '/images/vietnamese-food.jpg',
} as const

export function travelImage(city: string, kind: 'destination' | 'hotel' | 'restaurant' = 'destination') {
  if (kind === 'restaurant') return images.food
  if (city === 'Đà Lạt') return images.highlands
  if (city === 'Hội An' || city === 'Quảng Nam') return images.oldTown
  if (city === 'Huế') return images.heritage
  if (city === 'Đà Nẵng') return images.coast
  return undefined
}

export const heroImage = images.coast
