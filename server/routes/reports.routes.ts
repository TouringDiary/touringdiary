import { createHash } from 'node:crypto';
import { Router } from 'express';
import { isAuthServiceUnavailable } from '../auth/tdAdmin';
import { isSafeStoragePath } from '../http/storagePath';
import { supabaseAdmin } from '../supabaseAdmin';

const router = Router();
const EVIDENCE_BUCKET = 'report-evidence';
const ALLOWED_SOURCE_BUCKETS = ['public-media', 'community-photos'] as const;
const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024;
type ContentReportEvidenceRow = {
  id: string;
  reporter_user_id: string | null;
  report_kind: string;
  entity_type: string;
  entity_id: string;
  evidence_storage_path: string | null;
  evidence_content_hash: string | null;
  snapshot_storage_bucket: string | null;
  snapshot_storage_path: string | null;
  snapshot_image_url: string | null;
};

export function publicStorageObjectPath(
  url: string,
  bucket: string,
  expectedOrigin: string,
): string | null {
  let parsed: URL;
  let origin: URL;
  try {
    parsed = new URL(url);
    origin = new URL(expectedOrigin);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password || parsed.origin !== origin.origin) return null;
  const prefix = `/storage/v1/object/public/${bucket}/`;
  if (!parsed.pathname.startsWith(prefix)) return null;
  let path: string;
  try {
    path = decodeURIComponent(parsed.pathname.slice(prefix.length));
  } catch {
    return null;
  }
  return isSafeStoragePath(path) ? path : null;
}

function configuredOrigin(): string | null {
  const raw = process.env.VITE_SUPABASE_URL;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return new URL(raw.trim()).origin;
  } catch {
    return null;
  }
}

function parsePublicMediaPathFromUrl(url: string): string | null {
  const origin = configuredOrigin();
  if (!origin) return null;
  return publicStorageObjectPath(url, 'public-media', origin);
}

function parseCommunityPhotosPathFromUrl(url: string): string | null {
  const origin = configuredOrigin();
  if (!origin) return null;
  return publicStorageObjectPath(url, 'community-photos', origin);
}

function readReport(value: unknown): ContentReportEvidenceRow | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const row = Object.fromEntries(Object.entries(value));
  const id = row.id;
  const reporter = row.reporter_user_id;
  const kind = row.report_kind;
  const entityType = row.entity_type;
  const entityId = row.entity_id;
  if (typeof id !== 'string' || typeof kind !== 'string') return null;
  if (typeof entityType !== 'string' || typeof entityId !== 'string') return null;
  if (reporter !== null && typeof reporter !== 'string') return null;
  const storagePath = row.evidence_storage_path;
  const hash = row.evidence_content_hash;
  const bucket = row.snapshot_storage_bucket;
  const snapshotPath = row.snapshot_storage_path;
  const imageUrl = row.snapshot_image_url;
  if (storagePath !== null && typeof storagePath !== 'string') return null;
  if (hash !== null && typeof hash !== 'string') return null;
  if (bucket !== null && typeof bucket !== 'string') return null;
  if (snapshotPath !== null && typeof snapshotPath !== 'string') return null;
  if (imageUrl !== null && typeof imageUrl !== 'string') return null;
  return {
    id,
    reporter_user_id: typeof reporter === 'string' ? reporter : null,
    report_kind: kind,
    entity_type: entityType,
    entity_id: entityId,
    evidence_storage_path: typeof storagePath === 'string' ? storagePath : null,
    evidence_content_hash: typeof hash === 'string' ? hash : null,
    snapshot_storage_bucket: typeof bucket === 'string' ? bucket : null,
    snapshot_storage_path: typeof snapshotPath === 'string' ? snapshotPath : null,
    snapshot_image_url: typeof imageUrl === 'string' ? imageUrl : null,
  };
}

