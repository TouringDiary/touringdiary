/**
 * Validità di una lettura assignment avviata da «Segnala abuso».
 * Il numero di epoca cambia solo in un evento o in un effetto commesso,
 * mai durante il render.
 */
export type ReportScope = {
  epoch: number;
  isOpen: boolean;
  personId: string | null;
  cityId: string;
};

export type ReportRequest = {
  epoch: number;
  personId: string;
  cityId: string;
};

export type ReportLookupDecision =
  | { status: 'open'; assignmentId: string | null }
  | { status: 'ignore' }
  | { status: 'error' };

export function createReportScope(): ReportScope {
  return { epoch: 0, isOpen: false, personId: null, cityId: '' };
}

/** Scope commesso: chiusura, altro personaggio o altra città. */
export function publishReportScope(
  scope: ReportScope,
  next: { isOpen: boolean; personId: string | null; cityId: string },
): ReportScope {
  return {
    epoch: scope.epoch + 1,
    isOpen: next.isOpen,
    personId: next.personId,
    cityId: next.cityId,
  };
}

/** Smontaggio dell'effetto: la risposta non appartiene più a uno scope commesso. */
export function retireReportScope(scope: ReportScope): ReportScope {
  return { ...scope, epoch: scope.epoch + 1, isOpen: false };
}

export type BeginReportResult =
  | { ok: true; scope: ReportScope; request: ReportRequest }
  | { ok: false; scope: ReportScope };

/**
 * Nuova richiesta solo se lo scope è già pubblicato, aperto,
 * e persona e città sono quelle della richiesta.
 * Non riapre uno scope chiuso e non sostituisce persona o città.
 * Se parte, incrementa l'epoca e invalida la lettura precedente.
 */
export function beginReportRequest(
  scope: ReportScope,
  request: { personId: string; cityId: string },
): BeginReportResult {
  if (!scope.isOpen || scope.personId !== request.personId || scope.cityId !== request.cityId) {
    return { ok: false, scope };
  }
  const epoch = scope.epoch + 1;
  return {
    ok: true,
    scope: {
      epoch,
      isOpen: true,
      personId: scope.personId,
      cityId: scope.cityId,
    },
    request: { epoch, personId: scope.personId, cityId: scope.cityId },
  };
}

export function isReportRequestCurrent(scope: ReportScope, request: ReportRequest): boolean {
  return (
    scope.epoch === request.epoch &&
    scope.isOpen &&
    scope.personId === request.personId &&
    scope.cityId === request.cityId
  );
}

/**
 * Dopo l'await: apre solo se la richiesta è ancora quella corrente
 * e i dati minimi ci sono. `assignmentId` null resta il fallback documentato.
 * Stringa vuota, lettura fallita o richiesta superata non aprono il sottomodale.
 */
export function decideReportLookup(input: {
  scope: ReportScope;
  request: ReportRequest;
  failed: boolean;
  personId: string;
  imageUrl: string;
  assignmentId: string | null;
}): ReportLookupDecision {
  if (!isReportRequestCurrent(input.scope, input.request)) return { status: 'ignore' };
  if (input.failed) return { status: 'error' };
  if (input.personId.trim() === '' || input.imageUrl.trim() === '') return { status: 'error' };
  if (input.assignmentId !== null && input.assignmentId.trim() === '') return { status: 'error' };
  return { status: 'open', assignmentId: input.assignmentId };
}
