export class PlaceDistanceResponse {
  placeId: string;
  straightLineKm: number;
  routeDistanceKm: number | null;
  travelMinutes: number | null;
  profile: 'driving' | 'walking' | 'cycling';
  source: 'mapbox_directions' | 'haversine';
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  } | null;
}
