import { useEffect, useMemo, useState } from 'react';
import { getShopsByCityIds, getShopsByFilter } from '../../services/shopService';
import {
  fetchSponsorsByCityAsync,
  fetchSponsorsByCityIdsAsync,
} from '../../services/sponsorService';
import type { PointOfInterest, ShopCategory, ShopPartner, ShopProduct } from '../../types/index';

interface UseShopNavigationProps {
  cityId: string;
  /** Multi-city (Around Me). When set, shops/sponsors load via batch by these ids. */
  cityIds?: string[];
  /** Centro e raggio Around Me. Senza questi valori i pin restano sulle coordinate del POI. */
  territory?: { center: { lat: number; lng: number }; radiusKm: number } | null;
  initialShopVat?: string | null;
}

export const useShopNavigation = ({
  cityId,
  cityIds,
  territory = null,
  initialShopVat,
}: UseShopNavigationProps) => {
  // --- DATA STATE ---
  const [shopsList, setShopsList] = useState<ShopPartner[]>([]);
  const [citySponsors, setCitySponsors] = useState<PointOfInterest[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // --- NAVIGATION STATE ---
  const [selectedCategory, setSelectedCategory] = useState<ShopCategory | null>(null);
  const [selectedShop, setSelectedShop] = useState<ShopPartner | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<ShopProduct | null>(null);

  // --- UI STATE ---
  const [showPlanner, setShowPlanner] = useState(false);
  const [pendingPoi, setPendingPoi] = useState<PointOfInterest | null>(null);
  const [showFullBio, setShowFullBio] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const territoryKey = cityIds && cityIds.length > 0 ? cityIds.join(',') : '';
  const territoryIds = useMemo(
    () => (territoryKey ? territoryKey.split(',') : null),
    [territoryKey],
  );
  const centerLat = territory?.center.lat;
  const centerLng = territory?.center.lng;
  const radiusKm = territory?.radiusKm;

  // 1. DATA LOADING
  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      try {
        const [shops, sponsors] = await Promise.all([
          territoryIds
            ? getShopsByCityIds(territoryIds, selectedCategory || undefined)
            : getShopsByFilter(cityId, selectedCategory || undefined),
          territoryIds
            ? fetchSponsorsByCityIdsAsync(
                territoryIds,
                centerLat !== undefined && centerLng !== undefined && radiusKm !== undefined
                  ? { center: { lat: centerLat, lng: centerLng }, radiusKm }
                  : null,
              )
            : fetchSponsorsByCityAsync(cityId),
        ]);
        setShopsList(shops);
        setCitySponsors(sponsors);
      } catch (e) {
        console.error('Shop Load Error', e);
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [centerLat, centerLng, cityId, radiusKm, selectedCategory, territoryIds]);

  // 2. DEEP LINKING (VAT NUMBER)
  useEffect(() => {
    if (initialShopVat && shopsList.length > 0) {
      const target = shopsList.find((s) => s.vatNumber === initialShopVat);
      if (target) setSelectedShop(target);
    }
  }, [shopsList, initialShopVat]);

  // 3. COMPUTED LISTS
  const premiumShops = useMemo(() => shopsList.filter((s) => s.level === 'premium'), [shopsList]);

  const contextualSponsors = useMemo(() => {
    if (!selectedCategory) return citySponsors;
    // Mapping category to POI category
    const map: Record<string, string> = {
      gusto: 'food',
      cantina: 'food',
      artigianato: 'shop',
      moda: 'shop',
    };
    const target = map[selectedCategory];
    return citySponsors.filter((s) => s.category === target || s.tier === 'gold');
  }, [citySponsors, selectedCategory]);

  const goldSponsors = useMemo(
    () => contextualSponsors.filter((s) => s.tier === 'gold'),
    [contextualSponsors],
  );
  const silverSponsors = useMemo(
    () => contextualSponsors.filter((s) => s.tier === 'silver'),
    [contextualSponsors],
  );

  // 4. ACTIONS
  const handleRequestAdd = (poi: PointOfInterest, existsInItinerary: boolean) => {
    if (existsInItinerary) setShowPlanner(true);
    else setPendingPoi(poi);
  };

  const handleConfirmAdd = () => {
    setPendingPoi(null);
    setShowPlanner(true);
  };

  const handleBack = (onGlobalBack: () => void) => {
    if (selectedProduct) {
      setSelectedProduct(null);
      return;
    }
    if (showFullBio) {
      setShowFullBio(false);
      return;
    }
    if (selectedShop) {
      setSelectedShop(null);
      return;
    }
    if (selectedCategory) {
      setSelectedCategory(null);
      return;
    }
    onGlobalBack();
  };

  return {
    // State
    shopsList,
    premiumShops,
    goldSponsors,
    silverSponsors,
    isLoading,
    selectedCategory,
    selectedShop,
    selectedProduct,
    showPlanner,
    pendingPoi,
    showFullBio,
    lightboxImage,

    // Setters
    setSelectedCategory,
    setSelectedShop,
    setSelectedProduct,
    setShowPlanner,
    setPendingPoi,
    setShowFullBio,
    setLightboxImage,

    // Actions
    handleRequestAdd,
    handleConfirmAdd,
    handleBack,
  };
};
