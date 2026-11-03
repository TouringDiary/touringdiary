import {
  Activity,
  AlertTriangle,
  ExternalLink,
  Hash,
  Save,
  ShoppingBag,
  Sparkles,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getOptionalAccessToken } from '@/services/auth/authIdentity';
import { amazonProductUrl, mapDbPartnerIntegration } from '@/services/partnerIntegrationService';
import type { PartnerIntegration } from '@/types/partners';

const ADMIN_REQUEST_MS = 8000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function withDeadline<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/**
 * `mapDbPartnerIntegration` non copia access_key, secret_key o api_key.
 * Questa funzione non fa una seconda redazione: normalizza la mappa.
 */
function mapLoadedPartners(source: unknown): Record<string, PartnerIntegration> {
  if (!isRecord(source)) return {};
  const next: Record<string, PartnerIntegration> = {};
  for (const [key, partner] of Object.entries(source)) {
    if (key === 'category_partner_priority') continue;
    if (!isRecord(partner)) continue;
    next[key] = mapDbPartnerIntegration(key, partner);
  }
  return next;
}

/** `GET /api/admin/partner-integrations` risponde `{ success: true, value }`. */
function readAdminPartnerValue(body: unknown): Record<string, unknown> | null {
  if (!isRecord(body) || body.success !== true || !isRecord(body.value)) return null;
  return body.value;
}

/** `http(s)` o percorso con una sola barra iniziale. `//host` non è un indirizzo del logo. */
function partnerLogoSrc(url: string): string | null {
  const trimmed = url.trim();
  if (trimmed === '' || trimmed.startsWith('//')) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return trimmed;
  } catch {
    return null;
  }
}

