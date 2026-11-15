import { Globe, Pencil, Phone, Trash2, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { DeleteConfirmationModal } from '@/components/common/DeleteConfirmationModal';
import { ImageWithFallback } from '@/components/common/ImageWithFallback';
import { SwipeToDelete } from '@/components/common/SwipeToDelete';
import { useBelowLg } from '@/hooks/ui/useBelowLg';
import { useMobileCompact } from '@/hooks/ui/useMobileCompact';
import { useDynamicStyles } from '@/hooks/useDynamicStyles';
import { useSystemMessage } from '@/hooks/useSystemMessage';
import type { ItineraryItem, PointOfInterest } from '@/types';

function externalHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username !== '' || url.password !== '') return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Costruisce un tel: senza cambiare il numero mostrato.
 * Un solo `+`, solo in testa. `00` iniziale diventa `+` se il resto è valido.
 * Il numero, senza estensione, ha da 3 a 15 cifre e non è fatto di soli zeri.
 * Un'estensione finale resta nel parametro `ext` solo se il numero lo è.
 */
function telephoneHref(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const extensionMatch = /(?:ext\.?|x|#)\s*(\d+)\s*$/i.exec(trimmed);
  const main = (extensionMatch ? trimmed.slice(0, extensionMatch.index) : trimmed).trim();
  if (!main) return null;
  const plusCount = main.split('+').length - 1;
  if (plusCount > 1 || (plusCount === 1 && !main.startsWith('+'))) return null;
  if (!/^\+?[\d\s()./-]+$/.test(main)) return null;
  let parenthesisDepth = 0;
  for (const char of main) {
    if (char === '(') parenthesisDepth += 1;
    else if (char === ')') {
      parenthesisDepth -= 1;
      if (parenthesisDepth < 0) return null;
    }
  }
  if (parenthesisDepth !== 0) return null;
  const digits = main.replace(/\D/g, '');
  let prefix = '';
  let national = digits;
  if (main.startsWith('+')) {
    if (digits.startsWith('00')) return null;
    prefix = '+';
  } else if (digits.startsWith('00')) {
    prefix = '+';
    national = digits.slice(2);
  }
  if (national.length < 3 || national.length > 15) return null;
  if (/^0+$/.test(national)) return null;
  const extension = extensionMatch ? `;ext=${extensionMatch[1]}` : '';
  return `tel:${prefix}${national}${extension}`;
}

interface DiaryResourceCardProps {
  item: ItineraryItem;
  onViewDetail: (poi: PointOfInterest) => void;
  /** Apre la schermata di modifica della guida/tour operator già nel Diario. */
  onEditResource: (item: ItineraryItem) => void;
  onRemove: (id: string) => void;
}

/**
 * Guida / Tour Operator nel Diario.
 * La scheda resta due righe da 1.75rem: le azioni stanno sulla riga del nome,
 * la tipologia sulla riga sotto. Sotto lg il tocco è 44px senza ingrandire l'icona.
 */
export const DiaryResourceCard: React.FC<DiaryResourceCardProps> = ({
  item,
  onViewDetail,
  onEditResource,
  onRemove,
}) => {
  const { poi } = item;
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const isMobile = useMobileCompact();
  const isBelowLg = useBelowLg();
  const poiNameStyle = useDynamicStyles('diary_poi_name', isMobile);
  const { getText: getDeleteText } = useSystemMessage('confirm_delete_diary_item');

  const typeLabel =
    poi.resourceType === 'guide'
      ? 'Guida Turistica'
      : poi.resourceType === 'operator'
        ? 'Tour Operator'
        : 'Servizio';

  const websiteUrl = externalHttpUrl(poi.contactInfo?.website);
  const phoneHref = telephoneHref(poi.contactInfo?.phone);

  const deleteMsgData = getDeleteText({
    poiName: poi.name,
    timeSlot: '',
  });

  const handleConfirmRemove = () => {
    onRemove(item.id);
    setShowDeleteConfirm(false);
  };

  const actionClass =
    "relative inline-flex h-full w-7 shrink-0 items-center justify-center rounded bg-transparent text-stone-500 transition-colors touch-manipulation before:absolute before:inset-x-0 before:top-1/2 before:h-[44px] before:-translate-y-1/2 before:content-[''] hover:bg-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600 lg:w-8 lg:before:hidden";

  const desktopActionVisibility =
    '[@media(hover:hover)_and_(min-width:1024px)]:pointer-events-none [@media(hover:hover)_and_(min-width:1024px)]:opacity-0 [@media(hover:hover)_and_(min-width:1024px)]:transition-opacity [@media(hover:hover)_and_(min-width:1024px)]:duration-150 [@media(hover:hover)_and_(min-width:1024px)]:group-hover/item:pointer-events-auto [@media(hover:hover)_and_(min-width:1024px)]:group-hover/item:opacity-100 [@media(hover:hover)_and_(min-width:1024px)]:group-focus-within/item:pointer-events-auto [@media(hover:hover)_and_(min-width:1024px)]:group-focus-within/item:opacity-100';

  // Le tappe sono in px-2; queste schede no. mr-2 riporta il bordo destro
  // (swipe sotto lg, X da lg) sulla stessa verticale, senza cambiare i padding interni.
  return (
    <SwipeToDelete
      onDelete={() => setShowDeleteConfirm(true)}
      label="Elimina"
      inlineLabel
      revealClassName="inset-y-[10%] rounded-xl"
      className="max-lg:mr-2"
    >
      <div
        id={`resource-${item.id}`}
        className="group/item relative flex h-[3.5rem] w-full min-w-0 flex-row items-stretch border-b border-stone-200/50 box-border hover:bg-black/5 last:border-0 max-lg:overflow-visible lg:w-auto lg:mr-2 lg:overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onViewDetail(poi)}
          className="absolute inset-0 z-10 cursor-pointer rounded-sm border-0 bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600"
          aria-label={`Apri scheda ${typeLabel}: ${poi.name}`}
        />
        <div
          className="pointer-events-none relative flex w-14 shrink-0 items-center justify-center"
          aria-hidden
        >
          <div className="h-10 w-10 overflow-hidden rounded-full border border-stone-300 bg-stone-200 shadow-sm">
            <ImageWithFallback
              src={poi.imageUrl}
              alt=""
              className="h-full w-full object-cover"
              category="guide"
            />
          </div>
        </div>
        <div className="flex h-full min-w-0 flex-1 flex-col">
          <div className="flex h-[1.75rem] w-full min-w-0 items-center pr-1 lg:border-b lg:border-stone-300">
            <div className="flex h-full min-w-0 flex-1 items-center border-b border-stone-300 max-lg:mr-2 lg:mr-0 lg:border-b-0">
              <h4
                className={`${poiNameStyle} pointer-events-none m-0 flex h-full min-w-0 flex-1 items-center truncate p-0 leading-none transition-colors group-hover/item:text-amber-700`}
              >
                {poi.name}
              </h4>
              <div
                className={`pointer-events-auto relative z-20 flex h-full shrink-0 items-center ${desktopActionVisibility}`}
              >
                <button
                  type="button"
                  onClick={() => onEditResource(item)}
                  className={`${actionClass} hover:text-amber-600`}
                  aria-label="Modifica"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                {websiteUrl ? (
                  <a
                    href={websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${actionClass} hover:text-indigo-600`}
                    aria-label="Sito web"
                  >
                    <Globe className="h-3.5 w-3.5" />
                  </a>
                ) : null}
                {phoneHref ? (
                  <a
                    href={phoneHref}
                    className={`${actionClass} hover:text-emerald-600`}
                    aria-label={`Chiama ${poi.contactInfo?.phone?.trim() ?? ''}`}
                  >
                    <Phone className="h-3.5 w-3.5" />
                  </a>
                ) : null}
                {!isBelowLg ? (
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="flex h-full w-8 shrink-0 cursor-pointer items-center justify-center p-1 text-stone-400 hover:text-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600"
                    aria-label={`Rimuovi ${typeLabel}`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="sr-only pointer-events-none focus-visible:not-sr-only focus-visible:pointer-events-auto focus-visible:absolute focus-visible:right-1 focus-visible:top-0 focus-visible:z-30 focus-visible:inline-flex focus-visible:h-[1.75rem] focus-visible:items-center focus-visible:bg-white focus-visible:px-2 focus-visible:text-xs focus-visible:font-bold focus-visible:text-red-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600"
                  >
                    {`Rimuovi ${typeLabel}`}
                  </button>
                )}
              </div>
            </div>
          </div>
          <span className="pointer-events-none flex h-[1.75rem] w-full min-w-0 items-center pr-1 text-[9px] font-bold uppercase tracking-wide text-stone-400">
            <span className="truncate pr-2">{typeLabel}</span>
          </span>
        </div>

        <DeleteConfirmationModal
          isOpen={showDeleteConfirm}
          onClose={() => setShowDeleteConfirm(false)}
          onConfirm={handleConfirmRemove}
          title={deleteMsgData.title}
          message={deleteMsgData.body}
          confirmLabel={deleteMsgData.confirmLabel}
          cancelLabel={deleteMsgData.cancelLabel}
          variant="danger"
          icon={<Trash2 className="w-8 h-8 text-red-500" />}
        />
      </div>
    </SwipeToDelete>
  );
};
