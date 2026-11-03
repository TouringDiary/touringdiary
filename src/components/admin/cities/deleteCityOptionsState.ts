import type { CityDeleteOptions } from '../../../types/index';

/** true = conserva. Allineato a `delete_city_admin`: i default restano tutti true. */
export const DEFAULT_CITY_DELETE_OPTIONS: CityDeleteOptions = {
  keepCommunityPhotos: true,
  keepPatronPhotos: true,
  keepPeople: true,
  keepPOIs: true,
  keepShops: true,
  keepEvents: true,
  keepServices: true,
  keepGuides: true,
  keepOperators: true,
};

export const CITY_DELETE_CHOICES: {
  key: keyof CityDeleteOptions;
  title: string;
  detail: string;
}[] = [
  {
    key: 'keepCommunityPhotos',
    title: 'Foto Community',
    detail: 'Upload utenti e live snaps. Il patrono è una scelta a parte.',
  },
  {
    key: 'keepPatronPhotos',
    title: 'Foto del patrono',
    detail: 'Galleria e foto principale del santo patrono.',
  },
  {
    key: 'keepPeople',
    title: 'Personaggi famosi',
    detail: 'CONSERVA mantiene city_id, assignment e storico.',
  },
  { key: 'keepPOIs', title: 'Punti di interesse', detail: 'Monumenti e schede POI live.' },
  { key: 'keepShops', title: 'Negozi', detail: 'Botteghe collegate alla città.' },
  { key: 'keepEvents', title: 'Eventi', detail: 'Eventi della città.' },
  { key: 'keepServices', title: 'Servizi', detail: 'Servizi della città.' },
  { key: 'keepGuides', title: 'Guide turistiche', detail: 'Profili guida della città.' },
  { key: 'keepOperators', title: 'Tour operator', detail: 'Operatori della città.' },
];

/** ON scrive true, OFF scrive false. Non inverte il contratto. */
export function setCityDeleteKeep(
  options: CityDeleteOptions,
  key: keyof CityDeleteOptions,
  keep: boolean,
): CityDeleteOptions {
  return { ...options, [key]: keep };
}
