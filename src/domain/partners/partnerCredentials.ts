const SECRET_FIELDS = ['access_key', 'secret_key', 'api_key'] as const;
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSecretField(key: string): boolean {
  return (SECRET_FIELDS as readonly string[]).includes(key);
}

/**
 * Risposta pubblica e cache del browser.
 * Toglie ogni oggetto `credentials` e ogni campo segreto, non solo due nomi dentro `credentials`.
 * Non modifica l'input.
 */
export function redactPartnerSecrets(value: unknown): unknown {
  return walkPublic(value);
}

function assignPlain(record: Record<string, unknown>, key: string, value: unknown): void {
  if (RESERVED_KEYS.has(key)) return;
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function walkPublic(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => walkPublic(item));
  if (!isRecord(value)) return value;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'credentials' || isSecretField(key) || RESERVED_KEYS.has(key)) continue;
    assignPlain(next, key, walkPublic(child));
  }
  return next;
}

/**
 * Risposta amministrativa verso il browser.
 * Lascia i campi pubblici dentro `credentials`, come associate_tag e marketplace.
 * Non invia access_key, secret_key o api_key.
 */
export function redactPartnerSecretsForAdmin(value: unknown): unknown {
  return walkAdmin(value);
}

function walkAdmin(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => walkAdmin(item));
  if (!isRecord(value)) return value;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (isSecretField(key) || RESERVED_KEYS.has(key)) continue;
    if (key === 'credentials' && isRecord(child)) {
      const credentials: Record<string, unknown> = {};
      for (const [field, fieldValue] of Object.entries(child)) {
        if (isSecretField(field) || RESERVED_KEYS.has(field)) continue;
        assignPlain(credentials, field, walkAdmin(fieldValue));
      }
      assignPlain(next, key, credentials);
      continue;
    }
    assignPlain(next, key, walkAdmin(child));
  }
  return next;
}

function copyStored(value: unknown): unknown {
  return structuredClone(value);
}

function omitted(record: Record<string, unknown>, key: string): boolean {
  return !Object.hasOwn(record, key) || record[key] === undefined || record[key] === null;
}

/**
 * Conserva i segreti già salvati quando il campo arriva vuoto, assente o null.
 * Se il pannello non invia `api` o `credentials`, resta la copia del server.
 * Un valore segreto non vuoto sostituisce quello salvato. Il resto segue il valore in arrivo.
 */
function stableId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

export function mergePartnerSecrets(incoming: unknown, stored: unknown): unknown {
  if (Array.isArray(incoming)) {
    const storedRows = Array.isArray(stored) ? stored : [];
    return incoming.map((item) => {
      if (!isRecord(item)) return copyStored(item);
      const itemId = stableId(item.id);
      const match =
        itemId === null
          ? undefined
          : storedRows.find((row) => isRecord(row) && stableId(row.id) === itemId);
      return mergePartnerSecrets(item, match);
    });
  }
  if (!isRecord(incoming)) return copyStored(incoming);
  const storedRecord = isRecord(stored) ? stored : {};
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(incoming)) {
    if (RESERVED_KEYS.has(key)) continue;
    if (key === 'credentials') {
      assignPlain(next, key, mergeCredentials(child, storedRecord.credentials));
      continue;
    }
    assignPlain(next, key, mergePartnerSecrets(child, storedRecord[key]));
  }
  if (omitted(incoming, 'api') && storedRecord.api !== undefined) {
    next.api = copyStored(storedRecord.api);
  }
  if (omitted(incoming, 'credentials') && storedRecord.credentials !== undefined) {
    next.credentials = copyStored(storedRecord.credentials);
  }
  return next;
}

function mergeCredentials(incoming: unknown, stored: unknown): Record<string, unknown> {
  if (!isRecord(incoming)) {
    return isRecord(stored) ? (copyStored(stored) as Record<string, unknown>) : {};
  }
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(incoming)) {
    if (RESERVED_KEYS.has(key)) continue;
    assignPlain(next, key, copyStored(value));
  }
  const previous = isRecord(stored) ? stored : {};
  for (const field of SECRET_FIELDS) {
    const incomingSecret = next[field];
    const storedSecret = previous[field];
    const incomingUsable = typeof incomingSecret === 'string' && incomingSecret.trim() !== '';
    const storedUsable = typeof storedSecret === 'string' && storedSecret !== '';
    if (incomingUsable) continue;
    if (storedUsable) {
      next[field] = storedSecret;
      continue;
    }
    if (Object.hasOwn(next, field)) delete next[field];
  }
  return next;
}
