import type { Hotel } from '@/types/domain'

// Fallback illustrative photos served by Unsplash when a hotel has no uploaded image yet.
const hotelPhotos = [
  'photo-1566073771259-6a8506099945',
  'photo-1571896349842-33c89424de2d',
  'photo-1564501049412-61c2a3083791',
  'photo-1542314831-068cd1dbfeeb',
  'photo-1540518614846-7d63ca4727',
  'photo-1520250497591-112f2f40a3f4',
  'photo-1568084680786-a84f91d1153c',
  'photo-1582719508461-905c673771fd',
] as const

const hotelPhotoById: Record<string, string> = {
  '7c7710ca-c1ef-46de-86fa-06a094ec592f': hotelPhotos[0],
  '1a86b3b1-2c44-459b-9927-51506bfa528e': hotelPhotos[1],
  '2083c18b-c937-4874-8d8e-58efd59526e4': hotelPhotos[2],
  '5f335362-443e-49d5-bc0a-d0761b5fec09': hotelPhotos[3],
  '8f68f396-e5ac-4c76-a642-03cd5c205079': hotelPhotos[4],
  '9d3c308b-2055-447f-83b9-bb0587457495': hotelPhotos[5],
  'a642b565-c86b-459f-9b61-43e855224332': hotelPhotos[6],
  'e22c16d3-54d3-4da9-a791-0ac344140b78': hotelPhotos[7],
  '71000000-0000-4000-8000-000000000001': hotelPhotos[0],
  '71000000-0000-4000-8000-000000000002': hotelPhotos[3],
  '71000000-0000-4000-8000-000000000003': hotelPhotos[2],
  '71000000-0000-4000-8000-000000000004': hotelPhotos[5],
}

function buildUnsplashImageUrl(photoId: string, width: number) {
  return `https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=${width}&q=80`
}

export function seededHotelPhoto(hotel: Hotel, width = 1400) {
  const photo = hotelPhotoById[hotel.id]
  return photo ? buildUnsplashImageUrl(photo, width) : undefined
}
