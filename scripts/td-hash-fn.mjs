/**
 * Confronta l'MD5 del corpo SQL estratto dalle migrazioni con gli hash remoti.
 * Esecuzione: node scripts/td-hash-fn.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const files = [
  'supabase/migrations/20261013180000_referral_program_nonexpiring_credits.sql',
  'supabase/migrations/20261013181000_reject_sponsor_request_status_changed_at.sql',
  'supabase/migrations/20261017120000_role_permissions_and_overrides.sql',
];

const names = [
  'redeem_referral_code',
  'referral_program_enabled',
  'referral_prize_amount',
  'platform_feature_flags_guard_referral_amounts',
  'profiles_guard_referred_by',
  'get_current_ai_quota',
  'consume_ai_credits',
  'reject_sponsor_request',
  'effective_permission',
  'caller_is_admin_all',
  'can_access_collaborative_diary',
  'itineraries_guard_privileged_columns',
  'copy_personal_diary_for_caller',
];

const remote = {
  redeem_referral_code: 'b076802ce5df001b8079a82040d87e80',
  referral_program_enabled: 'dbb21dc0317303efaf1caff8c272f132',
  referral_prize_amount: '00974a4c7c0e5079fbefbe7420f8fdda',
  platform_feature_flags_guard_referral_amounts: 'f1cc6327c784f1b148f7ab8c8cbed48e',
  profiles_guard_referred_by: '28b0a8f8d1c0ac56760ab6d073ce4b0d',
  get_current_ai_quota: '1ff070bc3cba395a7c6e393c0dcfa9a1',
  consume_ai_credits: '66f92041cf5fe37417df6f7b3d91ba7f',
  reject_sponsor_request: 'e3e36274d6c41df067170c119df952c5',
  effective_permission: '1eb5b1dc1b214a61e4a71ce301529441',
  caller_is_admin_all: '7493f28570ac77fed02d4571909c957b',
  can_access_collaborative_diary: '636b7972b8b8726188391268e64b7982',
  itineraries_guard_privileged_columns: 'f6330ddf3b6f2546ab0d25768fb444c9',
  copy_personal_diary_for_caller: 'd501afcf8610fc420338123e49006a9f',
};

const MD5_RE = /^[0-9a-f]{32}$/;
const CREATE_RE = /^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\b/i;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*/;

const md5 = (text) => crypto.createHash('md5').update(text, 'utf8').digest('hex');

const isIdentChar = (char) => /[A-Za-z0-9_]/.test(char);

const configurationErrors = () => {
  const errors = [];
  const seen = new Set();
  for (const name of names) {
    if (seen.has(name)) errors.push(`nome duplicato: ${name}`);
    seen.add(name);
    if (!Object.hasOwn(remote, name)) errors.push(`hash remoto mancante: ${name}`);
  }
  for (const key of Object.keys(remote)) {
    if (!seen.has(key)) errors.push(`chiave remota inattesa: ${key}`);
    else if (!MD5_RE.test(remote[key])) errors.push(`hash remoto non MD5: ${key}`);
  }
  return errors;
};

const skipWhitespaceAndComments = (sql, index) => {
  let cursor = index;
  while (cursor < sql.length) {
    const char = sql[cursor];
    const next = sql[cursor + 1];
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r' || char === '\f') {
      cursor += 1;
      continue;
    }
    if (char === '-' && next === '-') {
      cursor += 2;
      while (cursor < sql.length && sql[cursor] !== '\n') cursor += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      cursor += 2;
      const close = sql.indexOf('*/', cursor);
      if (close < 0) return -1;
      cursor = close + 2;
      continue;
    }
    break;
  }
  return cursor;
};

const skipSingleQuoted = (sql, index) => {
  let cursor = index + 1;
  while (cursor < sql.length) {
    if (sql[cursor] === "'" && sql[cursor + 1] === "'") {
      cursor += 2;
      continue;
    }
    if (sql[cursor] === "'") return cursor + 1;
    cursor += 1;
  }
  return -1;
};

const skipDoubleQuoted = (sql, index) => {
  let cursor = index + 1;
  while (cursor < sql.length) {
    if (sql[cursor] === '"' && sql[cursor + 1] === '"') {
      cursor += 2;
      continue;
    }
    if (sql[cursor] === '"') return cursor + 1;
    cursor += 1;
  }
  return -1;
};

