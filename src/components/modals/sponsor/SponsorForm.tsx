import {
  AlertCircle,
  Check,
  Globe,
  Loader2,
  Lock,
  MapPin,
  Phone,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PLAN_TYPES, type PlanType } from '../../../constants/planTypes';
import type { SponsorFormData } from '../../../hooks/features/useSponsorFormLogic';
import { compressImage, dataURLtoFile } from '../../../utils/common';
import { CitySelector } from '../../common/CitySelector';
import type { SponsorPricingSelection } from './SponsorPricingSelector';

// --- SUB COMPONENTS ---

const SectionTitle = ({ title }: { title: string }) => (
  <h4 className="text-sm font-black text-indigo-400 uppercase tracking-[0.2em] mb-4 border-b border-slate-800 pb-2 flex items-center gap-2 mt-8 first:mt-0">
    {title}
  </h4>
);

const labelClassName = 'text-[10px] font-bold text-slate-500 uppercase tracking-wide';

/** Label associata a un controllo singolo tramite htmlFor + id. */
const InputGroup = ({
  label,
  htmlFor,
  required = false,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  children?: React.ReactNode;
}) => (
  <div className="space-y-1.5">
    <label htmlFor={htmlFor} className={labelClassName}>
      {label} {required && <span className="text-amber-500">*</span>}
    </label>
    {children}
  </div>
);

/**
 * Gruppo per controlli compositi senza id associabile (es. CitySelector senza prop id).
 * Evita label fittizie: fieldset/legend semantici.
 */
const CompositeFieldGroup = ({
  label,
  required = false,
  children,
}: {
  label: string;
  required?: boolean;
  children?: React.ReactNode;
}) => (
  <fieldset className="m-0 min-w-0 space-y-1.5 border-0 p-0">
    <legend className={`${labelClassName} px-0`}>
      {label} {required && <span className="text-amber-500">*</span>}
    </legend>
    {children}
  </fieldset>
);

const DAY_TOKENS: string[] = ['LUN', 'MAR', 'MER', 'GIO', 'VEN', 'SAB', 'DOM'];
const HALF_HOUR_PATTERN = /^([01]\d|2[0-3]):(00|30)$/;

/** Normalizza un orario agli slot a mezz'ora usati dal selettore (niente rollover a 00:00). */
const normalizeHalfHourTime = (raw: string, fallback: string): string => {
  if (HALF_HOUR_PATTERN.test(raw)) return raw;
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return fallback;
  }
  const pad = (h: number) => String(h).padStart(2, '0');
  if (minutes < 15) return `${pad(hours)}:00`;
  if (minutes < 45) return `${pad(hours)}:30`;
  // minuti >= 45: arrotonda all'ora successiva, ma resta sul giorno corrente (max 23:30).
  if (hours >= 23) return '23:30';
  return `${pad(hours + 1)}:00`;
};

const parseOpeningHours = (value: string) => {
  const days: string[] = value.match(/(LUN|MAR|MER|GIO|VEN|SAB|DOM)/g) || [];
  const times: string[] = value.match(/(\d{2}:\d{2})/g) || [];
  return {
    days: days.length > 0 ? DAY_TOKENS.filter((d) => days.includes(d)) : [...DAY_TOKENS],
    startTime: normalizeHalfHourTime(times[0] || '', '09:00'),
    endTime: normalizeHalfHourTime(times[1] || '', '20:00'),
  };
};

const serializeOpeningHours = (days: string[], startTime: string, endTime: string) => {
  if (days.length === 0) return '';
  return `${days.join(', ')} ${startTime} - ${endTime}`;
};