function resolveSnapshotSource(report: ContentReportEvidenceRow): {
  bucket: string;
  path: string;
} | null {
  const bucket = report.snapshot_storage_bucket?.trim();
  const storagePath = report.snapshot_storage_path?.trim();

  if (
    bucket &&
    storagePath &&
    (ALLOWED_SOURCE_BUCKETS as readonly string[]).includes(bucket) &&
    isSafeStoragePath(storagePath)
  ) {
    return { bucket, path: storagePath };
  }

  const imageUrl = report.snapshot_image_url?.trim();
  if (imageUrl) {
    const publicMediaPath = parsePublicMediaPathFromUrl(imageUrl);
    if (publicMediaPath) {
      return { bucket: 'public-media', path: publicMediaPath };
    }
    const communityPath = parseCommunityPhotosPathFromUrl(imageUrl);
    if (communityPath) {
      return { bucket: 'community-photos', path: communityPath };
    }
  }

  return null;
}

type AllowedImageFormat = 'jpeg' | 'png' | 'webp' | 'gif';

function detectImageFormat(buffer: Buffer): AllowedImageFormat | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'gif';
  }
  return null;
}

function contentTypeForFormat(format: AllowedImageFormat): string {
  switch (format) {
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
  }
}

function extensionForFormat(format: AllowedImageFormat): string {
  return format === 'jpeg' ? 'jpg' : format;
}

const EVIDENCE_EXTENSIONS = new Set<string>([
  extensionForFormat('jpeg'),
  extensionForFormat('png'),
  extensionForFormat('webp'),
  extensionForFormat('gif'),
]);

function isSafeSegment(value: string): boolean {
  return isSafeStoragePath(value) && !value.includes('/');
}

function isCanonicalEvidencePath(
  entityType: string,
  entityId: string,
  reportId: string,
  stored: string,
): boolean {
  const prefix = `${entityType}/${entityId}/${reportId}.`;
  if (!stored.startsWith(prefix)) return false;
  return EVIDENCE_EXTENSIONS.has(stored.slice(prefix.length));
}

async function cancelObjectRead(
  activeReader: ReadableStreamDefaultReader<Uint8Array> | null,
  body: ReadableStream<Uint8Array> | null,
): Promise<void> {
  try {
    if (activeReader) await activeReader.cancel();
    else await body?.cancel();
  } catch {
    // La cancellazione non deve sostituire l'esito già deciso.
  }
}

async function readBoundedObject(
  bucket: string,
  objectPath: string,
): Promise<{ bytes: Buffer; contentType: string } | 'too-large' | 'unavailable' | 'empty'> {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const allowedBuckets = new Set<string>([EVIDENCE_BUCKET, ...ALLOWED_SOURCE_BUCKETS]);
  if (!base || !key || !allowedBuckets.has(bucket) || !isSafeStoragePath(objectPath)) {
    return 'unavailable';
  }
  let origin: string;
  try {
    origin = new URL(base).origin;
  } catch {
    return 'unavailable';
  }
  const encoded = objectPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let response: globalThis.Response | null = null;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  try {
    response = await fetch(`${origin}/storage/v1/object/${bucket}/${encoded}`, {
      headers: { Authorization: `Bearer ${key}`, apikey: key },
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok || !response.body) {
      await cancelObjectRead(null, response.body);
      return 'unavailable';
    }
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_EVIDENCE_BYTES) {
      await cancelObjectRead(null, response.body);
      return 'too-large';
    }
    reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_EVIDENCE_BYTES) {
        await cancelObjectRead(reader, null);
        reader = null;
        return 'too-large';
      }
      chunks.push(value);
    }
    reader = null;
    if (total === 0) return 'empty';
    return {
      bytes: Buffer.concat(chunks),
      contentType: response.headers.get('content-type') ?? '',
    };
  } catch {
    await cancelObjectRead(reader, reader ? null : (response?.body ?? null));
    return 'unavailable';
  } finally {
    clearTimeout(timer);
  }
}