const readDollarTag = (sql, index) => {
  if (sql[index] !== '$') return null;
  if (sql[index + 1] === '$') return { tag: '$$', end: index + 2 };
  if (!/[A-Za-z_]/.test(sql[index + 1] ?? '')) return null;
  let cursor = index + 2;
  while (cursor < sql.length && isIdentChar(sql[cursor])) cursor += 1;
  if (sql[cursor] !== '$') return null;
  return { tag: sql.slice(index, cursor + 1), end: cursor + 1 };
};

const skipDollarQuoted = (sql, index) => {
  const opening = readDollarTag(sql, index);
  if (!opening) return null;
  const close = sql.indexOf(opening.tag, opening.end);
  if (close < 0) return -1;
  return close + opening.tag.length;
};

const readIdentifier = (sql, index) => {
  if (sql[index] === '"') {
    let cursor = index + 1;
    let value = '';
    while (cursor < sql.length) {
      if (sql[cursor] === '"' && sql[cursor + 1] === '"') {
        value += '"';
        cursor += 2;
        continue;
      }
      if (sql[cursor] === '"') return { name: value, end: cursor + 1 };
      value += sql[cursor];
      cursor += 1;
    }
    return null;
  }
  const match = IDENT_RE.exec(sql.slice(index));
  if (!match) return null;
  return { name: match[0].toLowerCase(), end: index + match[0].length };
};

const readFunctionName = (sql, index) => {
  const first = readIdentifier(sql, index);
  if (!first) return null;
  const afterFirst = skipWhitespaceAndComments(sql, first.end);
  if (afterFirst < 0) return null;
  if (sql[afterFirst] !== '.') return first;
  const afterDot = skipWhitespaceAndComments(sql, afterFirst + 1);
  if (afterDot < 0) return null;
  return readIdentifier(sql, afterDot);
};

const isWord = (sql, index, word) => {
  if (sql.slice(index, index + word.length).toLowerCase() !== word) return false;
  const previous = index > 0 ? sql[index - 1] : '';
  const next = sql[index + word.length] ?? '';
  return !isIdentChar(previous) && !isIdentChar(next);
};

const skipToken = (sql, index) => {
  const char = sql[index];
  const next = sql[index + 1];
  if ((char === 'E' || char === 'e') && next === "'") return skipSingleQuoted(sql, index + 1);
  if (char === "'") return skipSingleQuoted(sql, index);
  if (char === '"') return skipDoubleQuoted(sql, index);
  if (char === '-' && next === '-') return skipWhitespaceAndComments(sql, index);
  if (char === '/' && next === '*') return skipWhitespaceAndComments(sql, index);
  return skipDollarQuoted(sql, index);
};

const findBody = (sql, index) => {
  let cursor = index;
  let depth = 0;
  while (cursor < sql.length) {
    const skipped = skipWhitespaceAndComments(sql, cursor);
    if (skipped < 0) return { valid: false, reason: 'commento non chiuso', next: sql.length };
    cursor = skipped;
    if (cursor >= sql.length) break;

    const jumped = skipToken(sql, cursor);
    if (jumped === -1) {
      return { valid: false, reason: 'letterale non chiuso', next: sql.length };
    }
    if (jumped !== null && jumped !== cursor) {
      cursor = jumped;
      continue;
    }

    const char = sql[cursor];
    if (char === '(') {
      depth += 1;
      cursor += 1;
      continue;
    }
    if (char === ')') {
      depth = Math.max(0, depth - 1);
      cursor += 1;
      continue;
    }
    if (char === ';' && depth === 0) {
      return { valid: false, reason: 'delimitatore AS assente', next: cursor + 1 };
    }
    if (depth === 0 && isWord(sql, cursor, 'as')) {
      const afterAs = skipWhitespaceAndComments(sql, cursor + 2);
      if (afterAs < 0) return { valid: false, reason: 'commento non chiuso', next: sql.length };
      const opening = readDollarTag(sql, afterAs);
      if (opening) {
        const close = sql.indexOf(opening.tag, opening.end);
        if (close < 0) {
          return { valid: false, reason: 'delimitatore di chiusura assente', next: sql.length };
        }
        const body = sql.slice(opening.end, close);
        const afterClose = skipWhitespaceAndComments(sql, close + opening.tag.length);
        if (afterClose < 0) {
          return { valid: false, reason: 'commento non chiuso', next: sql.length, body };
        }
        if (sql[afterClose] !== ';') {
          return {
            valid: false,
            reason: 'terminazione assente',
            next: close + opening.tag.length,
            body,
          };
        }
        if (body.length === 0) {
          return { valid: false, reason: 'corpo vuoto', next: afterClose + 1, body };
        }
        return { valid: true, body, next: afterClose + 1 };
      }
    }
    cursor += 1;
  }
  return { valid: false, reason: 'delimitatore AS assente', next: sql.length };
};

