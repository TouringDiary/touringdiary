/** Chiavi storiche: non si rinominano e non si cancellano. */
export const HISTORICAL_KEYS = [
  'safe_art_cinematic_night',
  'safe_art_poi_vintage',
  'safe_art_technical_prompt',
  'safe_art_artistic',
  'safe_art_people_sketch',
  'safe_art_photo_real',
  'safe_art_city_real',
] as const;

export const SAFE_ART_STYLES = [
  { id: 'realistico', label: 'Realistico', dbKey: 'safe_art_photo_real' },
  { id: 'cinematografico', label: 'Cinematografico', dbKey: 'safe_art_cinematic_night' },
  { id: 'fumetto', label: 'Fumetto', dbKey: 'safe_art_people_sketch' },
  { id: 'paesaggistico', label: 'Paesaggistico', dbKey: 'safe_art_city_real' },
] as const;

export type SafeArtStyleId = (typeof SAFE_ART_STYLES)[number]['id'];

/** Null se la chiave storica non è uno dei quattro stili. */
export function styleIdForSafeArtKey(key: string): SafeArtStyleId | null {
  return SAFE_ART_STYLES.find((style) => style.dbKey === key)?.id ?? null;
}