function PartnerLogo({ url }: { url?: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = url ? partnerLogoSrc(url) : null;
  if (!src || failedUrl === url) return <ShoppingBag className="w-6 h-6 text-slate-800" />;
  return (
    <img
      src={src}
      alt=""
      className="max-h-10 w-auto object-contain p-1"
      onError={() => {
        if (url) setFailedUrl(url);
      }}
    />
  );
}

export type { PartnerIntegration };

interface Props {
  configKey: string;
  data: Record<string, PartnerIntegration>;
  onSaveSuccess: () => Promise<void>;
}

type PartnerEdit =
  | { kind: 'enabled'; value: boolean }
  | { kind: 'trackingId'; value: string }
  | { kind: 'promptTrigger'; value: string[] }
  | { kind: 'analyticsEvent'; value: string }
  | { kind: 'apiEnabled'; value: boolean }
  | { kind: 'accessKey'; value: string }
  | { kind: 'secretKey'; value: string };

function applyPartnerEdit(provider: PartnerIntegration, edit: PartnerEdit): PartnerIntegration {
  switch (edit.kind) {
    case 'enabled':
      return { ...provider, enabled: edit.value };
    case 'trackingId':
      return {
        ...provider,
        affiliate: {
          base_url: '',
          param_name: '',
          search_query_param: '',
          ...provider.affiliate,
          tracking_id: edit.value,
        },
      };
    case 'promptTrigger':
      return {
        ...provider,
        ai_hints: {
          ...provider.ai_hints,
          prompt_trigger: edit.value,
        },
      };
    case 'analyticsEvent':
      return {
        ...provider,
        tracking: {
          monetization_tier: 'standard',
          ...provider.tracking,
          analytics_event_name: edit.value,
        },
      };
    case 'apiEnabled':
      return {
        ...provider,
        api_config: {
          ...provider.api_config,
          enabled: edit.value,
        },
      };
    case 'accessKey':
      return {
        ...provider,
        api_config: {
          enabled: false,
          ...provider.api_config,
          credentials: {
            ...provider.api_config?.credentials,
            access_key: edit.value,
          },
        },
      };
    case 'secretKey':
      return {
        ...provider,
        api_config: {
          enabled: false,
          ...provider.api_config,
          credentials: {
            ...provider.api_config?.credentials,
            secret_key: edit.value,
          },
        },
      };
  }
}

export const PartnerIntegrationsPanel: React.FC<Props> = ({ configKey, data, onSaveSuccess }) => {
  const navigate = useNavigate();
  const [integrations, setIntegrations] = useState<Record<string, PartnerIntegration>>(() =>
    mapLoadedPartners(data),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeIsError, setNoticeIsError] = useState(true);
  const [adminLoaded, setAdminLoaded] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const dirty = useRef(false);
  const loadGeneration = useRef(0);
  const appliedSnapshot = useRef<string | null>(null);
  const integrationsRef = useRef(integrations);
  integrationsRef.current = integrations;

  useEffect(() => {
    if (configKey !== 'partner_integrations' || loadAttempt < 0) return;
    const snapshot = JSON.stringify(mapLoadedPartners(data));
    if (dirty.current || appliedSnapshot.current === snapshot) return;
    const generation = ++loadGeneration.current;
    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), ADMIN_REQUEST_MS);
    setAdminLoaded(false);
    setIntegrations(mapLoadedPartners(data));
    void (async () => {
      try {
        const token = await withDeadline(getOptionalAccessToken(), controller.signal);
        if (cancelled || generation !== loadGeneration.current || dirty.current) return;
        if (!token) {
          appliedSnapshot.current = null;
          setNoticeIsError(true);
          setNotice('Sessione amministrativa assente: le credenziali non vengono caricate.');
          return;
        }
        const response = await withDeadline(
          fetch(`${import.meta.env.VITE_API_URL}/api/admin/partner-integrations`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }),
          controller.signal,
        );
        if (cancelled || generation !== loadGeneration.current || dirty.current) return;
        if (!response.ok) {
          appliedSnapshot.current = null;
          setNoticeIsError(true);
          setNotice(`Lettura integrazioni non riuscita (${response.status}).`);
          return;
        }
        const value = readAdminPartnerValue(await withDeadline(response.json(), controller.signal));
        if (!value) {
          appliedSnapshot.current = null;
          setNoticeIsError(true);
          setNotice('Lettura integrazioni non riuscita.');
          return;
        }
        if (cancelled || generation !== loadGeneration.current || dirty.current) return;
        const next = mapLoadedPartners(value);
        setIntegrations(next);
        appliedSnapshot.current = JSON.stringify(next);
        setAdminLoaded(true);
        setNotice(null);
      } catch {
        if (!cancelled && generation === loadGeneration.current) {
          appliedSnapshot.current = null;
          setNoticeIsError(true);
          setNotice('Lettura integrazioni non riuscita.');
        }
      } finally {
        clearTimeout(timeoutId);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [configKey, data, loadAttempt]);

  const handleProviderChange = (providerKey: string, edit: PartnerEdit) => {
    dirty.current = true;
    loadGeneration.current += 1;
    setIntegrations((prev) => {
      const current = prev[providerKey];
      if (!current) return prev;
      return {
        ...prev,
        [providerKey]: applyPartnerEdit(current, edit),
      };
    });
  };

  const handleSave = async () => {
    if (isSaving) return;
    if (!adminLoaded) {
      setNoticeIsError(true);
      setNotice('Configurazione non caricata: salvataggio non eseguito.');
      return;
    }
    if (configKey !== 'partner_integrations') {
      setNoticeIsError(true);
      setNotice('Questo pannello salva solo le integrazioni partner.');
      return;
    }
    const sent = integrationsRef.current;
    const sentSnapshot = JSON.stringify(sent);
    setIsSaving(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), ADMIN_REQUEST_MS);
    let requestSent = false;
    let httpOk = false;
    try {
      const token = await withDeadline(getOptionalAccessToken(), controller.signal);
      if (!token) {
        setNoticeIsError(true);
        setNotice('Sessione amministrativa assente: salvataggio non eseguito.');
        return;
      }
      requestSent = true;
      const response = await withDeadline(
        fetch(`${import.meta.env.VITE_API_URL}/api/admin/partner-integrations`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ value: sent }),
          signal: controller.signal,
        }),
        controller.signal,
      );
      if (!response.ok) {
        setNoticeIsError(true);
        if (response.status >= 500) {
          setNotice('Salvataggio non confermato: il server potrebbe avere applicato la modifica.');
          return;
        }
        setNotice(
          `Salvataggio rifiutato (${response.status}). Un campo password vuoto non cancella la credenziale già salvata.`,
        );
        return;
      }
      httpOk = true;
      const body: unknown = await withDeadline(response.json(), controller.signal);
      if (!isRecord(body) || body.success !== true) {
        setNoticeIsError(true);
        setNotice('Salvataggio non confermato: la risposta non dichiara il successo.');
        return;
      }
      const stillCurrent = JSON.stringify(integrationsRef.current) === sentSnapshot;
      if (!stillCurrent) {
        setNoticeIsError(true);
        setNotice('Impostazioni inviate. Ci sono modifiche successive non ancora salvate.');
        return;
      }
      dirty.current = false;
      appliedSnapshot.current = sentSnapshot;
      setNoticeIsError(false);
      setNotice(
        'Impostazioni salvate. Un campo password vuoto conserva la credenziale già presente.',
      );
      try {
        await onSaveSuccess();
      } catch {
        setNoticeIsError(true);
        setNotice('Impostazioni salvate, ma il ricaricamento della configurazione non è riuscito.');
      }
    } catch (error) {
      setNoticeIsError(true);
      if (requestSent || httpOk) {
        setNotice(
          'Salvataggio non confermato: la richiesta potrebbe essere stata applicata dal server.',
        );
      } else if (isAbortError(error)) {
        setNotice('Salvataggio non eseguito: la sessione non è arrivata in tempo.');
      } else {
        setNotice('Salvataggio non eseguito.');
      }
    } finally {
      clearTimeout(timeoutId);
      setIsSaving(false);
    }
  };

  const providers = Object.entries(integrations);

  if (configKey !== 'partner_integrations') {
    return (
      <p role="alert" className="text-sm text-red-200">
        Questo pannello gestisce solo le integrazioni partner.
      </p>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      <div className="flex flex-col gap-4 bg-slate-800/50 p-4 rounded-xl border border-slate-700 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-lg font-bold text-white">Integrazioni Partner</h3>
          <p className="text-sm text-slate-400">
            Gestisci i provider di affiliazione per i suggerimenti e banner dinamici.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={() => navigate('/admin/affiliations')}
            className="flex min-h-11 items-center justify-center gap-2 px-4 py-2 bg-slate-700/50 hover:bg-indigo-500/10 text-indigo-400 border border-indigo-500/30 text-sm font-bold rounded-lg transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
          >
            <ShoppingBag className="w-4 h-4" />
            Global Affiliate Editorial Center
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || !adminLoaded}
            className="flex min-h-11 items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold rounded-lg transition-all shadow-[0_0_15px_rgba(99,102,241,0.4)] hover:shadow-[0_0_20px_rgba(99,102,241,0.6)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {isSaving ? (
              <Activity className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Salva Modifiche
          </button>
        </div>
      </div>
      {notice ? (
        <p
          role={noticeIsError ? 'alert' : 'status'}
          className={`text-sm rounded-lg border px-4 py-3 ${noticeIsError ? 'border-red-500/40 bg-red-500/10 text-red-200' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'}`}
        >
          {notice}
        </p>
      ) : null}

      {!adminLoaded && notice ? (
        <button
          type="button"
          onClick={() => setLoadAttempt((attempt) => attempt + 1)}
          className="min-h-11 rounded-lg border border-slate-600 px-4 py-2 text-sm font-bold text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300"
        >
          Riprova lettura
        </button>
      ) : null}

      <fieldset disabled={isSaving || !adminLoaded} className="m-0 min-w-0 border-0 p-0">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {providers.map(([providerKey, config]) => {
            const isPremium = config.tracking?.monetization_tier === 'premium';
            const isWarning = config.enabled && !config.affiliate?.tracking_id;
            const trackingId = config.affiliate?.tracking_id || '';

            let previewUrl = '';
            const configuredParam = config.affiliate?.param_name;
            const previewParam =
              (typeof configuredParam === 'string' ? configuredParam.trim() : '') || 'tag';
            if (config.affiliate?.base_url) {
              try {
                if (providerKey === 'amazon') {
                  previewUrl =
                    amazonProductUrl(
                      config.affiliate.base_url,
                      'EXAMPLE_ASIN',
                      previewParam,
                      trackingId || 'YOUR_TAG',
                    ) || 'Invalid base URL';
                } else {
                  const u = new URL(config.affiliate.base_url);
                  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
                    previewUrl = 'Invalid base URL';
                  } else {
                    u.searchParams.set(previewParam, trackingId || 'YOUR_ID');
                    previewUrl = u.toString();
                  }
                }
              } catch {
                previewUrl = 'Invalid base URL';
              }
            }

            return (
              <div
                key={providerKey}
                className={`relative flex flex-col bg-slate-900 border rounded-2xl overflow-hidden shadow-xl transition-all duration-300 transform ${config.enabled ? 'border-slate-600 shadow-[0_0_20px_rgba(0,0,0,0.4)] hover:-translate-y-1' : 'border-slate-800 opacity-60 grayscale-[0.5]'}`}
              >
                <div className="flex flex-col gap-3 p-4 bg-slate-800/80 border-b border-slate-700/50 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3 sm:gap-6">
                    <div className="h-14 min-w-[100px] px-3 rounded-xl bg-white flex items-center justify-center overflow-hidden shrink-0 border border-slate-600 shadow-sm">
                      <PartnerLogo url={config.display_options?.logo_url} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-white font-black text-lg capitalize tracking-tight leading-tight break-words">
                        {providerKey}
                      </h4>
                      <div className="flex items-center flex-wrap gap-1 mt-1">
                        <span
                          className={`text-[9px] uppercase px-1.5 py-0.5 rounded-sm font-black tracking-widest ${isPremium ? 'bg-amber-500/20 text-amber-500 border border-amber-500/30' : 'bg-slate-700/50 text-slate-400 border border-slate-600/50'}`}
                        >
                          {config.tracking?.monetization_tier || 'standard'}
                        </span>
                        {config.capabilities?.map((cap) => (
                          <span
                            key={cap}
                            className="text-[9px] bg-slate-800/80 border border-slate-700/50 text-slate-500 px-1.5 py-0.5 rounded uppercase font-bold"
                          >
                            {cap}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <label className="inline-flex min-h-11 min-w-11 items-center gap-2 cursor-pointer shrink-0 rounded-lg focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-indigo-300">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-slate-300">
                      {config.enabled ? 'Attivo' : 'Disattivo'}
                    </span>
                    <input
                      type="checkbox"
                      className="sr-only peer"
                      checked={config.enabled}
                      aria-label={`${providerKey} ${config.enabled ? 'attivo' : 'disattivo'}`}
                      onChange={(e) =>
                        handleProviderChange(providerKey, {
                          kind: 'enabled',
                          value: e.target.checked,
                        })
                      }
                    />
                    <div className="relative w-11 h-6 bg-slate-700 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500 shadow-inner"></div>
                  </label>
                </div>

                <div className="p-5 flex-1 space-y-5">
                  {isWarning && (
                    <div className="flex items-start gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                      <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                      <div className="text-xs text-red-300">
                        <strong className="block text-red-200">Tracking ID Mancante</strong>
                        Provider abilitato ma nessun Affiliate ID/Tag configurato. I link non
                        traccieranno le vendite.
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor={`partner-${providerKey}-tracking-id`}
                      className="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider"
                    >
                      <Hash className="w-3.5 h-3.5 text-indigo-400" /> Tracking / Affiliate ID
                    </label>
                    <input
                      id={`partner-${providerKey}-tracking-id`}
                      type="text"
                      placeholder="es. tag-21 o ref12345"
                      value={trackingId}
                      onChange={(e) =>
                        handleProviderChange(providerKey, {
                          kind: 'trackingId',
                          value: e.target.value,
                        })
                      }
                      className="w-full bg-slate-950/50 border border-slate-700 text-indigo-200 text-sm font-mono rounded-lg px-3 py-2.5 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors placeholder:text-slate-600 shadow-inner"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor={`partner-${providerKey}-prompt-trigger`}
                        className="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider"
                      >
                        <Zap className="w-3.5 h-3.5 text-amber-400" /> Trigger AI
                      </label>
                      <input
                        id={`partner-${providerKey}-prompt-trigger`}
                        type="text"
                        value={(() => {
                          const pt = config.ai_hints?.prompt_trigger;
                          if (Array.isArray(pt)) return pt.join(', ');
                          if (typeof pt === 'string') return pt;
                          return '';
                        })()}
                        onChange={(e) => {
                          const arr = e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          handleProviderChange(providerKey, {
                            kind: 'promptTrigger',
                            value: arr,
                          });
                        }}
                        placeholder="es. shopping"
                        className="w-full bg-slate-800/50 border border-slate-700 text-slate-300 text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500 shadow-inner"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`partner-${providerKey}-analytics-event`}
                        className="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider"
                      >
                        <Activity className="w-3.5 h-3.5 text-emerald-400" /> Event Name
                      </label>
                      <input
                        id={`partner-${providerKey}-analytics-event`}
                        type="text"
                        value={config.tracking?.analytics_event_name || ''}
                        onChange={(e) =>
                          handleProviderChange(providerKey, {
                            kind: 'analyticsEvent',
                            value: e.target.value,
                          })
                        }
                        className="w-full bg-slate-800/50 border border-slate-700 text-slate-400 text-xs rounded-lg px-3 py-2 font-mono focus:outline-none focus:border-indigo-500 shadow-inner"
                      />
                    </div>
                  </div>

                  {providerKey === 'amazon' && (
                    <div className="pt-4 mt-2 border-t border-slate-800 space-y-4">
                      <div className="flex items-center justify-between">
                        <p className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-400 uppercase tracking-widest">
                          <Sparkles className="w-3.5 h-3.5" /> Amazon PA-API Config
                        </p>
                        <label className="inline-flex min-h-11 min-w-11 items-center gap-2 cursor-pointer rounded-lg focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-indigo-300">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-300">
                            {config.api_config?.enabled ? 'Attiva' : 'Disattiva'}
                          </span>
                          <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={config.api_config?.enabled || false}
                            aria-label={`Amazon PA-API ${config.api_config?.enabled ? 'attiva' : 'disattiva'}`}
                            onChange={(e) =>
                              handleProviderChange(providerKey, {
                                kind: 'apiEnabled',
                                value: e.target.checked,
                              })
                            }
                          />
                          <div className="relative h-6 w-11 bg-slate-700 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-500 shadow-inner"></div>
                        </label>
                      </div>

                      {config.api_config?.enabled && (
                        <>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 animate-in fade-in slide-in-from-top-2 duration-300">
                            <div>
                              <label
                                htmlFor={`partner-${providerKey}-access-key`}
                                className="text-[9px] text-slate-500 uppercase font-bold mb-1 block"
                              >
                                Access Key
                              </label>
                              <input
                                id={`partner-${providerKey}-access-key`}
                                type="password"
                                autoComplete="off"
                                value={config.api_config?.credentials?.access_key ?? ''}
                                onChange={(e) =>
                                  handleProviderChange(providerKey, {
                                    kind: 'accessKey',
                                    value: e.target.value,
                                  })
                                }
                                className="w-full min-h-11 bg-slate-950/50 border border-slate-800 text-[10px] text-indigo-200 p-2 rounded focus:border-indigo-500/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`partner-${providerKey}-secret-key`}
                                className="text-[9px] text-slate-500 uppercase font-bold mb-1 block"
                              >
                                Secret Key
                              </label>
                              <input
                                id={`partner-${providerKey}-secret-key`}
                                type="password"
                                autoComplete="off"
                                value={config.api_config?.credentials?.secret_key ?? ''}
                                onChange={(e) =>
                                  handleProviderChange(providerKey, {
                                    kind: 'secretKey',
                                    value: e.target.value,
                                  })
                                }
                                className="w-full min-h-11 bg-slate-950/50 border border-slate-800 text-[10px] text-indigo-200 p-2 rounded focus:border-indigo-500/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                              />
                            </div>
                          </div>
                          <p className="text-[10px] leading-relaxed text-slate-500">
                            Lascia vuoto per conservare la credenziale già salvata. Un campo vuoto
                            non la cancella.
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  <div className="pt-4 border-t border-slate-800">
                    <p className="text-[9px] text-slate-500 font-bold mb-2 uppercase tracking-widest">
                      Routing (Readonly)
                    </p>
                    <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-4">
                      <div
                        className="sm:col-span-3 bg-slate-900 border border-slate-800 p-2 rounded text-slate-500 break-all font-mono"
                        title={config.affiliate?.base_url}
                      >
                        <strong className="text-slate-600 text-[9px] block uppercase mb-1">
                          Base
                        </strong>
                        {config.affiliate?.base_url || 'N/D'}
                      </div>
                      <div
                        className="col-span-1 bg-slate-900 border border-slate-800 p-2 rounded text-slate-500 truncate font-mono"
                        title={config.affiliate?.param_name}
                      >
                        <strong className="text-slate-600 text-[9px] block uppercase mb-1">
                          Param
                        </strong>
                        {config.affiliate?.param_name || '?'}
                      </div>
                    </div>

                    <div className="group mt-2 bg-slate-950 p-2.5 rounded border border-slate-800 flex items-start justify-between gap-2">
                      <div className="break-all text-[10px] text-slate-400 font-mono">
                        {previewUrl}
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-600 flex-shrink-0 group-hover:text-indigo-400 transition-colors" />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
};
