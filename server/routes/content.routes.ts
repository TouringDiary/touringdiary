import { type Response, Router } from 'express';
import { redactPartnerSecrets } from '../../src/domain/partners/partnerCredentials';
import { supabaseAdmin } from '../supabaseAdmin';

const router = Router();

function settingValue(row: unknown): unknown {
  if (typeof row !== 'object' || row === null) return null;
  const found = Object.entries(row).find(([key]) => key === 'value');
  return found ? found[1] : null;
}

const RESERVED_PARTNER_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPartnerId(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && !RESERVED_PARTNER_KEYS.has(value);
}

function assignPartner(record: Record<string, unknown>, id: string, value: unknown): void {
  Object.defineProperty(record, id, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function partnerMap(value: unknown): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
      const id = Object.entries(item).find(([key]) => key === 'id')?.[1];
      if (!isPartnerId(id)) continue;
      assignPartner(record, id, item);
    }
    return record;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [id, item] of Object.entries(value)) {
      if (!isPartnerId(id)) continue;
      assignPartner(record, id, item);
    }
  }
  return record;
}

function partnerPayload(value: unknown): unknown {
  if (Array.isArray(value) || (typeof value === 'object' && value !== null)) {
    return redactPartnerSecrets(partnerMap(value));
  }
  return redactPartnerSecrets(value ?? {});
}

function unavailable(res: Response, logLabel: string, error: string): void {
  console.error(logLabel);
  res.status(500).json({ success: false, error });
}

// PARTNER INTEGRATIONS ENDPOINT
router.get('/partner-integrations', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!supabaseAdmin) {
      unavailable(
        res,
        '[PartnerIntegrations] Client amministrativo assente',
        'Integrazioni non disponibili.',
      );
      return;
    }

    const { data, error } = await supabaseAdmin
      .from('global_settings')
      .select('value')
      .eq('key', 'partner_integrations')
      .maybeSingle();

    if (error) {
      unavailable(
        res,
        '[PartnerIntegrations] Lettura non riuscita',
        'Integrazioni non disponibili.',
      );
      return;
    }

    res.json(partnerPayload(settingValue(data)));
  } catch {
    unavailable(res, '[PartnerIntegrations] Errore imprevisto', 'Integrazioni non disponibili.');
  }
});

// CONTENT BOOTSTRAP ENDPOINT
router.get('/bootstrap/content', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!supabaseAdmin) {
      unavailable(
        res,
        '[Bootstrap-Content] Client amministrativo assente',
        'Contenuto non disponibile.',
      );
      return;
    }

    const [tickerRes, tickerConfigRes, tipsRes] = await Promise.all([
      supabaseAdmin
        .from('news_ticker')
        .select('id, text, icon, active, order_index')
        .order('order_index', { ascending: true }),
      supabaseAdmin
        .from('global_settings')
        .select('value')
        .eq('key', 'ticker_config')
        .maybeSingle(),
      supabaseAdmin
        .from('loading_tips')
        .select('id, text, active, image_url, order_index, type')
        .order('order_index', { ascending: true }),
    ]);

    if (tickerRes.error || tickerConfigRes.error || tipsRes.error) {
      unavailable(res, '[Bootstrap-Content] Lettura non riuscita', 'Contenuto non disponibile.');
      return;
    }

    console.log(
      `[Bootstrap-Content] Ticker: ${tickerRes.data?.length}, Tips: ${tipsRes.data?.length}`,
    );
    res.json({
      success: true,
      ticker: tickerRes.data || [],
      tickerConfig: settingValue(tickerConfigRes.data),
      loadingTips: tipsRes.data || [],
    });
  } catch {
    unavailable(res, '[Bootstrap-Content] Errore', 'Contenuto non disponibile.');
  }
});

export default router;