const OpeningHoursSelector = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) => {
  const initial = parseOpeningHours(value);
  const [selectedDays, setSelectedDays] = useState<string[]>(initial.days);
  const [startTime, setStartTime] = useState(initial.startTime);
  const [endTime, setEndTime] = useState(initial.endTime);
  const localSerializedRef = useRef(
    serializeOpeningHours(initial.days, initial.startTime, initial.endTime),
  );

  const times: string[] = [];
  for (let i = 0; i < 24; i++) {
    times.push(`${String(i).padStart(2, '0')}:00`);
    times.push(`${String(i).padStart(2, '0')}:30`);
  }

  // Inbound (+ seed iniziale): allinea UI e form padre senza effetto outbound legacy.
  useEffect(() => {
    if (value === localSerializedRef.current) return;
    const parsed = parseOpeningHours(value);
    const nextSerialized = serializeOpeningHours(parsed.days, parsed.startTime, parsed.endTime);
    localSerializedRef.current = nextSerialized;
    setSelectedDays(parsed.days);
    setStartTime(parsed.startTime);
    setEndTime(parsed.endTime);
    // Valore vuoto o non normalizzato: propaga ciò che la UI mostra, così è inviabile.
    if (value !== nextSerialized) {
      onChange(nextSerialized);
    }
  }, [value, onChange]);

  const commitLocal = (days: string[], start: string, end: string) => {
    const safeStart = normalizeHalfHourTime(start, '09:00');
    const safeEnd = normalizeHalfHourTime(end, '20:00');
    const next = serializeOpeningHours(days, safeStart, safeEnd);
    localSerializedRef.current = next;
    setSelectedDays(days);
    setStartTime(safeStart);
    setEndTime(safeEnd);
    if (next !== value) onChange(next);
  };

  const toggleDay = (d: string) => {
    const newDays = selectedDays.includes(d)
      ? selectedDays.filter((day) => day !== d)
      : [...selectedDays, d];
    const ordered = DAY_TOKENS.filter((day) => newDays.includes(day));
    commitLocal(ordered, startTime, endTime);
  };

  return (
    <div className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3">
      <div className="flex justify-between gap-1 mb-3">
        {DAY_TOKENS.map((d) => {
          const pressed = selectedDays.includes(d);
          return (
            <button
              key={d}
              type="button"
              aria-pressed={pressed}
              onClick={() => toggleDay(d)}
              className={`flex-1 py-2 rounded text-[9px] font-bold transition-all ${pressed ? 'bg-indigo-600 text-white shadow-md' : 'bg-slate-800 text-slate-500 hover:bg-slate-700'}`}
            >
              {d}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <label
            htmlFor="fld-sponsor-form-hours-open"
            className="text-[9px] text-slate-500 font-bold uppercase block mb-1"
          >
            Apertura
          </label>
          <select
            id="fld-sponsor-form-hours-open"
            value={startTime}
            onChange={(e) => commitLocal(selectedDays, e.target.value, endTime)}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-white text-xs font-mono text-center outline-none"
          >
            {times.map((t) => (
              <option key={`start-${t}`} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="text-slate-500 font-bold">-</div>
        <div className="flex-1">
          <label
            htmlFor="fld-sponsor-form-hours-close"
            className="text-[9px] text-slate-500 font-bold uppercase block mb-1"
          >
            Chiusura
          </label>
          <select
            id="fld-sponsor-form-hours-close"
            value={endTime}
            onChange={(e) => commitLocal(selectedDays, startTime, e.target.value)}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-white text-xs font-mono text-center outline-none"
          >
            {times.map((t) => (
              <option key={`end-${t}`} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
};

// --- MAIN FORM COMPONENT ---

interface SponsorFormProps {
  formData: SponsorFormData;
  setFormData: React.Dispatch<React.SetStateAction<SponsorFormData>>;
  activeType: PlanType;
  isGuest: boolean;
  isSubmitting: boolean;
  errorMsg: string | null;
  setErrorMsg: (msg: string | null) => void;
  onSubmit: (e: React.FormEvent) => void;
  setCoverImage: (file: File | null) => void;
  coverImage: File | null;
  termsAccepted: boolean;
  setTermsAccepted: (v: boolean) => void;
  privacyAccepted: boolean;
  setPrivacyAccepted: (v: boolean) => void;

  // NEW PROP: Passata dall'hook che ora contiene la logica sicura
  handleMagicRewrite?: () => Promise<string | null>;
  /** Riepilogo listino selezionato — unica fonte dal selettore prezzi. */
  pricingSummary?: SponsorPricingSelection | null;
}

export const SponsorForm = ({
  formData,
  setFormData,
  activeType,
  isGuest,
  isSubmitting,
  errorMsg,
  setErrorMsg,
  onSubmit,
  setCoverImage,
  coverImage,
  termsAccepted,
  setTermsAccepted,
  privacyAccepted,
  setPrivacyAccepted,
  handleMagicRewrite,
  pricingSummary = null,
}: SponsorFormProps) => {
  const [aiLoading, setAiLoading] = useState(false);
  const fileInputRefCover = useRef<HTMLInputElement>(null);

  const handleOpeningHoursChange = useCallback(
    (openingHours: string) => {
      setFormData((prev) =>
        prev.openingHours === openingHours ? prev : { ...prev, openingHours },
      );
    },
    [setFormData],
  );

  const onMagicClick = async () => {
    if (!handleMagicRewrite) return;
    setAiLoading(true);
    try {
      const newText = await handleMagicRewrite();
      if (newText) {
        setFormData((prev) => ({ ...prev, description: newText }));
        setErrorMsg(null);
      } else {
        setErrorMsg('AI momentaneamente non disponibile o testo troppo breve.');
      }
    } catch {
      setErrorMsg('AI momentaneamente non disponibile. Riprova tra poco.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const compressedBase64 = await compressImage(file);
        const compressedFile = dataURLtoFile(compressedBase64, file.name);
        setCoverImage(compressedFile);
      } catch {
        setErrorMsg('Errore compressione immagine.');
      }
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-8 border-t border-slate-800 pt-8">
      {/* 1. DATI FISCALI */}
      <div>
        <SectionTitle title="Dati Fiscali & Fatturazione" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <InputGroup
            label="Ragione Sociale / Nome Completo"
            htmlFor="fld-sponsor-form-companyName"
            required
          >
            <input
              id="fld-sponsor-form-companyName"
              type="text"
              placeholder="Es. Rossi SRL"
              className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm"
              value={formData.companyName}
              onChange={(e) => setFormData((prev) => ({ ...prev, companyName: e.target.value }))}
              required
            />
          </InputGroup>
          <InputGroup label="P.IVA / Codice Fiscale" htmlFor="fld-sponsor-form-vatNumber" required>
            <input
              id="fld-sponsor-form-vatNumber"
              type="text"
              placeholder="IT00000000000"
              className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm font-mono"
              value={formData.vatNumber}
              onChange={(e) => setFormData((prev) => ({ ...prev, vatNumber: e.target.value }))}
              required
            />
          </InputGroup>
          <InputGroup label="Referente Contratto" htmlFor="fld-sponsor-form-contactName" required>
            <input
              id="fld-sponsor-form-contactName"
              type="text"
              placeholder="Mario Rossi"
              className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm"
              value={formData.contactName}
              onChange={(e) => setFormData((prev) => ({ ...prev, contactName: e.target.value }))}
              required
            />
          </InputGroup>
          <InputGroup label="Email Amministrazione" htmlFor="fld-sponsor-form-adminEmail" required>
            <input
              id="fld-sponsor-form-adminEmail"
              type="email"
              placeholder="amministrazione@azienda.it"
              className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm"
              value={formData.adminEmail}
              onChange={(e) => setFormData((prev) => ({ ...prev, adminEmail: e.target.value }))}
              required
            />
          </InputGroup>
          <InputGroup
            label="Telefono Amministrazione"
            htmlFor="fld-sponsor-form-adminPhone"
            required
          >
            <input
              id="fld-sponsor-form-adminPhone"
              type="tel"
              placeholder="+39 333 0000000"
              className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm"
              value={formData.adminPhone}
              onChange={(e) => setFormData((prev) => ({ ...prev, adminPhone: e.target.value }))}
              required
            />
          </InputGroup>
        </div>
      </div>

      {/* 2. CREDENZIALI (SOLO GUEST) */}
      {isGuest && (
        <div className="bg-indigo-900/10 border border-indigo-500/20 p-5 rounded-2xl">
          <h4 className="text-sm font-black text-indigo-400 uppercase tracking-[0.2em] mb-4 flex items-center gap-2">
            <Lock className="w-4 h-4" /> Credenziali Accesso
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <InputGroup label="Nome utente" htmlFor="fld-sponsor-form-username" required>
              <input
                id="fld-sponsor-form-username"
                type="text"
                placeholder="nome.azienda"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm"
                value={formData.username}
                onChange={(e) => setFormData((prev) => ({ ...prev, username: e.target.value }))}
                required
              />
            </InputGroup>
            <div className="hidden md:block" />
            <InputGroup label="Crea Password" htmlFor="fld-sponsor-form-password" required>
              <input
                id="fld-sponsor-form-password"
                type="password"
                placeholder="Min. 6 caratteri"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm"
                value={formData.password}
                onChange={(e) => setFormData((prev) => ({ ...prev, password: e.target.value }))}
                required
              />
            </InputGroup>
            <InputGroup
              label="Conferma Password"
              htmlFor="fld-sponsor-form-confirmPassword"
              required
            >
              <input
                id="fld-sponsor-form-confirmPassword"
                type="password"
                placeholder="Ripeti password"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm"
                value={formData.confirmPassword}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, confirmPassword: e.target.value }))
                }
                required
              />
            </InputGroup>
          </div>
        </div>
      )}

      {/* 3. DATI VETRINA */}
      <div>
        <SectionTitle
          title={
            activeType === PLAN_TYPES.DIGITAL_SHOWCASE
              ? 'Dati Bottega & Prodotti'
              : 'Dati Pubblici (Vetrina)'
          }
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
          <InputGroup
            label={
              activeType === PLAN_TYPES.TOUR_GUIDE
                ? 'Nome Pubblico'
                : activeType === PLAN_TYPES.TOUR_OPERATOR
                  ? 'Nome Agenzia'
                  : 'Nome Insegna (Pubblico)'
            }
            htmlFor="fld-sponsor-form-publicName"
            required
          >
            <input
              id="fld-sponsor-form-publicName"
              type="text"
              placeholder={
                activeType === PLAN_TYPES.TOUR_GUIDE
                  ? 'Es. Guida Mario'
                  : 'Es. Ristorante Bella Napoli'
              }
              className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm font-bold"
              value={formData.publicName}
              onChange={(e) => setFormData((prev) => ({ ...prev, publicName: e.target.value }))}
              required
            />
          </InputGroup>

          {/* CitySelector non espone prop `id` — fieldset/legend senza toccare CitySelector. */}
          <CompositeFieldGroup label="Comune" required>
            <CitySelector
              value={formData.cityId}
              onChange={(val) => setFormData((prev) => ({ ...prev, cityId: val }))}
              required
            />
          </CompositeFieldGroup>

          {activeType !== PLAN_TYPES.TOUR_GUIDE && activeType !== PLAN_TYPES.TOUR_OPERATOR ? (
            <InputGroup label="Categoria Principale" htmlFor="fld-sponsor-form-category" required>
              <select
                id="fld-sponsor-form-category"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm appearance-none"
                value={formData.category}
                onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                required
              >
                <option value="">Seleziona...</option>
                {activeType === PLAN_TYPES.DIGITAL_SHOWCASE ? (
                  <>
                    <option value="gusto">Gusto & Sapori</option>
                    <option value="artigianato">Artigianato</option>
                    <option value="moda">Moda & Sartoria</option>
                    <option value="cantina">Vini & Cantine</option>
                  </>
                ) : (
                  <>
                    <option value="food">Ristorazione & Food</option>
                    <option value="hotel">Hotel & Ospitalità</option>
                    <option value="shop">Shopping & Artigianato</option>
                    <option value="leisure">Svago & Divertimento</option>
                    <option value="nature">Natura & Escursioni</option>
                  </>
                )}
              </select>
            </InputGroup>
          ) : (
            <InputGroup
              label={
                activeType === PLAN_TYPES.TOUR_OPERATOR
                  ? 'Numero Licenza Agenzia'
                  : 'Numero Patentino (Obbligatorio)'
              }
              htmlFor="fld-sponsor-form-licenseNumber"
              required
            >
              <input
                id="fld-sponsor-form-licenseNumber"
                type="text"
                placeholder="GT-12345-NA"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white focus:border-indigo-500 outline-none text-sm font-mono"
                value={formData.licenseNumber}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, licenseNumber: e.target.value }))
                }
                required
              />
            </InputGroup>
          )}

          {activeType !== PLAN_TYPES.TOUR_GUIDE ? (
            <>
              <div className="md:col-span-2">
                <InputGroup label="Indirizzo Completo" htmlFor="fld-sponsor-form-address" required>
                  <div className="relative">
                    <MapPin className="absolute left-3 top-3 w-4 h-4 text-slate-500" />
                    <input
                      id="fld-sponsor-form-address"
                      type="text"
                      placeholder="Via Roma 1, 80100 Napoli"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 pl-10 text-white focus:border-indigo-500 outline-none text-sm"
                      value={formData.address}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, address: e.target.value }))
                      }
                      required
                    />
                  </div>
                </InputGroup>
              </div>
              <div className="md:col-span-2">
                <CompositeFieldGroup label="Orari di Apertura" required>
                  <OpeningHoursSelector
                    value={formData.openingHours}
                    onChange={handleOpeningHoursChange}
                  />
                </CompositeFieldGroup>
              </div>
              <InputGroup label="Sito Web / Social" htmlFor="fld-sponsor-form-website">
                <div className="relative">
                  <Globe className="absolute left-3 top-3 w-4 h-4 text-slate-500" />
                  <input
                    id="fld-sponsor-form-website"
                    type="text"
                    placeholder="www.miosito.it"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 pl-10 text-white focus:border-indigo-500 outline-none text-sm"
                    value={formData.website}
                    onChange={(e) => setFormData((prev) => ({ ...prev, website: e.target.value }))}
                  />
                </div>
              </InputGroup>
              <InputGroup label="Telefono Pubblico" htmlFor="fld-sponsor-form-publicPhone">
                <div className="relative">
                  <Phone className="absolute left-3 top-3 w-4 h-4 text-slate-500" />
                  <input
                    id="fld-sponsor-form-publicPhone"
                    type="tel"
                    placeholder="+39 ..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 pl-10 text-white focus:border-indigo-500 outline-none text-sm"
                    value={formData.publicPhone}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, publicPhone: e.target.value }))
                    }
                  />
                </div>
              </InputGroup>
            </>
          ) : (
            <InputGroup label="Lingue Parlate" htmlFor="fld-sponsor-form-languages" required>
              <div className="relative">
                <Globe className="absolute left-3 top-3 w-4 h-4 text-slate-500" />
                <input
                  id="fld-sponsor-form-languages"
                  type="text"
                  placeholder="Es. Italiano, Inglese, Francese"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 pl-10 text-white focus:border-indigo-500 outline-none text-sm"
                  value={formData.languages}
                  onChange={(e) => setFormData((prev) => ({ ...prev, languages: e.target.value }))}
                  required
                />
              </div>
            </InputGroup>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <label
              htmlFor="fld-sponsor-form-description"
              className="text-[10px] font-bold text-slate-500 uppercase tracking-wide"
            >
              Descrizione Attività <span className="text-amber-500">*</span>
            </label>
            {handleMagicRewrite && (
              <button
                type="button"
                onClick={onMagicClick}
                disabled={aiLoading}
                className="text-[10px] font-black uppercase text-indigo-400 hover:text-indigo-300 flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                {aiLoading ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}{' '}
                Magic AI Rewrite
              </button>
            )}
          </div>
          <textarea
            id="fld-sponsor-form-description"
            required
            rows={5}
            value={formData.description}
            onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
            className="w-full bg-slate-900 border border-slate-700 rounded-xl p-4 text-white focus:border-indigo-500 outline-none resize-none leading-relaxed text-sm"
            placeholder="Descrivi la tua attività..."
          />
        </div>
      </div>

      {/* 4. MEDIA */}
      <div>
        <SectionTitle title="Media & Foto" />
        <div className="space-y-2">
          <label
            htmlFor="fld-sponsor-form-cover"
            className="text-[10px] font-bold text-slate-500 uppercase"
          >
            Foto Copertina *
          </label>
          <button
            type="button"
            onClick={() => fileInputRefCover.current?.click()}
            className={`w-full border-2 border-dashed rounded-xl h-40 flex flex-col items-center justify-center cursor-pointer transition-all group ${coverImage ? 'border-emerald-500 bg-emerald-900/10' : 'border-slate-700 hover:border-slate-500 bg-slate-900'}`}
          >
            {coverImage ? (
              <>
                <Check className="w-8 h-8 text-emerald-500 mb-2" />
                <span className="text-xs text-emerald-400 font-bold truncate px-4">
                  {coverImage.name}
                </span>
              </>
            ) : (
              <>
                <Upload className="w-8 h-8 text-slate-600 group-hover:text-slate-400 mb-2 transition-colors" />
                <span className="text-xs text-slate-500 group-hover:text-slate-300 font-bold">
                  Clicca per caricare
                </span>
              </>
            )}
          </button>
          <input
            id="fld-sponsor-form-cover"
            ref={fileInputRefCover}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>
      </div>

      {/* 5. FOOTER & SEND */}
      <div className="pt-6 border-t border-slate-800 space-y-6">
        <div className="space-y-4">
          <label className="flex items-start gap-4 cursor-pointer group p-3 rounded-xl hover:bg-slate-900 transition-colors focus-within:ring-2 focus-within:ring-indigo-400 focus-within:ring-offset-2 focus-within:ring-offset-slate-950">
            <span className="relative mt-0.5 shrink-0">
              <input
                type="checkbox"
                className="peer sr-only"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
              />
              <span
                aria-hidden="true"
                className={`flex h-6 w-6 items-center justify-center rounded border transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 ${termsAccepted ? 'bg-emerald-600 border-emerald-500' : 'bg-slate-950 border-slate-600 group-hover:border-slate-500'}`}
              >
                {termsAccepted && <Check className="w-4 h-4 text-white" />}
              </span>
            </span>
            <span className="text-sm text-slate-400 group-hover:text-slate-300">
              Dichiaro che i dati inseriti sono veritieri e accetto i Termini e Condizioni per i
              Partner Commerciali.
              {activeType === PLAN_TYPES.DIGITAL_SHOWCASE && (
                <span className="block mt-2 text-amber-500 font-bold bg-amber-900/20 p-2 rounded-lg border border-amber-500/30">
                  Nota per i Partner Shopping: Il periodo di validità dell'abbonamento inizierà
                  automaticamente al caricamento del primo prodotto e non potrà essere sospeso.
                </span>
              )}
            </span>
          </label>
          <label className="flex items-start gap-4 cursor-pointer group p-3 rounded-xl hover:bg-slate-900 transition-colors focus-within:ring-2 focus-within:ring-indigo-400 focus-within:ring-offset-2 focus-within:ring-offset-slate-950">
            <span className="relative mt-0.5 shrink-0">
              <input
                type="checkbox"
                className="peer sr-only"
                checked={privacyAccepted}
                onChange={(e) => setPrivacyAccepted(e.target.checked)}
              />
              <span
                aria-hidden="true"
                className={`flex h-6 w-6 items-center justify-center rounded border transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 ${privacyAccepted ? 'bg-emerald-600 border-emerald-500' : 'bg-slate-950 border-slate-600 group-hover:border-slate-500'}`}
              >
                {privacyAccepted && <Check className="w-4 h-4 text-white" />}
              </span>
            </span>
            <span className="text-sm text-slate-400 group-hover:text-slate-300">
              Accetto la Privacy Policy e il trattamento dei dati ai fini fiscali e contrattuali.
            </span>
          </label>
        </div>

        {errorMsg && (
          <div className="bg-red-900/20 border border-red-500/50 p-4 rounded-xl flex items-center gap-3 animate-in slide-in-from-top-2">
            <AlertCircle className="w-6 h-6 text-red-500 shrink-0" />
            <span className="text-sm font-bold text-red-200">{errorMsg}</span>
          </div>
        )}

        {pricingSummary && (
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 animate-in fade-in duration-300 motion-reduce:animate-none">
            <h4 className="font-bold text-white">Riepilogo:</h4>
            <div className="text-left sm:text-right">
              <span className="font-mono text-lg text-emerald-400 bg-emerald-900/50 px-3 py-1 rounded">
                {pricingSummary.planName} - {pricingSummary.durationLabel}
              </span>
              <div className="flex items-baseline gap-2 sm:justify-end mt-2">
                <span className="text-slate-400 font-bold">Prezzo:</span>
                <span className="text-2xl font-bold text-white">
                  {pricingSummary.price} {pricingSummary.currency}
                </span>
                <span className="text-slate-500 text-sm font-medium">+ IVA</span>
              </div>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold uppercase tracking-widest py-4 rounded-xl shadow-lg shadow-indigo-900/20 transition-all transform active:scale-95 flex items-center justify-center gap-2"
        >
          {isSubmitting ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Save className="w-5 h-5" />
          )}{' '}
          Invia Candidatura Partner
        </button>
      </div>
    </form>
  );
};