const parseFunction = (sql, index) => {
  const header = CREATE_RE.exec(sql.slice(index));
  if (!header) return null;
  const afterHeader = skipWhitespaceAndComments(sql, index + header[0].length);
  if (afterHeader < 0) {
    return { name: null, valid: false, reason: 'commento non chiuso', next: sql.length };
  }
  const functionName = readFunctionName(sql, afterHeader);
  if (!functionName) {
    return {
      name: null,
      valid: false,
      reason: 'nome non leggibile',
      next: index + header[0].length,
    };
  }
  const body = findBody(sql, functionName.end);
  return { name: functionName.name, ...body };
};

const collectDefinitions = (sql, file, wanted) => {
  const found = new Map();
  let cursor = 0;
  while (cursor < sql.length) {
    const skipped = skipWhitespaceAndComments(sql, cursor);
    if (skipped < 0) break;
    cursor = skipped;
    if (cursor >= sql.length) break;

    const jumped = skipToken(sql, cursor);
    if (jumped === -1) break;
    if (jumped !== null && jumped !== cursor) {
      cursor = jumped;
      continue;
    }

    if (CREATE_RE.test(sql.slice(cursor))) {
      const parsed = parseFunction(sql, cursor);
      if (!parsed) {
        cursor += 1;
        continue;
      }
      if (parsed.name && wanted.has(parsed.name)) {
        found.set(parsed.name, {
          file,
          valid: parsed.valid,
          reason: parsed.reason ?? '',
          body: parsed.body,
        });
      }
      cursor = parsed.next > cursor ? parsed.next : cursor + 1;
      continue;
    }
    cursor += 1;
  }
  return found;
};

const loadMigrations = () => {
  const missing = [];
  const loaded = [];
  for (const file of files) {
    try {
      loaded.push({ file, sql: fs.readFileSync(file, 'utf8') });
    } catch {
      missing.push(file);
    }
  }
  return { missing, loaded };
};

const printFunction = (name, definition) => {
  console.log(name);
  if (!definition) {
    console.log('file: -');
    console.log('local: -');
    console.log(`remote: ${remote[name]}`);
    console.log('esito: LOCAL_MISSING');
    console.log('bodyLength: -');
    console.log('');
    return 'LOCAL_MISSING';
  }
  console.log(`file: ${definition.file}`);
  console.log(`remote: ${remote[name]}`);
  if (!definition.valid || definition.body === undefined) {
    console.log('local: -');
    console.log(`esito: LOCAL_INVALID`);
    console.log(`motivo: ${definition.reason}`);
    console.log('bodyLength: -');
    console.log('');
    return 'LOCAL_INVALID';
  }
  const local = md5(definition.body);
  const outcome = local === remote[name] ? 'OK' : 'HASH_MISMATCH';
  console.log(`local: ${local}`);
  console.log(`esito: ${outcome}`);
  console.log(`bodyLength: ${definition.body.length}`);
  console.log('');
  return outcome;
};

const configErrors = configurationErrors();
const { missing, loaded } = loadMigrations();
for (const file of missing) configErrors.push(`migrazione assente: ${file}`);

if (configErrors.length > 0) {
  console.log('errori di configurazione:');
  for (const error of configErrors) console.log(`- ${error}`);
  console.log('');
  console.log('funzioni verificate: 0');
  console.log('corrispondenze: 0');
  console.log('differenze: 0');
  console.log('funzioni mancanti: 0');
  console.log('definizioni non valide: 0');
  console.log(`errori di configurazione: ${configErrors.length}`);
  process.exitCode = 1;
} else {
  const wanted = new Set(names);
  const selected = new Map();
  for (const migration of loaded) {
    const found = collectDefinitions(migration.sql, migration.file, wanted);
    for (const [name, definition] of found) selected.set(name, definition);
  }

  const counts = { OK: 0, HASH_MISMATCH: 0, LOCAL_MISSING: 0, LOCAL_INVALID: 0 };
  for (const name of names) {
    const outcome = printFunction(name, selected.get(name));
    counts[outcome] += 1;
  }
  console.log(`funzioni verificate: ${names.length}`);
  console.log(`corrispondenze: ${counts.OK}`);
  console.log(`differenze: ${counts.HASH_MISMATCH}`);
  console.log(`funzioni mancanti: ${counts.LOCAL_MISSING}`);
  console.log(`definizioni non valide: ${counts.LOCAL_INVALID}`);
  console.log('errori di configurazione: 0');
  if (counts.OK !== names.length) process.exitCode = 1;
}