export function isStorageObjectAlreadyExistsError(error: {
  status?: number;
  statusCode?: string;
}): boolean {
  if (typeof error.status === 'number' && error.status !== 409) return false;
  return error.status === 409 || error.statusCode === '409';
}

router.post('/capture-evidence', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: 'Supabase Admin non configurato.' });
    }

    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: 'Autenticazione richiesta.' });
    }
    const token = authHeader.slice('Bearer '.length);
    let authResult: Awaited<ReturnType<typeof supabaseAdmin.auth.getUser>>;
    try {
      authResult = await supabaseAdmin.auth.getUser(token);
    } catch {
      return res
        .status(503)
        .json({ success: false, error: 'Autenticazione temporaneamente non disponibile.' });
    }
    const {
      data: { user },
      error: authError,
    } = authResult;
    if (authError && isAuthServiceUnavailable(authError)) {
      return res
        .status(503)
        .json({ success: false, error: 'Autenticazione temporaneamente non disponibile.' });
    }
    if (authError || !user) {
      return res.status(401).json({ success: false, error: 'Sessione non valida.' });
    }

    const body: unknown = req.body;
    const reportId =
      typeof body === 'object' && body !== null && !Array.isArray(body)
        ? Object.entries(body).find(([key]) => key === 'reportId')?.[1]
        : undefined;
    if (typeof reportId !== 'string' || !isSafeSegment(reportId)) {
      return res.status(400).json({ success: false, error: 'reportId obbligatorio.' });
    }

    const { data: report, error: reportError } = await supabaseAdmin
      .from('content_reports')
      .select(
        'id, reporter_user_id, report_kind, entity_type, entity_id, evidence_storage_path, evidence_content_hash, snapshot_storage_bucket, snapshot_storage_path, snapshot_image_url',
      )
      .eq('id', reportId)
      .maybeSingle();

    if (reportError) {
      console.error('[Reports] lettura segnalazione non riuscita');
      return res.status(500).json({ success: false, error: 'Lettura segnalazione non riuscita.' });
    }
    if (!report) {
      return res.status(404).json({ success: false, error: 'Segnalazione non trovata.' });
    }

    const typedReport = readReport(report);
    if (!typedReport) {
      return res.status(422).json({ success: false, error: 'Segnalazione non utilizzabile.' });
    }

    if (typedReport.reporter_user_id !== user.id) {
      return res.status(403).json({
        success: false,
        error: 'Non autorizzato a catturare evidenza per questa segnalazione.',
      });
    }

    if (typedReport.report_kind !== 'image_abuse') {
      return res.status(400).json({
        success: false,
        error: 'Evidenza fotografica applicabile solo a segnalazioni image_abuse.',
      });
    }

    if (typedReport.evidence_storage_path) {
      if (!isSafeStoragePath(typedReport.evidence_storage_path)) {
        return res.status(422).json({
          success: false,
          error: 'Percorso di evidenza non utilizzabile.',
        });
      }
      if (
        !isSafeSegment(typedReport.entity_type) ||
        !isSafeSegment(typedReport.entity_id) ||
        !isCanonicalEvidencePath(
          typedReport.entity_type,
          typedReport.entity_id,
          reportId,
          typedReport.evidence_storage_path,
        )
      ) {
        return res.status(409).json({
          success: false,
          error: 'Evidenza registrata ma non verificabile.',
        });
      }
      const storedHash = typedReport.evidence_content_hash?.toLowerCase() ?? '';
      const existingDownload = await readBoundedObject(
        EVIDENCE_BUCKET,
        typedReport.evidence_storage_path,
      );
      if (
        !/^[a-f0-9]{64}$/.test(storedHash) ||
        existingDownload === 'too-large' ||
        existingDownload === 'empty' ||
        existingDownload === 'unavailable'
      ) {
        return res.status(409).json({
          success: false,
          error: 'Evidenza registrata ma non verificabile.',
        });
      }
      const existingHash = createHash('sha256').update(existingDownload.bytes).digest('hex');
      if (existingHash !== storedHash) {
        return res.status(409).json({
          success: false,
          error: 'Evidenza già registrata con contenuto diverso — immutabile.',
        });
      }
      return res.json({
        success: true,
        data: { ok: true, report_id: reportId, idempotent: true },
      });
    }

    if (!isSafeSegment(typedReport.entity_type) || !isSafeSegment(typedReport.entity_id)) {
      return res.status(422).json({
        success: false,
        error: 'Identificativo della segnalazione non utilizzabile per il percorso di evidenza.',
      });
    }

    const source = resolveSnapshotSource(typedReport);
    if (!source) {
      return res.status(422).json({
        success: false,
        error:
          'Sorgente immagine non risolvibile in modo sicuro dallo snapshot della segnalazione.',
      });
    }

    const downloaded = await readBoundedObject(source.bucket, source.path);
    if (downloaded === 'too-large') {
      return res
        .status(413)
        .json({ success: false, error: 'Immagine troppo grande per evidenza.' });
    }
    if (downloaded === 'empty') {
      return res.status(422).json({ success: false, error: 'File immagine vuoto.' });
    }
    if (downloaded === 'unavailable') {
      return res.status(502).json({ success: false, error: 'Download immagine sorgente fallito.' });
    }

    const buffer = downloaded.bytes;

    const detectedFormat = detectImageFormat(buffer);
    if (!detectedFormat) {
      return res.status(422).json({
        success: false,
        error: 'I byte acquisiti non corrispondono a un formato immagine ammesso.',
      });
    }

    const contentType = contentTypeForFormat(detectedFormat);
    const metadataType = downloaded.contentType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (metadataType && metadataType !== contentType) {
      return res.status(422).json({ success: false, error: 'Contenuto non valido come immagine.' });
    }

    const hash = createHash('sha256').update(buffer).digest('hex');
    const evidencePath = `${typedReport.entity_type}/${typedReport.entity_id}/${reportId}.${extensionForFormat(detectedFormat)}`;

    const { error: uploadError } = await supabaseAdmin.storage
      .from(EVIDENCE_BUCKET)
      .upload(evidencePath, buffer, { contentType, upsert: false });

    if (uploadError) {
      if (!isStorageObjectAlreadyExistsError(uploadError)) {
        console.error('[Reports] upload evidenza non riuscito');
        return res.status(500).json({ success: false, error: 'Upload evidenza non riuscito.' });
      }

      const existingDownload = await readBoundedObject(EVIDENCE_BUCKET, evidencePath);
      if (
        existingDownload === 'too-large' ||
        existingDownload === 'empty' ||
        existingDownload === 'unavailable'
      ) {
        return res.status(500).json({
          success: false,
          error: 'Evidenza già presente ma non verificabile.',
        });
      }

      const existingBuffer = existingDownload.bytes;
      const existingHash = createHash('sha256').update(existingBuffer).digest('hex');
      if (existingHash !== hash) {
        return res.status(409).json({
          success: false,
          error: 'Evidenza già registrata con contenuto diverso — immutabile.',
        });
      }
    }

    const { data, error: rpcError } = await supabaseAdmin.rpc('capture_report_evidence', {
      p_report_id: reportId,
      p_storage_bucket: EVIDENCE_BUCKET,
      p_storage_path: evidencePath,
      p_content_hash: hash,
    });
    if (rpcError) {
      console.error('[Reports] registrazione evidenza non riuscita');
      return res
        .status(500)
        .json({ success: false, error: 'Registrazione evidenza non riuscita.' });
    }

    return res.json({ success: true, data });
  } catch {
    console.error('[Reports] capture-evidence error');
    return res.status(500).json({ success: false, error: 'Cattura evidenza non riuscita.' });
  }
});

export default router;
