import React, { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { MapPin, Search, X } from 'lucide-react';
import type { Restaurant } from '../lib/types';
import { formatINR } from '../lib/api';

interface LatLng {
  lat: number;
  lng: number;
}

const MAPS_KEY_AVAILABLE = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

// Restaurant discovery map using modern @vis.gl/react-google-maps & AdvancedMarker
export function RestaurantDiscoveryMap({
  center,
  restaurants,
  onSelectRestaurant,
  heightClass = 'h-[420px]',
}: {
  center: LatLng;
  restaurants: Restaurant[];
  onSelectRestaurant: (slug: string) => void;
  heightClass?: string;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = restaurants.find((r) => r.id === selectedId) || null;

  if (!MAPS_KEY_AVAILABLE) {
    return (
      <div
        className={`${heightClass} w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 flex flex-col items-center justify-center p-6 text-center`}
      >
        <MapPin className="w-8 h-8 text-zinc-400 mb-2" />
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Interactive map unavailable
        </p>
        <p className="text-xs text-zinc-500 mt-1 max-w-sm">
          Add VITE_GOOGLE_MAPS_API_KEY to enable live restaurant pins and route navigation.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`${heightClass} w-full rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800`}
    >
      <GoogleMap
        defaultCenter={center}
        defaultZoom={13}
        mapId="DEMO_MAP_ID"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        gestureHandling="greedy"
        disableDefaultUI={false}
        style={{ width: '100%', height: '100%' }}
      >
        {/* Customer Location Marker */}
        <AdvancedMarker position={center} title="Selected delivery location">
          <Pin background="#18181B" glyphColor="#FFFFFF" borderColor="#FFFFFF" />
        </AdvancedMarker>

        {/* Restaurant Markers */}
        {restaurants.map((r) => (
          <AdvancedMarker
            key={r.id}
            position={{ lat: r.location.coordinates[1], lng: r.location.coordinates[0] }}
            title={r.name}
            onClick={() => setSelectedId(r.id)}
          >
            <Pin
              background={r.isOpen ? '#D9480F' : '#71717A'}
              glyphColor="#FFFFFF"
              borderColor="#FFFFFF"
            />
          </AdvancedMarker>
        ))}

        {selected && (
          <InfoWindow
            position={{
              lat: selected.location.coordinates[1],
              lng: selected.location.coordinates[0],
            }}
            onCloseClick={() => setSelectedId(null)}
          >
            <div className="p-1 max-w-[210px] text-zinc-900">
              <p className="font-semibold text-sm leading-tight">{selected.name}</p>
              <p className="text-xs text-zinc-600 mt-1">
                {selected.cuisines.slice(0, 2).join(' · ')}
              </p>
              <p className="text-xs text-zinc-600 mt-0.5 font-mono tabular-nums">
                {selected.avgPrepTimeMins} min · {selected.distanceKm.toFixed(1)} km ·{' '}
                {formatINR(selected.averageCostForTwo)} for two
              </p>
              <button
                type="button"
                onClick={() => onSelectRestaurant(selected.slug)}
                className="mt-2 text-xs font-semibold text-[#D9480F] hover:underline"
              >
                View menu
              </button>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>
    </div>
  );
}

// Route line helper using modern Routes API (Route.computeRoutes — NEVER legacy DirectionsService)
function OrderRouteLayer({
  origin,
  destination,
  onRouteSummary,
}: {
  origin: LatLng;
  destination: LatLng;
  onRouteSummary?: (summary: { distanceText: string; durationText: string } | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<Array<{ setMap: (m: unknown) => void }>>([]);
  const lastKeyRef = useRef<string>('');
  const inFlightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const callbackRef = useRef(onRouteSummary);
  callbackRef.current = onRouteSummary;

  const originKey = `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}`;
  const destKey = `${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}`;

  useEffect(() => {
    if (!map || !routesLib) return;
    const requestKey = `${originKey}|${destKey}`;
    if (lastKeyRef.current === requestKey) return;
    if (inFlightRef.current?.key === requestKey) return;

    let cancelled = false;

    const run = async () => {
      try {
        const RouteClass = (routesLib as unknown as {
          Route?: {
            computeRoutes: (req: unknown) => Promise<{ routes?: any[] }>;
          };
        }).Route;

        if (!RouteClass?.computeRoutes) return;

        const [oLat, oLng] = originKey.split(',').map(Number);
        const [dLat, dLng] = destKey.split(',').map(Number);

        const res = await RouteClass.computeRoutes({
          origin: { lat: oLat, lng: oLng },
          destination: { lat: dLat, lng: dLng },
          travelMode: 'DRIVING',
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        });

        if (cancelled) return;
        lastKeyRef.current = requestKey;

        // Clear old polylines stored in ref
        for (const p of polylinesRef.current) p.setMap(null);
        polylinesRef.current = [];

        const route = res?.routes?.[0];
        if (!route) return;

        const path = route.path;
        const gMaps = (window as unknown as { google?: { maps?: { Polyline?: new (opts: Record<string, unknown>) => { setMap: (m: unknown) => void } } } }).google?.maps;
        if (path && path.length > 1 && gMaps?.Polyline) {
          const line = new gMaps.Polyline({
            path,
            geodesic: true,
            strokeColor: '#D9480F',
            strokeOpacity: 0.9,
            strokeWeight: 4,
            map,
          });
          polylinesRef.current.push(line);
        }

        if (route.viewport) {
          map.fitBounds(route.viewport, 48);
        }

        const km = route.distanceMeters ? (route.distanceMeters / 1000).toFixed(1) : null;
        const mins = route.durationMillis ? Math.max(1, Math.round(route.durationMillis / 60000)) : null;
        if (km && mins) {
          callbackRef.current?.({ distanceText: `${km} km`, durationText: `${mins} min drive` });
        }
      } catch (err) {
        if (!cancelled) {
          lastKeyRef.current = requestKey;
          const msg = String(err);
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          callbackRef.current?.(null);
        }
      } finally {
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
      }
    };

    const promise = run();
    inFlightRef.current = { key: requestKey, promise };

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originKey, destKey]);

  return null;
}

export function OrderRouteMap({
  restaurantLocation,
  deliveryLocation,
  restaurantName,
  heightClass = 'h-[300px]',
}: {
  restaurantLocation: LatLng;
  deliveryLocation: LatLng;
  restaurantName: string;
  heightClass?: string;
}) {
  const [summary, setSummary] = useState<{ distanceText: string; durationText: string } | null>(null);

  if (!MAPS_KEY_AVAILABLE) {
    return (
      <div
        className={`${heightClass} w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 flex flex-col items-center justify-center p-6 text-center`}
      >
        <MapPin className="w-6 h-6 text-zinc-400 mb-2" />
        <p className="text-xs text-zinc-500">Map route preview unavailable without API key.</p>
      </div>
    );
  }

  const mid = {
    lat: (restaurantLocation.lat + deliveryLocation.lat) / 2,
    lng: (restaurantLocation.lng + deliveryLocation.lng) / 2,
  };

  return (
    <div className="space-y-2">
      <div
        className={`${heightClass} w-full rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800`}
      >
        <GoogleMap
          defaultCenter={mid}
          defaultZoom={13}
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          gestureHandling="cooperative"
          style={{ width: '100%', height: '100%' }}
        >
          <AdvancedMarker position={restaurantLocation} title={restaurantName}>
            <Pin background="#D9480F" glyphColor="#FFFFFF" borderColor="#FFFFFF" />
          </AdvancedMarker>
          <AdvancedMarker position={deliveryLocation} title="Delivery address">
            <Pin background="#18181B" glyphColor="#FFFFFF" borderColor="#FFFFFF" />
          </AdvancedMarker>
          <OrderRouteLayer
            origin={restaurantLocation}
            destination={deliveryLocation}
            onRouteSummary={setSummary}
          />
        </GoogleMap>
      </div>
      {summary && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
          Estimated route: {summary.distanceText} · {summary.durationText}
        </p>
      )}
    </div>
  );
}

// Modern Places API (New) Autocomplete input using AutocompleteSuggestion + Place.fetchFields
function PlaceAutocompleteInner({
  placeholder = 'Search street, area, or landmark...',
  onSelectPlace,
  externalValue,
}: {
  placeholder?: string;
  onSelectPlace: (place: { label: string; lat: number; lng: number }) => void;
  externalValue?: string;
}) {
  const placesLib = useMapsLibrary('places');
  const [input, setInput] = useState(externalValue || '');
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const sessionTokenRef = useRef<any>(null);
  const lastFetchedRef = useRef<string>('');

  // Sync external updates (e.g., from Detect GPS button) without re-opening dropdown
  useEffect(() => {
    if (typeof externalValue === 'string' && externalValue !== lastFetchedRef.current) {
      setInput(externalValue);
      lastFetchedRef.current = externalValue;
      setSuggestions([]);
      setOpen(false);
      setError('');
    }
  }, [externalValue]);

  // Close and clear dropdown suggestions when clicking outside or pressing Escape
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setSuggestions([]);
        setError('');
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setSuggestions([]);
        setError('');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    const trimmed = input.trim();
    if (!placesLib || trimmed.length < 3 || trimmed === lastFetchedRef.current) {
      if (trimmed.length < 3) setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setError('');
        const AutocompleteSessionToken = (placesLib as any).AutocompleteSessionToken;
        const AutocompleteSuggestion = (placesLib as any).AutocompleteSuggestion;
        if (!AutocompleteSuggestion?.fetchAutocompleteSuggestions) return;

        if (!sessionTokenRef.current && AutocompleteSessionToken) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        lastFetchedRef.current = trimmed;
        const { suggestions: results } =
          await AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: trimmed,
            sessionToken: sessionTokenRef.current || undefined,
            includedRegionCodes: ['in'],
          });
        setSuggestions(results || []);
        setOpen(true);
      } catch (err) {
        lastFetchedRef.current = trimmed;
        const msg = String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setError('Unable to load address suggestions right now.');
      }
    }, 320);

    return () => clearTimeout(timer);
  }, [input, placesLib]);

  const handleSelect = async (s: any) => {
    try {
      const pred = s.placePrediction;
      if (!pred) return;
      const place = pred.toPlace();
      await place.fetchFields({ fields: ['location', 'formattedAddress', 'displayName'] });
      sessionTokenRef.current = null;
      const loc = place.location;
      if (loc) {
        const label = place.formattedAddress || place.displayName || pred.text?.text || input;
        lastFetchedRef.current = label;
        setInput(label);
        setOpen(false);
        setSuggestions([]);
        onSelectPlace({
          label,
          lat: typeof loc.lat === 'function' ? loc.lat() : loc.lat,
          lng: typeof loc.lng === 'function' ? loc.lng() : loc.lng,
        });
      }
    } catch {
      setError('Could not load details for the selected place.');
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-zinc-400 absolute left-3 pointer-events-none" />
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          placeholder={placeholder}
          className="w-full pl-9 pr-8 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
        />
        {input && (
          <button
            type="button"
            aria-label="Clear address search"
            onClick={() => {
              setInput('');
              lastFetchedRef.current = '';
              setSuggestions([]);
              setOpen(false);
              setError('');
            }}
            className="absolute right-2.5 p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
      {open && suggestions.length > 0 && (
        <ul className="absolute z-40 mt-1 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg max-h-60 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800">
          {suggestions.map((s, idx) => (
            <li key={idx}>
              <button
                type="button"
                onClick={() => handleSelect(s)}
                className="w-full text-left px-3 py-2.5 text-sm text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
              >
                {s.placePrediction?.text?.text || 'Selected location'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PlaceAutocompleteInput(props: {
  placeholder?: string;
  onSelectPlace: (place: { label: string; lat: number; lng: number }) => void;
  externalValue?: string;
}) {
  if (!MAPS_KEY_AVAILABLE) {
    return (
      <input
        type="text"
        disabled
        value={props.externalValue || ''}
        placeholder="Configure VITE_GOOGLE_MAPS_API_KEY for address search"
        className="w-full px-3 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 text-zinc-500 cursor-not-allowed"
      />
    );
  }
  return <PlaceAutocompleteInner {...props} />;
}
