import type {
  AffiliateLinks,
  ContactInfo,
  LinkMetadata,
  OpeningHours,
  PoiCategory,
  PoiSubCategory,
  Review,
} from '../shared';
import type { Json } from '../supabase';

export type {
  AffiliateLinks,
  ContactInfo,
  LinkMetadata,
  OpeningHours,
  PoiCategory,
  PoiSubCategory,
  Review,
};

import type {
  AiReliability,
  CITY_BADGE_VALUES,
  CITY_STATUS_VALUES,
  ImageLicense,
  PatronEditorialStatusCanonical,
  PersonStatusDb,
  POI_STATUS_VALUES,
  TourismInterest,
} from '../../constants/governance';
import type { PlanType, SponsorTier } from '../../constants/planTypes';
import type { MediaAsset, MediaStatus } from './Media';

// --- IDENTITY TYPES ---
export interface CityIdentity {
  id: string;
  slug: string;
  name: string;
}

// --- GEOGRAPHICAL TYPES ---

export interface PointOfInterest {
  id: string;
  name: string;
  /** Assente o stringa vuota = nessuna descrizione (es. draft AI non ancora arricchito). */
  description: string;
  fullDescription?: string;
  /** Assente o stringa vuota = nessuna immagine propria (es. RelatedPlace → itinerario). */
  imageUrl?: string;
  image_status?: MediaStatus;
  imageAsset?: MediaAsset;

  // Copyright Metadata
  imageCredit?: string;
  imageLicense?: ImageLicense;

  gallery?: MediaAsset[];
  category: PoiCategory;
  subCategory?: PoiSubCategory;
  /** Assente = nessun rating community noto (non usare 0 come placeholder). */
  rating?: number;
  /** Assente = nessun conteggio voti community noto. */
  votes?: number;
  /** Assente = posizione non nota (non usare `{ lat: 0, lng: 0 }` come placeholder). */
  coords?: { lat: number; lng: number };
  priceLevel?: 1 | 2 | 3 | 4;
  tips?: string;
  address?: string;
  visitDuration?: string;
  suggestedBy?: string;
  openingHours?: OpeningHours | null;
  /**
   * JSON letto da `pois.opening_hours`. Resta distinto da `openingHours`:
   * il salvataggio admin lo reinvia solo se l'utente non modifica gli orari.
   */
  openingHoursSourceLoaded?: boolean;
  openingHoursSource?: Json | null;
  /** Testo letto da `pois.sub_category`, anche fuori da `PoiSubCategory`. */
  subCategorySourceLoaded?: boolean;
  subCategorySource?: string | null;
  /**
   * Istruzione di scrittura admin. Assente nei salvataggi AI e staging:
   * in quel caso `poiWrite` continua a usare `subCategory`.
   */
  adminSubCategoryWrite?:
    | { mode: 'preserve'; value: string | null }
    | { mode: 'replace'; value: string | null };
  /** Se presente, `poiWrite` scrive questo JSON e non serializza `openingHours`. */
  adminOpeningHoursWrite?: { mode: 'preserve'; value: Json | null };
  reviews?: Review[] | null;
  tags?: string[];

  // Advanced Taxonomy Fields
  isSponsored?: boolean;
  /** FASE 1: Wikimedia in cascata D-22 solo se true (default OFF in DB). */
  wikimediaPublicEnabled?: boolean;
  tier?: SponsorTier;
  planType?: PlanType;
  showcaseExpiry?: string;
  dateAdded?: string;

  // METADATA TRACKING
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;

  // VALIDATION METADATA
  lastVerified?: string;

  listExpiry?: string;
  specialtyProduct?: string;

  // Status Visibilità
  status?: (typeof POI_STATUS_VALUES)[number];

  // AI Self-Assessment (UPDATED WITH + VARIANTS)
  aiReliability?: AiReliability;

  // Livello Interesse Turistico
  tourismInterest?: TourismInterest;

  // Monetization & Affiliate
  affiliate?: AffiliateLinks | null;

  // Metadata per la gestione AI dei link
  linkMetadata?: Record<string, LinkMetadata> | null;

  // Context
  cityId?: string;

  // Business Linking
  vatNumber?: string;

  // Geo-Spatial
  distance?: number;

  // --- DIARY 2.0 RESOURCES ---
  resourceType?: 'guide' | 'operator' | 'service';
  contactInfo?: ContactInfo | null;
}

export type BadgeType = (typeof CITY_BADGE_VALUES)[number];

export interface CitySummary {
  id: string;
  slug: string;
  name: string;
  continent: string;
  nation: string;
  region_id?: string;
  adminRegion: string;
  tourist_zone_id?: string;
  zone: string;
  description: string;
  imageUrl: string;
  image_status?: MediaStatus;
  imageAsset?: MediaAsset;
  imageCredit?: string;
  imageLicense?: ImageLicense;

  heroImage?: string;
  hero_status?: MediaStatus;
  heroAsset?: MediaAsset;
  /** FASE 1: gate pubblico Wikimedia Hero (colonna cities.wikimedia_hero_public_enabled). */
  wikimediaHeroPublicEnabled?: boolean;

  rating: number;
  visitors: number;
  isFeatured: boolean;
  specialBadge?: BadgeType;
  homeOrder?: number;
  coords: { lat: number; lng: number };
  status: (typeof CITY_STATUS_VALUES)[number];
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string;
  tags?: string[];
  cityTypes?: string[];
  classificationExplainability?: Record<string, number>;
  hasGeneratedContent?: boolean;

  // SEO Slugs (Geografici)
  continent_slug?: string;
  nation_slug?: string;
  region_slug?: string;
  zone_slug?: string;
}

