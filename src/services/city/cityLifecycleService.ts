import type { DatabaseCityInsert, Json } from '../../types/database';
import type { AiZoneSuggestion, CityDeleteOptions } from '../../types/index';
import type { Database } from '../../types/supabase';
import { reclaimStagingByCityName } from '../stagingService';
import { supabase } from '../supabaseClient';
import { ensureZoneExists } from '../zoneService';
import { clearCacheKey, invalidateCityCache } from './cityCache';
import { resolveCanonicalCityId } from './cityIdService';

const throwOnError = (error: { message: string } | null | undefined, context: string): void => {
  if (error) {
    throw new Error(`[CityLifecycle] ${context}: ${error.message}`);
  }
};

type DeleteCityAdminArgs = Database['public']['Functions']['delete_city_admin']['Args'];
type RelinkOrphanedCityContentArgs =
  Database['public']['Functions']['relink_orphaned_city_content']['Args'];

type CityLifecycleCall =
  | { name: 'delete_city_admin'; args: DeleteCityAdminArgs }
  | { name: 'relink_orphaned_city_content'; args: RelinkOrphanedCityContentArgs };

const cityDeleteOptionsJson = (options: CityDeleteOptions): Json => ({
  keepCommunityPhotos: options.keepCommunityPhotos,
  keepPatronPhotos: options.keepPatronPhotos,
  keepPeople: options.keepPeople,
  keepPOIs: options.keepPOIs,
  keepShops: options.keepShops,
  keepEvents: options.keepEvents,
  keepServices: options.keepServices,
  keepGuides: options.keepGuides,
  keepOperators: options.keepOperators,
});

function cityLifecycleRpc(call: CityLifecycleCall) {
  if (call.name === 'delete_city_admin') {
    return supabase.rpc(call.name, call.args);
  }
  return supabase.rpc(call.name, call.args);
}

function escapeLikePattern(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/[%_]/g, '\\$&');
}

export const reclaimOrphanedItems = async (cityId: string, cityName: string) => {
  const { data: cityMeta, error: cityMetaError } = await supabase
    .from('cities')
    .select('status')
    .eq('id', cityId)
    .maybeSingle();
  throwOnError(cityMetaError, 'select city for reclaim failed');

  if (cityMeta?.status === 'deleted_orphan') {
    const { error: relinkCityError } = await cityLifecycleRpc({
      name: 'relink_orphaned_city_content',
      args: { p_city_id: cityId },
    });
    throwOnError(relinkCityError, 'relink_orphaned_city_content failed');
  }

  // 0. RECLAIM STAGING OSM
  await reclaimStagingByCityName(cityName, cityId);

  const escapedCityName = escapeLikePattern(cityName.trim());
  const { data: sameNameCities, error: sameNameError } = await supabase
    .from('cities')
    .select('id')
    .ilike('name', escapedCityName);
  throwOnError(sameNameError, 'select cities by name failed');
  const cityNameIsUnique = (sameNameCities?.length ?? 0) <= 1;

  // 1. RECLAIM FOTO (Preserve status/moderation state, do not overwrite location_name, conservative exact match)
  if (cityNameIsUnique) {
    const { error: photoError } = await supabase
      .from('photo_submissions')
      .update({
        city_id: cityId,
        updated_at: new Date().toISOString(),
      })
      .is('city_id', null)
      .ilike('location_name', escapedCityName)
      .select('id');
    throwOnError(photoError, 'reclaim photo_submissions failed');
  }

  // 3. RECLAIM SHOPS: removed as shops.city_id is NOT NULL (no orphans exist)

  // 4. RECLAIM SPONSORS (RPC gateway — DL-022)
  const { error: relinkError } = await supabase.rpc('relink_orphaned_sponsors_to_city', {
    p_city_id: cityId,
    p_city_name: cityName,
  });
  throwOnError(relinkError, 'relink_orphaned_sponsors_to_city failed');

  // 5. RECLAIM POI. Il nome città chiude l'indirizzo (`via, 1 - Città` oppure `..., Città`).
  if (cityNameIsUnique) {
    const addressSuffix = (separator: string): string =>
      `"%${separator}${escapedCityName.replaceAll('"', '""')}"`;
    const { error: poisError } = await supabase
      .from('pois')
      .update({ city_id: cityId })
      .is('city_id', null)
      .or(`address.ilike.${addressSuffix(', ')},address.ilike.${addressSuffix(' - ')}`);
    throwOnError(poisError, 'reclaim pois failed');
  }
};

