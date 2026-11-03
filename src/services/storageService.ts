// Memoria volatile di fallback (RAM)
const memoryStore: Record<string, string> = {};
const sessionMemoryStore: Record<string, string> = {};

// Durata della cache in millisecondi (12 ore)
const CACHE_TTL = 12 * 60 * 60 * 1000;

export const DB_KEYS = {
  MANIFEST: 'touring_data_manifest',
  CITIES: 'touring_data_cities',
  SPONSORS: 'touring_data_sponsors',
  SHOPS: 'touring_data_shops',
  PHOTOS: 'touring_data_photos',
  TICKER: 'touring_data_ticker',
  DISMISSED_ALERTS: 'touring_data_dismissed_alerts', // Questa chiave non scade
  AI_PROMPTS: 'touring_data_ai_prompts',
};

interface CacheItem<T> {
  data: T;
  timestamp: number;
}

// --- LOCAL STORAGE HELPERS (Persistent) ---

export const getStorageItem = <T>(key: string, defaultValue: T): T => {
  const parseAndValidate = (itemStr: string | null): T => {
    if (!itemStr) return defaultValue;

    try {
      const item: CacheItem<T> | T = JSON.parse(itemStr);

      // Retrocompatibilità: se non è un oggetto con `data` e `timestamp` o è una chiave da ignorare,
      // lo gestiamo in modo diverso.
      if (
        typeof item !== 'object' ||
        item === null ||
        !('timestamp' in item) ||
        !('data' in item)
      ) {
        if (key === DB_KEYS.DISMISSED_ALERTS) {
          return item as T; // Restituisci il dato vecchio, non scade
        }
        // Invalida la vecchia struttura della cache eliminandola
        removeStorageItem(key);
        return defaultValue;
      }

      // La chiave `DISMISSED_ALERTS` non deve scadere
      if (key === DB_KEYS.DISMISSED_ALERTS) {
        return item.data;
      }

      if (typeof item.timestamp !== 'number' || !Number.isFinite(item.timestamp)) {
        removeStorageItem(key);
        return defaultValue;
      }

      const now = Date.now();
      if (now - item.timestamp > CACHE_TTL) {
        // Cache scaduta
        removeStorageItem(key);
        return defaultValue;
      }

      return item.data;
    } catch {
      // Errore di parsing, il dato non è JSON valido, trattalo come scaduto
      removeStorageItem(key);
      return defaultValue;
    }
  };

  // 1. Prova RAM (Priorità)
  if (Object.hasOwn(memoryStore, key)) {
    return parseAndValidate(memoryStore[key]);
  }

  // 2. Prova Local Storage Reale
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const itemStr = window.localStorage.getItem(key);
      return parseAndValidate(itemStr);
    }
  } catch {
    // Accesso negato, fallback alla memoria volatile
  }

  return defaultValue;
};

export const setStorageItem = <T>(key: string, value: T): boolean => {
  // La chiave `DISMISSED_ALERTS` viene salvata senza TTL
  const itemToStore: T | CacheItem<T> =
    key === DB_KEYS.DISMISSED_ALERTS
      ? value
      : {
          data: value,
          timestamp: Date.now(),
        };

  const stringValue = JSON.stringify(itemToStore);

  memoryStore[key] = stringValue; // Scrivi sempre in RAM per coerenza

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, stringValue);
      return true;
    }
  } catch {
    return false;
  }
  return true;
};

/** `true` solo se la rimozione è confermata. Un errore del browser non viene assorbito. */
export const removeStorageItem = (key: string): boolean => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    return false;
  }
  delete memoryStore[key];
  return true;
};

// --- SESSION STORAGE HELPERS (Tab Session) ---

export const getSessionItem = (key: string): string | null => {
  if (Object.hasOwn(sessionMemoryStore, key)) {
    return sessionMemoryStore[key];
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(key);
    }
  } catch {
    // Accesso negato: resta il valore assente
  }
  return null;
};

export const setSessionItem = (key: string, value: string): void => {
  sessionMemoryStore[key] = value;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // Accesso negato: resta la copia in memoria di sessione
  }
};

export const removeSessionItem = (key: string): boolean => {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    return false;
  }
  delete sessionMemoryStore[key];
  return true;
};

export const clearStorage = (key?: string): boolean => {
  if (key) return removeStorageItem(key);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.clear();
    }
  } catch {
    return false;
  }
  for (const storageKey of Object.keys(memoryStore)) delete memoryStore[storageKey];
  return true;
};