export interface PatronDetails {
  name: string;
  date: string;
  history: string;
  imageUrl: string;
  image_status: MediaStatus;
  imageAsset: MediaAsset;
}

export interface FamousPersonCategoryRef {
  specificId: string;
  specificSlug: string;
  specificLabel: string;
  masterId: string;
  masterSlug: string;
  masterLabel: string;
  specificOrderIndex: number;
  masterOrderIndex: number;
  isActive: boolean;
}

export interface FamousPerson {
  id: string;
  cityId: string;
  name: string;
  bio: string;
  imageUrl?: string | null;
  image_status?: MediaStatus;
  imageAsset?: MediaAsset;
  fullBio?: string;
  quote?: string;
  lifespanDisplay?: string;
  birthYear?: number | null;
  birthDate?: string | null;
  isLiving?: boolean;
  deathYear?: number | null;
  deathDate?: string | null;
  categories?: FamousPersonCategoryRef[];
  famousWorks?: string[];
  awards?: string[];
  privateLife?: string;
  collaborations?: string[];
  careerStats?: { label: string; value: string }[];
  relatedPlaces?: {
    id: string;
    name: string;
    address: string;
    coords: { lat: number; lng: number };
    notes?: string;
    visitDuration?: string;
    priceLevel?: 1 | 2 | 3 | 4;
  }[];
  status?: PersonStatusDb;
  orderIndex?: number;
}

export interface CityEvent {
  id: string;
  name: string;
  date: string;
  category: string;
  description: string;
  location: string;
  coords: { lat: number; lng: number };
  imageUrl?: string;
  image_status?: MediaStatus;
  imageAsset?: MediaAsset;
  cityId?: string;
  cityName?: string;
  cityBadge?: string;
  /** Payload evento esteso (AI/Global Events); tipizzato largo per non forzare writer fuori C3. */
  metadata?: Record<string, unknown>;
  orderIndex?: number;
}

export const CITY_SERVICE_TYPE_VALUES = [
  'airport',
  'train',
  'bus',
  'taxi',
  'maritime',
  'emergency',
  'pharmacy',
  'other',
  'transport',
  'info',
  'hospital',
  'police',
  'fire',
  'atm',
  'post',
  'luggage',
  'water',
  'consulate',
] as const;

export type CityServiceType = (typeof CITY_SERVICE_TYPE_VALUES)[number];

export interface CityService {
  id: string;
  type: CityServiceType;
  name: string;
  contact: string;
  category?: string;
  description?: string;
  url?: string;
  address?: string;
  orderIndex?: number;
}

export interface CityGuide {
  id: string;
  name: string;
  slug?: string;
  isOfficial: boolean;
  languages: string[];
  specialties: string[];
  phone?: string;
  email?: string;
  website?: string;
  imageUrl?: string;
  rating?: number;
  reviews?: Review[];
  isSponsored?: boolean;
  orderIndex?: number;
}

export interface CityTourOperator {
  id: string;
  name: string;
  slug?: string;
  description?: string;
  imageUrl?: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: string;
  coords?: { lat: number; lng: number };
  rating?: number;
  reviews?: Review[];
  destinations?: string[];
  servicesOffered?: string[];
  openingHours?: OpeningHours | null;
  licenseNumber?: string;
  ownerId?: string;
  isSponsored?: boolean;
}

export interface CityDetails extends CitySummary {
  details: {
    subtitle: string;
    heroImage: string;
    hero_status?: MediaStatus;
    heroAsset?: MediaAsset;
    historySnippet: string;
    historyFull: string;
    historySections?: unknown[];
    historyGallery?: MediaAsset[];

    officialWebsite?: string;

    patron: string;
    /** D72 — colonna cities.patron_editorial_status (canonical UI values). */
    patronEditorialStatus?: PatronEditorialStatusCanonical | null;
    patronDetails?: PatronDetails;

    ratings: {
      cultura: number;
      monumenti: number;
      musei_arte: number;
      tradizione: number;
      architettura: number;
      natura: number;
      mare_spiagge: number;
      paesaggi: number;
      clima: number;
      sostenibilita: number;
      gusto: number;
      cucina: number;
      vita_notturna: number;
      caffe_bar: number;
      mercati: number;
      viaggiatore: number;
      mobilita: number;
      accoglienza: number;
      costo: number;
      sicurezza: number;
    };

    famousPeople: FamousPerson[];

    allPois: PointOfInterest[];

    // Filtered lists (derived usually)
    topAttractions: PointOfInterest[];
    foodSpots: PointOfInterest[];
    hotels: PointOfInterest[];
    newDiscoveries: PointOfInterest[];
    leisureSpots: PointOfInterest[];

    gallery: MediaAsset[];

    services: CityService[];
    events: CityEvent[];
    guides: CityGuide[];
    tourOperators?: CityTourOperator[];

    seasonalVisitors?: { spring: number; summer: number; autumn: number; winter: number };
    generationLogs?: string[];

    idealFor?: string[];
  };

  /**
   * Marca una città costruita in memoria da `buildVirtualCity` (Around Me / fusione
   * "Tutto Incluso"). Non esiste su DB: identifica il dominio "Virtual City",
   * concetto distinto dal semplice preload.
   */
  isVirtual?: boolean;

  /**
   * Modalità di costruzione della città virtuale.
   * Presente solo su oggetti prodotti da `buildVirtualCity`.
   */
  virtualMode?: 'around_me' | 'merge';

  /**
   * Città aggregate nel raggio (nav Around Me). Solo id+name — non CitySummary completo.
   */
  aggregatedCities?: ReadonlyArray<{ id: string; name: string }>;

  /** Raggio km di Around Me. Presente solo sulla città virtuale around_me. */
  explorationRadiusKm?: number;
}
