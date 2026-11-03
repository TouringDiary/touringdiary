import { Router } from 'express';
import { readTdAdmin, TdAdminUnavailableError } from '../auth/tdAdmin';
import { supabaseAdmin } from '../supabaseAdmin';

const router = Router();

const CITY_NOT_PUBLIC_CODE = 'CITY_NOT_PUBLIC';
const CITY_CATALOG_UNAVAILABLE_MESSAGE =
  'Questo contenuto non è attualmente disponibile perché la città è in manutenzione o non è più presente nel catalogo. I tuoi salvataggi e la cronologia delle visite sono conservati. Se la città verrà ripristinata, i contenuti torneranno disponibili automaticamente. Non è necessario ricreare i tuoi salvataggi.';

function isPublicCatalogCity(status: unknown, deletedAt: unknown): boolean {
  return status === 'published' && (deletedAt === null || deletedAt === undefined);
}

function readFailed(
  res: { status: (code: number) => { json: (body: unknown) => unknown } },
  error: { message?: string } | null,
): boolean {
  if (!error) return false;
  console.error('[API-City] lettura non riuscita');
  res.status(500).json({ success: false, error: 'Lettura città non disponibile.' });
  return true;
}

router.get('/by-slug/:slug', async (req, res) => {
  const slug = req.params.slug?.trim();
  if (!slug) {
    return res.status(400).json({ success: false, error: 'Slug non valido' });
  }
  if (!supabaseAdmin) {
    return res.status(500).json({ success: false, error: 'Supabase Admin client not initialized' });
  }
  try {
    const bySlug = await supabaseAdmin
      .from('seo_city_routes')
      .select('city_id, status')
      .eq('city_slug', slug)
      .maybeSingle();
    if (readFailed(res, bySlug.error)) return;

    let cityId = bySlug.data?.city_id ?? null;
    let status: unknown = null;
    let deletedAt: unknown = null;

    if (!cityId) {
      const byId = await supabaseAdmin
        .from('cities')
        .select('id, status, deleted_at')
        .eq('id', slug)
        .maybeSingle();
      if (readFailed(res, byId.error)) return;
      cityId = byId.data?.id ?? null;
      status = byId.data?.status ?? null;
      deletedAt = byId.data?.deleted_at ?? null;
    } else {
      const cityRow = await supabaseAdmin
        .from('cities')
        .select('deleted_at, status')
        .eq('id', cityId)
        .maybeSingle();
      if (readFailed(res, cityRow.error)) return;
      if (!cityRow.data) {
        return res.status(404).json({ success: false, error: 'Città non trovata' });
      }
      status = cityRow.data.status;
      deletedAt = cityRow.data.deleted_at;
    }

    if (!cityId) {
      return res.status(404).json({ success: false, error: 'Città non trovata' });
    }

    if (!isPublicCatalogCity(status, deletedAt)) {
      const admin = await readTdAdmin(req);
      if (!admin) {
        return res.status(404).json({
          success: false,
          code: CITY_NOT_PUBLIC_CODE,
          error: CITY_CATALOG_UNAVAILABLE_MESSAGE,
        });
      }
      return res.json({ success: true, id: cityId, adminVisible: true });
    }

    return res.json({ success: true, id: cityId, public: true });
  } catch (error: unknown) {
    if (error instanceof TdAdminUnavailableError) {
      return res.status(500).json({ success: false, error: 'Lettura città non disponibile.' });
    }
    console.error('[API-City] errore by-slug');
    return res.status(500).json({ success: false, error: 'Lettura città non disponibile.' });
  }
});

// CITY DETAILS ENDPOINT
router.get('/:cityId/details', async (req, res) => {
  const { cityId } = req.params;
  console.log(`[API-City] Dettagli richiesti per cityId: ${cityId}`);
  try {
    if (!supabaseAdmin) {
      return res
        .status(500)
        .json({ success: false, error: 'Supabase Admin client not initialized' });
    }

    const cityRes = await supabaseAdmin.from('cities').select('*').eq('id', cityId).maybeSingle();
    if (readFailed(res, cityRes.error)) return;
    if (!cityRes.data) {
      return res.status(404).json({ success: false, error: 'Città non trovata' });
    }

    if (!isPublicCatalogCity(cityRes.data.status, cityRes.data.deleted_at)) {
      const admin = await readTdAdmin(req);
      if (!admin) {
        return res.status(404).json({
          success: false,
          code: CITY_NOT_PUBLIC_CODE,
          error: CITY_CATALOG_UNAVAILABLE_MESSAGE,
        });
      }
    }

    const [poisRes, eventsRes, servicesRes, guidesRes, tourOperatorsRes, peopleRes] =
      await Promise.all([
        supabaseAdmin.from('pois').select('*').eq('city_id', cityId),
        supabaseAdmin
          .from('city_events')
          .select('*')
          .eq('city_id', cityId)
          .order('order_index', { ascending: true }),
        supabaseAdmin
          .from('city_services')
          .select('*')
          .eq('city_id', cityId)
          .order('order_index', { ascending: true }),
        supabaseAdmin
          .from('city_guides')
          .select('*')
          .eq('city_id', cityId)
          .order('order_index', { ascending: true }),
        supabaseAdmin
          .from('city_tour_operators')
          .select('*')
          .eq('city_id', cityId)
          .order('name', { ascending: true }),
        supabaseAdmin
          .from('city_people')
          .select(
            `
            *,
            city_person_category_links (
              specific_category_id,
              famous_person_specific_categories (
                id, slug, label, order_index, is_active,
                famous_person_master_categories ( id, slug, label, order_index )
              )
            )
          `,
          )
          .eq('city_id', cityId)
          .order('order_index', { ascending: true }),
      ]);
    const related = [poisRes, eventsRes, servicesRes, guidesRes, tourOperatorsRes, peopleRes];
    for (const result of related) {
      if (readFailed(res, result.error)) return;
    }

    console.log('[City Details Endpoint]', cityId, cityRes.data?.name);
    console.log(
      `[API-City] Caricati: ${poisRes.data?.length} POI, ${eventsRes.data?.length} eventi, ${tourOperatorsRes.data?.length ?? 0} tour operator`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      success: true,
      city: cityRes.data,
      pois: poisRes.data || [],
      events: eventsRes.data || [],
      services: servicesRes.data || [],
      guides: guidesRes.data || [],
      tour_operators: tourOperatorsRes.data || [],
      people: peopleRes.data || [],
    });
  } catch (error: unknown) {
    if (error instanceof TdAdminUnavailableError) {
      return res.status(500).json({ success: false, error: 'Lettura città non disponibile.' });
    }
    console.error(`[API-City] Errore per ${cityId}`);
    res.status(500).json({ success: false, error: 'Lettura città non disponibile.' });
  }
});

export default router;