export const deleteCity = async (
  cityId: string,
  options: CityDeleteOptions,
  _cityName: string,
): Promise<void> => {
  const { error } = await cityLifecycleRpc({
    name: 'delete_city_admin',
    args: { p_city_id: cityId, p_options: cityDeleteOptionsJson(options) },
  });
  throwOnError(error, 'delete_city_admin failed');

  clearCacheKey('manifest');
  invalidateCityCache(cityId);
};

export const importRegionalData = async (
  zones: AiZoneSuggestion[],
  selectedCities: string[],
  adminRegion: string,
): Promise<{
  createdZones: number;
  createdCities: number;
  logs: string[];
  createdItems: { id: string; name: string }[];
}> => {
  let zoneCount = 0;
  let cityCount = 0;
  const logs: string[] = [];
  const createdItems: { id: string; name: string }[] = [];

  const selectedSet = new Set(selectedCities.map((c) => c.toLowerCase().trim()));

  for (const zone of zones) {
    try {
      const result = await ensureZoneExists(zone.name, adminRegion);
      if (result.created) {
        zoneCount++;
        logs.push(result.log);
      }
    } catch {
      logs.push(`[Error] Fallita creazione zona ${zone.name}`);
    }
  }

  const { data: existingDbCities, error: existingCitiesError } = await supabase
    .from('cities')
    .select('id, name, visitors, admin_region')
    .ilike('admin_region', escapeLikePattern(adminRegion.trim()));
  throwOnError(existingCitiesError, 'select existing cities failed');

  const existingMap = new Map<string, { id: string; visitors: number }>();
  if (existingDbCities) {
    for (const c of existingDbCities) {
      const reg = c.admin_region || '';
      const key = `${c.name.toLowerCase().trim()}::${reg.toLowerCase().trim()}`;
      existingMap.set(key, { id: c.id, visitors: c.visitors || 0 });
    }
  }

  for (const zone of zones) {
    for (const city of zone.mainCities) {
      const normalizedName = city.name.toLowerCase().trim();
      const isSelected = selectedSet.has(normalizedName);

      if (isSelected) {
        const key = `${normalizedName}::${adminRegion.toLowerCase().trim()}`;
        const existing = existingMap.get(key);

        try {
          if (existing) {
            const shouldUpdateVisitors =
              city.visitors > existing.visitors || existing.visitors === 0;
            if (shouldUpdateVisitors) {
              const { error: updateError } = await supabase
                .from('cities')
                .update({
                  visitors: city.visitors,
                  zone: zone.name,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', existing.id);
              throwOnError(updateError, `update city ${city.name} failed`);
            }

            await reclaimOrphanedItems(existing.id, city.name);
            createdItems.push({ id: existing.id, name: city.name });
          } else {
            // RISOLUZIONE ID CANONICO (Strict Registry Requirement)
            let newId: string;
            try {
              newId = await resolveCanonicalCityId(city.name, adminRegion);
            } catch (err: unknown) {
              const errMsg = err instanceof Error ? err.message : String(err);
              if (errMsg.includes('CITY_NOT_IN_REGISTRY') || errMsg.includes('CITY_NAME_EMPTY')) {
                logs.push(
                  `[Skip] La città ${city.name} è stata saltata: non presente in cities_registry.`,
                );
                continue; // Salta questa città se non è nel registro
              }
              throw new Error(
                `[CityLifecycle] Errore tecnico nella risoluzione ID per ${city.name}: ${errMsg}`,
              );
            }

            const payload: DatabaseCityInsert = {
              id: newId,
              name: city.name,
              admin_region: adminRegion,
              zone: zone.name,
              status: 'draft',
              image_url: null,
              visitors: city.visitors,
              coords_lat: null,
              coords_lng: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              generation_logs: [] as Json,
            };

            const { error: insertError } = await supabase.from('cities').insert(payload);
            throwOnError(insertError, `insert city ${city.name} failed`);

            cityCount++;
            existingMap.set(`${normalizedName}::${adminRegion.toLowerCase().trim()}`, {
              id: newId,
              visitors: city.visitors,
            });

            await reclaimOrphanedItems(newId, city.name);
            createdItems.push({ id: newId, name: city.name });
          }
        } catch (e: unknown) {
          logs.push(
            `[Error] Fallita operazione su città ${city.name}: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
    }
  }

  clearCacheKey('manifest');
  return { createdZones: zoneCount, createdCities: cityCount, logs, createdItems };
};
