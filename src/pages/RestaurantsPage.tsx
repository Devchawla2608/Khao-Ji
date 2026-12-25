import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, List, Map as MapIcon, SlidersHorizontal, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import type { Restaurant } from '../lib/types';
import { RestaurantCard, SkeletonCard } from '../components/UI';
import { RestaurantDiscoveryMap } from '../components/GoogleMapView';

export function RestaurantsPage() {
  const { navigate, location, setLocation, favorites, toggleFavorite, health } = useApp();
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');

  // Filters
  const [selectedCuisine, setSelectedCuisine] = useState(initialParams.get('cuisine') || '');
  const [pureVeg, setPureVeg] = useState(initialParams.get('pureVeg') === 'true');
  const [dietMode, setDietMode] = useState<'all' | 'veg' | 'nonveg'>('all');
  const [openNow, setOpenNow] = useState(false);
  const [hasOffer, setHasOffer] = useState(initialParams.get('hasOffer') === 'true');
  const [minRating, setMinRating] = useState<string>('');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [maxTime, setMaxTime] = useState<string>('');
  const [maxDistance, setMaxDistance] = useState<string>('');
  const [sort, setSort] = useState<string>('popularity');

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set('lat', String(location.lat));
    params.set('lng', String(location.lng));
    if (selectedCuisine) params.set('cuisine', selectedCuisine);
    if (pureVeg) params.set('pureVeg', 'true');
    if (dietMode === 'veg') params.set('veg', 'true');
    if (dietMode === 'nonveg') params.set('nonVeg', 'true');
    if (openNow) params.set('openNow', 'true');
    if (hasOffer) params.set('hasOffer', 'true');
    if (minRating) params.set('minRating', minRating);
    if (maxPrice) params.set('maxPrice', maxPrice);
    if (maxTime) params.set('maxTime', maxTime);
    if (maxDistance) params.set('maxDistance', maxDistance);
    if (sort) params.set('sort', sort);

    apiFetch<{ restaurants: Restaurant[]; popularCuisines: string[] }>(
      `/api/restaurants?${params.toString()}`
    )
      .then((data) => {
        setRestaurants(data.restaurants);
        setCuisines(data.popularCuisines);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [
    location.lat,
    location.lng,
    selectedCuisine,
    pureVeg,
    dietMode,
    openNow,
    hasOffer,
    minRating,
    maxPrice,
    maxTime,
    maxDistance,
    sort,
  ]);

  const resetFilters = () => {
    setSelectedCuisine('');
    setPureVeg(false);
    setDietMode('all');
    setOpenNow(false);
    setHasOffer(false);
    setMinRating('');
    setMaxPrice('');
    setMaxTime('');
    setMaxDistance('');
    setSort('popularity');
  };

  const serviceableCount = restaurants.filter((r) => r.serviceable).length;
  const isLocationUnserviceable =
    !loading && restaurants.length > 0 && serviceableCount === 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {isLocationUnserviceable && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-semibold">
                This location ({location.label}) is not serviceable
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-200 mt-0.5">
                None of our kitchens currently deliver to {location.label}. Try switching to {health?.serviceArea.city || 'Anupgarh'} or placing a takeaway order.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              setLocation({
                label: health?.serviceArea.city || 'Anupgarh',
                lat: health?.serviceArea.center.lat || 29.1903,
                lng: health?.serviceArea.center.lng || 73.2089,
                source: 'manual',
              })
            }
            className="px-3.5 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg whitespace-nowrap shrink-0"
          >
            Switch to {health?.serviceArea.city || 'Anupgarh'}
          </button>
        </div>
      )}

      {/* Header & View Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-zinc-900 dark:text-white">
            All kitchens
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {isLocationUnserviceable
              ? `0 kitchens deliver to ${location.label} · showing ${restaurants.length} out-of-area kitchens`
              : `Showing ${restaurants.length} kitchens near ${location.label}`}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            aria-label="Sort restaurants"
            className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
          >
            <option value="popularity">Sort: Popularity</option>
            <option value="rating">Sort: Rating</option>
            <option value="delivery_time">Sort: Delivery time</option>
            <option value="distance">Sort: Distance</option>
            <option value="price_asc">Sort: Price low to high</option>
            <option value="price_desc">Sort: Price high to low</option>
          </select>

          <div className="flex items-center p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'map'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              Map
            </button>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
        <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Filters</span>
          <button
            type="button"
            onClick={resetFilters}
            className="ml-auto inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-400 hover:text-[#D9480F]"
          >
            <X className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPureVeg((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              pureVeg
                ? 'bg-[#D9480F] text-white border-[#D9480F]'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            Pure Veg
          </button>
          <button
            type="button"
            onClick={() => setDietMode((m) => (m === 'veg' ? 'all' : 'veg'))}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              dietMode === 'veg'
                ? 'bg-[#D9480F] text-white border-[#D9480F]'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            Veg
          </button>
          <button
            type="button"
            onClick={() => setDietMode((m) => (m === 'nonveg' ? 'all' : 'nonveg'))}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              dietMode === 'nonveg'
                ? 'bg-[#D9480F] text-white border-[#D9480F]'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            Non-veg
          </button>
          <button
            type="button"
            onClick={() => setOpenNow((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              openNow
                ? 'bg-[#D9480F] text-white border-[#D9480F]'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            Open now
          </button>
          <button
            type="button"
            onClick={() => setHasOffer((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              hasOffer
                ? 'bg-[#D9480F] text-white border-[#D9480F]'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            Offers
          </button>

          <select
            value={selectedCuisine}
            onChange={(e) => setSelectedCuisine(e.target.value)}
            aria-label="Filter by cuisine"
            className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
          >
            <option value="">All cuisines</option>
            {cuisines.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
            aria-label="Filter by rating"
            className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
          >
            <option value="">Any rating</option>
            <option value="4.5">4.5+</option>
            <option value="4.2">4.2+</option>
          </select>

          <select
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            aria-label="Filter by price"
            className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
          >
            <option value="">Any price</option>
            <option value="350">Under ₹350 for two</option>
            <option value="550">Under ₹550 for two</option>
          </select>

          <select
            value={maxTime}
            onChange={(e) => setMaxTime(e.target.value)}
            aria-label="Filter by delivery time"
            className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
          >
            <option value="">Any time</option>
            <option value="25">Under 25 min</option>
            <option value="35">Under 35 min</option>
          </select>

          <select
            value={maxDistance}
            onChange={(e) => setMaxDistance(e.target.value)}
            aria-label="Filter by distance"
            className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
          >
            <option value="">Any distance</option>
            <option value="2">Within 2 km</option>
            <option value="5">Within 5 km</option>
          </select>
        </div>
      </div>

      {/* Results: Map or Grid */}
      {viewMode === 'map' && (
        <RestaurantDiscoveryMap
          center={{ lat: location.lat, lng: location.lng }}
          restaurants={restaurants}
          onSelectRestaurant={(slug) => navigate(`/restaurants/${slug}`)}
          heightClass="h-[480px]"
        />
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="py-16 text-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <p className="font-display text-lg font-semibold">No matching kitchens found</p>
          <p className="text-sm text-zinc-500 mt-1">
            Try clearing a few filters or widening your distance range.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#D9480F] rounded-lg"
          >
            Clear all filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {restaurants.map((r) => (
            <RestaurantCard
              key={r.id}
              restaurant={r}
              isFavorite={favorites.restaurants.includes(r.id)}
              onToggleFavorite={(e) => {
                e.stopPropagation();
                toggleFavorite('RESTAURANT', r.id);
              }}
              onClick={() => navigate(`/restaurants/${r.slug}`)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
