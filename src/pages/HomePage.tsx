import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Clock,
  LocateFixed,
  MapPin,
  Mic,
  Search,
  SlidersHorizontal,
  Star,
  User as UserIcon,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { Coupon, MenuItem, Restaurant } from '../lib/types';
import { DietMark, FoodImage, RestaurantCard, SkeletonCard } from '../components/UI';

const HERO_IMG = '/src/assets/images/hero_indian_feast_1798108474693.jpg';
const IMG_BIRYANI = '/src/assets/images/dish_dum_biryani_1798108475527.jpg';
const IMG_DOSA = '/src/assets/images/dish_south_indian_dosa_1798108476726.jpg';
const IMG_CHAAT = '/src/assets/images/dish_street_chaat_1798108476139.jpg';
const IMG_THALI = '/src/assets/images/dish_north_indian_thali_1798108475986.jpg';
const IMG_BAKERY = '/src/assets/images/dish_cafe_bakery_1798108475991.jpg';

const SEARCH_HINTS = ['"biryani"', '"dosa"', '"chaat"', '"thali"', '"cake"'];

type HeroThemeId = 'winter' | 'festive' | 'spice';

interface HeroTheme {
  id: HeroThemeId;
  label: string;
  headline: string;
  subline: string;
  bgClass: string;
  accentPillClass: string;
  cardTintClass: string;
  badgeText: string;
  dotActiveClass: string;
}

const HERO_THEMES: HeroTheme[] = [
  {
    id: 'winter',
    label: 'Winter Chill',
    headline: 'Warm Winter Cravings',
    subline: 'Fresh local meals delivered hot',
    bgClass: 'bg-gradient-to-b from-[#1E6EA6] via-[#5BA8D8] to-[#9DD4F0]',
    accentPillClass: 'bg-[#D92D4B] hover:bg-[#B91C3C] text-white',
    cardTintClass: 'bg-white/95 border-white/80 text-zinc-900',
    badgeText: 'Hot & Fresh',
    dotActiveClass: 'bg-white w-4',
  },
  {
    id: 'festive',
    label: 'Festive Feast',
    headline: 'Festive Feast Deals',
    subline: 'Celebration specials from local kitchens',
    bgClass: 'bg-gradient-to-b from-[#9A3412] via-[#D9480F] to-[#F59E0B]',
    accentPillClass: 'bg-zinc-900/85 hover:bg-zinc-900 text-white',
    cardTintClass: 'bg-white/95 border-white/80 text-zinc-900',
    badgeText: 'Special Offer',
    dotActiveClass: 'bg-white w-4',
  },
  {
    id: 'spice',
    label: 'Midnight Spice',
    headline: 'Local Favourites Tonight',
    subline: 'Curated kitchens open near you',
    bgClass: 'bg-gradient-to-b from-[#18181B] via-[#3F1D13] to-[#7C2D12]',
    accentPillClass: 'bg-[#D9480F] hover:bg-[#C2410C] text-white',
    cardTintClass: 'bg-white/95 border-white/80 text-zinc-900',
    badgeText: 'Top Picks',
    dotActiveClass: 'bg-white w-4',
  },
];

interface MobileCategory {
  id: string;
  label: string;
  image: string;
  keywords: string[];
}

const MOBILE_CATEGORIES: MobileCategory[] = [
  { id: 'all', label: 'All', image: HERO_IMG, keywords: [] },
  { id: 'biryani', label: 'Biryani', image: IMG_BIRYANI, keywords: ['biryani', 'mughlai', 'hyderabadi', 'rice'] },
  { id: 'dosa', label: 'Dosa', image: IMG_DOSA, keywords: ['dosa', 'south indian', 'idli', 'udupi'] },
  { id: 'chaat', label: 'Chaat', image: IMG_CHAAT, keywords: ['chaat', 'street', 'snacks', 'fast food'] },
  { id: 'thali', label: 'Thali', image: IMG_THALI, keywords: ['thali', 'north indian', 'punjabi', 'tiffin', 'veg'] },
  { id: 'bakery', label: 'Cakes', image: IMG_BAKERY, keywords: ['cake', 'bakery', 'cafe', 'café', 'dessert', 'sweet'] },
];

type SortMode = 'recommended' | 'fast' | 'rating' | 'distance';

interface SpeechRecognitionEventLike {
  results?: { [index: number]: { [index: number]: { transcript?: string } } };
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function HomePage() {
  const {
    navigate,
    user,
    location,
    setLocation,
    setLocationModalOpen,
    detectGpsLocation,
    favorites,
    toggleFavorite,
    addToCart,
    health,
    toast,
  } = useApp();

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [dishes, setDishes] = useState<MenuItem[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [hintIndex, setHintIndex] = useState(0);
  const [listening, setListening] = useState(false);

  // Mobile-first interactive filters
  const [vegMode, setVegMode] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [fastOnly, setFastOnly] = useState(false);
  const [offersOnly, setOffersOnly] = useState(false);
  const [topRatedOnly, setTopRatedOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('recommended');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const [heroThemeIdx, setHeroThemeIdx] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('khaoji_hero_theme');
      const found = HERO_THEMES.findIndex((t) => t.id === saved);
      return found >= 0 ? found : 0;
    } catch {
      return 0;
    }
  });

  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const activeTheme = HERO_THEMES[heroThemeIdx] || HERO_THEMES[0];

  useEffect(() => {
    const id = setInterval(() => {
      setHintIndex((i) => (i + 1) % SEARCH_HINTS.length);
    }, 2800);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiFetch<{ restaurants: Restaurant[]; popularCuisines: string[] }>(
        `/api/restaurants?lat=${location.lat}&lng=${location.lng}`
      ),
      apiFetch<{ dishes: MenuItem[] }>('/api/dishes/featured?limit=12'),
      apiFetch<{ coupons: Coupon[] }>('/api/coupons'),
    ])
      .then(([rData, dData, cData]) => {
        setRestaurants(rData.restaurants);
        setCuisines(rData.popularCuisines);
        setDishes(dData.dishes);
        setCoupons(cData.coupons);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [location.lat, location.lng]);

  const setHeroTheme = (idx: number) => {
    const next = ((idx % HERO_THEMES.length) + HERO_THEMES.length) % HERO_THEMES.length;
    setHeroThemeIdx(next);
    try {
      localStorage.setItem('khaoji_hero_theme', HERO_THEMES[next].id);
    } catch {
      // ignore storage errors
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (vegMode) params.set('isVeg', 'true');
    const qs = params.toString();
    navigate(qs ? `/search?${qs}` : '/search');
  };

  const handleVoiceSearch = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Recognition) {
      mobileSearchInputRef.current?.focus();
      toast('Type what you are craving to search.', 'info');
      return;
    }
    try {
      const rec = new Recognition();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setListening(true);
      rec.onresult = (event) => {
        const spoken = event.results?.[0]?.[0]?.transcript?.trim() || '';
        setListening(false);
        if (spoken) {
          setSearchText(spoken);
          navigate(`/search?q=${encodeURIComponent(spoken)}${vegMode ? '&isVeg=true' : ''}`);
        }
      };
      rec.onerror = () => {
        setListening(false);
        toast('Could not capture voice. Please type your search.', 'info');
      };
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
      mobileSearchInputRef.current?.focus();
    }
  };

  const isLocationUnserviceable =
    !loading && restaurants.length > 0 && restaurants.every((r) => !r.serviceable);

  const filteredRestaurants = useMemo(() => {
    const activeCat = MOBILE_CATEGORIES.find((c) => c.id === selectedCategory);
    const list = restaurants.filter((r) => {
      if (vegMode && !r.isPureVeg) return false;
      if (offersOnly && !r.offerBanner) return false;
      if (topRatedOnly && r.rating < 4.2) return false;
      if (openOnly && !r.isOpen) return false;
      if (fastOnly && r.avgPrepTimeMins > 30) return false;
      if (activeCat && activeCat.keywords.length > 0) {
        const haystack = `${r.name} ${r.category} ${r.cuisines.join(' ')}`.toLowerCase();
        if (!activeCat.keywords.some((kw) => haystack.includes(kw))) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortMode === 'fast' || fastOnly) {
      sorted.sort((a, b) => a.avgPrepTimeMins - b.avgPrepTimeMins || a.distanceKm - b.distanceKm);
    } else if (sortMode === 'rating') {
      sorted.sort((a, b) => b.rating - a.rating);
    } else if (sortMode === 'distance') {
      sorted.sort((a, b) => a.distanceKm - b.distanceKm);
    }
    return sorted;
  }, [restaurants, vegMode, offersOnly, topRatedOnly, openOnly, fastOnly, selectedCategory, sortMode]);

  const filteredDishes = useMemo(
    () => (vegMode ? dishes.filter((d) => d.isVeg) : dishes),
    [dishes, vegMode]
  );

  const recommendedRestaurants = useMemo(() => {
    const source = filteredRestaurants.length > 0 ? filteredRestaurants : [];
    return [...source].sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 8);
  }, [filteredRestaurants]);

  const activeFilterCount =
    (vegMode ? 1 : 0) +
    (fastOnly ? 1 : 0) +
    (offersOnly ? 1 : 0) +
    (topRatedOnly ? 1 : 0) +
    (openOnly ? 1 : 0) +
    (sortMode !== 'recommended' ? 1 : 0);

  const resetMobileFilters = () => {
    setVegMode(false);
    setSelectedCategory('all');
    setFastOnly(false);
    setOffersOnly(false);
    setTopRatedOnly(false);
    setOpenOnly(false);
    setSortMode('recommended');
  };

  const userInitial = user?.name?.trim()?.[0]?.toUpperCase() || '';
  const addressSubtext =
    location.formattedAddress ||
    [location.street, health?.serviceArea.city, health?.serviceArea.state].filter(Boolean).join(', ') ||
    'Tap to choose delivery address';

  const topCoupon = coupons[0];

  return (
    <>
      {/* ================================================================= */}
      {/* MOBILE-FIRST APP LAYOUT (< md)                                    */}
      {/* ================================================================= */}
      <div className="md:hidden bg-[#FAFAFA] dark:bg-[#0D0E11] min-h-screen">
        {/* Top Seamless Hero + Location + Search + Promo Banner */}
        <section className={`${activeTheme.bgClass} pt-3 pb-4 px-3.5 text-white relative overflow-hidden transition-colors duration-300`}>
          {/* Subtle atmospheric highlights */}
          <div className="pointer-events-none absolute -top-12 -right-10 w-44 h-44 rounded-full bg-white/15 blur-2xl" />
          <div className="pointer-events-none absolute top-24 -left-12 w-36 h-36 rounded-full bg-white/10 blur-2xl" />

          {/* Row 1: Location + Offers + Avatar */}
          <div className="relative z-10 flex items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setLocationModalOpen(true)}
              className="flex-1 min-w-0 flex items-start gap-1.5 text-left py-1 active:opacity-80"
            >
              <MapPin className="w-5 h-5 text-white shrink-0 mt-0.5 drop-shadow-sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-1">
                  <span className="font-display font-bold text-[17px] leading-tight truncate drop-shadow-sm">
                    {location.label}
                  </span>
                  <ChevronDown className="w-4 h-4 shrink-0 text-white/90" />
                </div>
                <p className="text-[11.5px] text-white/85 truncate leading-snug max-w-[230px]">
                  {addressSubtext}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigate('/offers')}
                aria-label="Offers and wallet"
                className="w-10 h-10 rounded-full bg-black/25 border border-white/25 backdrop-blur-md flex items-center justify-center text-white active:scale-95 transition-transform"
              >
                <Wallet className="w-4.5 h-4.5" />
              </button>
              <button
                type="button"
                onClick={() => navigate(user ? '/profile' : '/login')}
                aria-label={user ? 'Open profile' : 'Sign in'}
                className="w-10 h-10 rounded-full bg-[#FEF3C7] border-2 border-white/70 text-[#92400E] font-display font-bold text-base flex items-center justify-center shadow-sm active:scale-95 transition-transform"
              >
                {userInitial ? userInitial : <UserIcon className="w-4.5 h-4.5" />}
              </button>
            </div>
          </div>

          {/* Row 2: Search Pill + Mic + VEG MODE Switch */}
          <div className="relative z-10 mt-3 flex items-center gap-2">
            <form onSubmit={handleSearch} className="flex-1 min-w-0">
              <div className="relative flex items-center h-12 rounded-2xl bg-[#1F3A4A]/70 dark:bg-black/45 border border-white/20 backdrop-blur-md shadow-inner">
                <Search className="w-4.5 h-4.5 text-white/85 ml-3.5 shrink-0 pointer-events-none" />
                <input
                  ref={mobileSearchInputRef}
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={`Search ${SEARCH_HINTS[hintIndex]}`}
                  className="w-full h-full bg-transparent pl-2.5 pr-3 text-sm text-white placeholder:text-white/75 focus:outline-none"
                />
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText('')}
                    aria-label="Clear search"
                    className="p-2 mr-1 text-white/80 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </form>

            <button
              type="button"
              onClick={handleVoiceSearch}
              aria-label="Voice search"
              className={`w-12 h-12 rounded-full shrink-0 flex items-center justify-center border border-white/20 backdrop-blur-md transition-colors active:scale-95 ${
                listening
                  ? 'bg-[#D9480F] text-white'
                  : 'bg-[#1F3A4A]/70 dark:bg-black/45 text-white'
              }`}
            >
              <Mic className="w-4.5 h-4.5" />
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={vegMode}
              onClick={() => setVegMode((v) => !v)}
              className="flex flex-col items-center justify-center gap-0.5 shrink-0 min-w-[44px] py-0.5 active:scale-95 transition-transform"
            >
              <span className="text-[9.5px] font-bold tracking-wider uppercase leading-none text-white drop-shadow-sm">
                Veg
              </span>
              <span className="text-[8.5px] font-semibold tracking-wider uppercase leading-none text-white/90">
                Mode
              </span>
              <span
                className={`mt-0.5 w-10 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                  vegMode ? 'bg-emerald-500 justify-end' : 'bg-white/90 justify-start'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full shadow-sm transition-transform ${
                    vegMode ? 'bg-white' : 'bg-zinc-600'
                  }`}
                />
              </span>
            </button>
          </div>

          {/* Row 3: Banner Heading + Theme Switcher */}
          <div className="relative z-10 mt-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display font-bold text-[22px] leading-tight tracking-tight text-white drop-shadow-sm truncate">
                {activeTheme.headline}
              </h1>
              <p className="text-[11.5px] text-white/90 truncate">{activeTheme.subline}</p>
            </div>
            <button
              type="button"
              onClick={() => setHeroTheme(heroThemeIdx + 1)}
              className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-0.5 shadow-sm shrink-0 whitespace-nowrap active:scale-95 transition-transform ${activeTheme.accentPillClass}`}
            >
              <span>Change Theme</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Row 4: 3 Compact Promo Highlight Cards */}
          <div className="relative z-10 mt-3.5 grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('bakery');
                setOffersOnly(false);
              }}
              className={`rounded-2xl p-2 border shadow-md flex flex-col items-center text-center active:scale-[0.97] transition-transform ${activeTheme.cardTintClass}`}
            >
              <div className="w-full aspect-square rounded-xl overflow-hidden bg-amber-50">
                <img
                  src={IMG_BAKERY}
                  alt="Cakes and desserts"
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="mt-1.5 text-[10.5px] font-bold leading-tight text-zinc-900 line-clamp-2">
                Cakes & Desserts
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/offers')}
              className={`rounded-2xl p-2 border shadow-md flex flex-col items-center text-center active:scale-[0.97] transition-transform ${activeTheme.cardTintClass}`}
            >
              <div className="w-full aspect-square rounded-xl bg-gradient-to-br from-teal-500 via-cyan-600 to-sky-700 flex flex-col items-center justify-center text-white relative overflow-hidden">
                <span className="font-display font-bold text-3xl leading-none drop-shadow">₹</span>
                <span className="text-[9px] font-semibold mt-1 opacity-90 px-1 truncate max-w-full">
                  {topCoupon?.code || 'SAVE NOW'}
                </span>
              </div>
              <span className="mt-1.5 text-[10.5px] font-bold leading-tight text-zinc-900 line-clamp-2">
                {topCoupon ? topCoupon.title : 'Min ₹100 Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedCategory('thali');
                setOffersOnly(false);
              }}
              className={`rounded-2xl p-2 border shadow-md flex flex-col items-center text-center active:scale-[0.97] transition-transform ${activeTheme.cardTintClass}`}
            >
              <div className="w-full aspect-square rounded-xl overflow-hidden bg-orange-50">
                <img
                  src={IMG_THALI}
                  alt="Combos and thalis"
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="mt-1.5 text-[10.5px] font-bold leading-tight text-zinc-900 line-clamp-2">
                Combos & Thalis
              </span>
            </button>
          </div>

          {/* Row 5: Banner Dots */}
          <div className="relative z-10 mt-3 flex items-center justify-center gap-1.5">
            {HERO_THEMES.map((t, idx) => (
              <button
                key={t.id}
                type="button"
                aria-label={`Switch banner to ${t.label}`}
                onClick={() => setHeroTheme(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === heroThemeIdx ? activeTheme.dotActiveClass : 'w-1.5 bg-white/50'
                }`}
              />
            ))}
          </div>
        </section>

        {/* Unserviceable Location Notice */}
        {isLocationUnserviceable && (
          <div className="mx-3.5 mt-3 p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100 flex items-center justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs leading-snug">
                {location.label} is outside our current delivery zone.
              </p>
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
              className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#D9480F] rounded-lg whitespace-nowrap shrink-0"
            >
              Switch
            </button>
          </div>
        )}

        {/* Horizontal Category Strip with Pinned Offers Tile */}
        <section className="pt-3.5 px-3.5 flex items-stretch gap-3 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => navigate('/offers')}
            className="w-[74px] shrink-0 rounded-2xl overflow-hidden bg-gradient-to-b from-[#1E3A5F] to-[#0F172A] border border-zinc-200 dark:border-white/10 p-2 flex flex-col items-center justify-between text-center shadow-sm active:scale-95 transition-transform"
          >
            <div className="bg-[#DC2626] text-white text-[9px] font-bold uppercase leading-tight px-1.5 py-1 rounded-md w-full">
              Best Offers
            </div>
            <div className="text-[10px] font-semibold text-amber-300 leading-tight mt-1">
              {coupons.length > 0 ? `${coupons.length} live` : 'Top deals'}
            </div>
            <span className="text-[10px] font-medium text-white/90 inline-flex items-center gap-0.5 mt-1">
              Explore <ChevronRight className="w-3 h-3" />
            </span>
          </button>

          {MOBILE_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className="flex flex-col items-center justify-between shrink-0 w-[68px] pb-1.5 relative active:scale-95 transition-transform"
              >
                <div
                  className={`w-[58px] h-[58px] rounded-full overflow-hidden border-2 transition-colors bg-zinc-200 dark:bg-zinc-800 ${
                    active ? 'border-[#D9480F]' : 'border-transparent'
                  }`}
                >
                  <img
                    src={cat.image}
                    alt={cat.label}
                    className="w-full h-full object-cover"
                  />
                </div>
                <span
                  className={`mt-1.5 text-[11.5px] leading-tight whitespace-nowrap ${
                    active
                      ? 'font-bold text-zinc-900 dark:text-white'
                      : 'font-medium text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {cat.label}
                </span>
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-[2.5px] rounded-full bg-[#D9480F]" />
                )}
              </button>
            );
          })}
        </section>

        {/* Horizontal Filter Chips Row */}
        <section className="mt-3 px-3.5 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border shrink-0 whitespace-nowrap transition-colors ${
              activeFilterCount > 0
                ? 'bg-[#D9480F] text-white border-[#D9480F]'
                : 'bg-white dark:bg-[#191B20] text-zinc-800 dark:text-zinc-100 border-zinc-200 dark:border-white/10'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setFastOnly((v) => !v)}
            className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 border shrink-0 whitespace-nowrap transition-colors ${
              fastOnly
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-[#191B20] text-zinc-800 dark:text-zinc-100 border-zinc-200 dark:border-white/10'
            }`}
          >
            <Zap className={`w-3.5 h-3.5 ${fastOnly ? 'text-white' : 'text-emerald-500'}`} />
            <span>Near & Fast</span>
          </button>

          <button
            type="button"
            onClick={() => setTopRatedOnly((v) => !v)}
            className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 border shrink-0 whitespace-nowrap transition-colors ${
              topRatedOnly
                ? 'bg-[#D9480F] text-white border-[#D9480F]'
                : 'bg-white dark:bg-[#191B20] text-zinc-800 dark:text-zinc-100 border-zinc-200 dark:border-white/10'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${topRatedOnly ? 'text-white fill-white' : 'text-amber-500'}`} />
            <span>Top Rated</span>
          </button>

          <button
            type="button"
            onClick={() => setOffersOnly((v) => !v)}
            className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 border shrink-0 whitespace-nowrap transition-colors ${
              offersOnly
                ? 'bg-[#D9480F] text-white border-[#D9480F]'
                : 'bg-white dark:bg-[#191B20] text-zinc-800 dark:text-zinc-100 border-zinc-200 dark:border-white/10'
            }`}
          >
            <span>Offers</span>
          </button>

          <button
            type="button"
            onClick={() => setVegMode((v) => !v)}
            className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 border shrink-0 whitespace-nowrap transition-colors ${
              vegMode
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-[#191B20] text-zinc-800 dark:text-zinc-100 border-zinc-200 dark:border-white/10'
            }`}
          >
            <span>Pure Veg</span>
          </button>
        </section>

        {/* Recommended For You Horizontal Carousel */}
        <section className="mt-5 space-y-3">
          <div className="px-3.5 flex items-center justify-between">
            <h2 className="text-[12px] font-semibold tracking-[0.12em] uppercase text-zinc-500 dark:text-zinc-400">
              Recommended for you
            </h2>
            {(selectedCategory !== 'all' || activeFilterCount > 0) && (
              <button
                type="button"
                onClick={resetMobileFilters}
                className="text-xs font-semibold text-[#D9480F]"
              >
                Clear
              </button>
            )}
          </div>

          {loading ? (
            <div className="px-3.5 flex gap-3 overflow-x-auto no-scrollbar">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="w-[152px] shrink-0 animate-pulse space-y-2">
                  <div className="w-full h-[132px] rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
                  <div className="h-3.5 w-3/4 rounded bg-zinc-200 dark:bg-zinc-800" />
                  <div className="h-3 w-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
                </div>
              ))}
            </div>
          ) : recommendedRestaurants.length === 0 ? (
            <div className="mx-3.5 p-5 rounded-2xl bg-white dark:bg-[#16181D] border border-zinc-200 dark:border-zinc-800 text-center space-y-2.5">
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                No kitchens match your filters
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Try clearing Veg Mode or selecting another food category.
              </p>
              <button
                type="button"
                onClick={resetMobileFilters}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-xl"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="px-3.5 flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-1">
              {recommendedRestaurants.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => navigate(`/restaurants/${r.slug}`)}
                  className="w-[152px] shrink-0 snap-start text-left group active:scale-[0.98] transition-transform"
                >
                  <div className="relative w-full h-[130px] rounded-2xl overflow-hidden bg-zinc-200 dark:bg-zinc-800">
                    <FoodImage
                      src={r.coverImage}
                      alt={r.name}
                      aspect="h-full w-full"
                      className={!r.isOpen ? 'grayscale opacity-75 h-full w-full' : 'h-full w-full'}
                    />
                    <div className="absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-black/65 to-transparent pointer-events-none" />
                    <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/70 to-transparent pointer-events-none" />
                    {r.offerBanner && (
                      <span className="absolute top-2 left-2 right-2 px-1.5 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-white text-[10px] font-bold truncate">
                        {r.offerBanner}
                      </span>
                    )}
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[#167A45] text-white text-[10.5px] font-bold font-mono tabular-nums">
                      <Star className="w-2.5 h-2.5 fill-white" />
                      {r.rating > 0 ? r.rating.toFixed(1) : 'New'}
                    </span>
                  </div>
                  <p className="mt-2 font-display font-semibold text-[14px] text-zinc-900 dark:text-white leading-tight truncate">
                    {r.name}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1 font-medium tabular-nums">
                    {r.isOpen ? (
                      <>
                        {r.avgPrepTimeMins <= 25 ? (
                          <Zap className="w-3 h-3 text-emerald-500 fill-emerald-500 shrink-0" />
                        ) : (
                          <Clock className="w-3 h-3 text-zinc-400 shrink-0" />
                        )}
                        <span>
                          {Math.max(10, r.avgPrepTimeMins - 5)}–{r.avgPrepTimeMins} mins
                        </span>
                      </>
                    ) : (
                      <span>Currently closed</span>
                    )}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Popular Dishes Quick-Add Row */}
        {filteredDishes.length > 0 && (
          <section className="mt-6 space-y-3">
            <div className="px-3.5 flex items-center justify-between">
              <h2 className="text-[12px] font-semibold tracking-[0.12em] uppercase text-zinc-500 dark:text-zinc-400">
                Popular dishes
              </h2>
              <button
                type="button"
                onClick={() => navigate('/search')}
                className="text-xs font-semibold text-[#D9480F]"
              >
                See all
              </button>
            </div>
            <div className="px-3.5 flex gap-3 overflow-x-auto no-scrollbar pb-1">
              {filteredDishes.slice(0, 8).map((dish) => {
                const effectivePrice = dish.discountedPrice ?? dish.price;
                return (
                  <div
                    key={dish.id}
                    className="w-[236px] shrink-0 p-3 rounded-2xl bg-white dark:bg-[#16181D] border border-zinc-200 dark:border-zinc-800 flex gap-3 items-center"
                  >
                    <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0">
                      <FoodImage src={dish.imageUrl} alt={dish.name} aspect="aspect-square" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <DietMark isVeg={dish.isVeg} />
                        <span className="text-[10.5px] text-zinc-500 dark:text-zinc-400 truncate">
                          {dish.restaurantName}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {dish.name}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <span className="text-xs font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100">
                          {formatINR(effectivePrice)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            addToCart({
                              restaurantId: dish.restaurantId,
                              foodItemId: dish.id,
                              quantity: 1,
                              selectedCustomizations: [],
                              specialInstructions: '',
                            })
                          }
                          className="px-2.5 py-1 text-[11px] font-bold text-[#D9480F] border border-[#D9480F]/50 rounded-lg active:bg-[#D9480F] active:text-white transition-colors"
                        >
                          ADD
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Full Kitchens Feed */}
        <section className="mt-6 px-3.5 pb-6 space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-semibold tracking-[0.12em] uppercase text-zinc-500 dark:text-zinc-400">
              All kitchens near you
            </h2>
            <button
              type="button"
              onClick={() => navigate('/restaurants')}
              className="text-xs font-semibold text-[#D9480F]"
            >
              Map view
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4">
            {loading
              ? Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)
              : filteredRestaurants.map((r) => (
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
        </section>

        {/* Mobile Filter Bottom Sheet */}
        {filterSheetOpen && (
          <div
            className="fixed inset-0 z-[70] flex items-end bg-black/60 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-label="Filter kitchens"
          >
            <div className="w-full rounded-t-3xl bg-white dark:bg-[#16181D] border-t border-zinc-200 dark:border-zinc-800 p-5 pb-7 space-y-5 shadow-2xl">
              <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto -mt-1" />
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
                  Filters & Sort
                </h3>
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(false)}
                  aria-label="Close filters"
                  className="p-2 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Sort by</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['recommended', 'Recommended'],
                      ['fast', 'Fastest Delivery'],
                      ['rating', 'Highest Rated'],
                      ['distance', 'Nearest First'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSortMode(val)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                        sortMode === val
                          ? 'bg-[#D9480F]/10 border-[#D9480F] text-[#D9480F]'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Preferences</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: 'Pure Veg', active: vegMode, toggle: () => setVegMode((v) => !v) },
                    { label: 'Under 30 mins', active: fastOnly, toggle: () => setFastOnly((v) => !v) },
                    { label: 'Rating 4.2+', active: topRatedOnly, toggle: () => setTopRatedOnly((v) => !v) },
                    { label: 'With Offers', active: offersOnly, toggle: () => setOffersOnly((v) => !v) },
                    { label: 'Open Now', active: openOnly, toggle: () => setOpenOnly((v) => !v) },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={opt.toggle}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        opt.active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={resetMobileFilters}
                  className="px-4 py-3 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300"
                >
                  Clear all
                </button>
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(false)}
                  className="flex-1 py-3 text-sm font-semibold rounded-xl bg-[#D9480F] hover:bg-[#C2410C] text-white"
                >
                  Show {filteredRestaurants.length} kitchens
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* DESKTOP LAYOUT (md+)                                              */}
      {/* ================================================================= */}
      <div className="hidden md:block max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-16">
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
                  All kitchens are currently outside the delivery radius from {location.label}. We currently deliver in {health?.serviceArea.city || 'Anupgarh'}.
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

        {/* 1. Split Hero with Balanced 2-Column Geometry */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-[#D9480F] tracking-wide">
              {health?.serviceArea.city || 'Your Hometown'} ·{' '}
              {health?.serviceArea.state || 'India'}
            </p>
            <h1
              className="mt-3 font-display font-bold text-zinc-900 dark:text-white tracking-tight leading-[1.08]"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)', textWrap: 'balance' }}
            >
              Fresh meals from local kitchens, delivered warm.
            </h1>
            <p className="mt-4 text-base text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-xl">
              Discover neighbourhood restaurants, tiffin rooms, street food, and cafés serving your
              area. Built for fast ordering with transparent pricing in INR.
            </p>

            <form onSubmit={handleSearch} className="mt-8 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search biryani, dosa, chaat, or kitchens..."
                  className="w-full pl-10 pr-4 py-3 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
                />
              </div>
              <button
                type="submit"
                className="px-6 py-3 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Find food
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-zinc-600 dark:text-zinc-400">
              <button
                type="button"
                onClick={detectGpsLocation}
                className="inline-flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200 hover:text-[#D9480F] transition-colors"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                Use GPS location
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => navigate('/restaurants?pureVeg=true')}
                className="hover:text-[#D9480F] transition-colors"
              >
                Pure Veg kitchens
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => navigate('/restaurants?hasOffer=true')}
                className="hover:text-[#D9480F] transition-colors"
              >
                Active discounts
              </button>
            </div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="lg:col-span-6 relative rounded-2xl overflow-hidden bg-zinc-200 dark:bg-zinc-800 min-h-[280px]"
          >
            <img
              src={HERO_IMG}
              alt="Contemporary Indian meal spread with saffron biryani, curry, and garlic naan"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover lg:h-full"
            />
            <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none" />
            <div className="absolute left-5 bottom-4 right-5 flex items-end justify-between gap-4 text-white">
              <div>
                <p className="text-xs text-white/80">Featured offer</p>
                <p className="text-sm font-semibold">
                  {coupons[0] ? `${coupons[0].title} · Code ${coupons[0].code}` : 'Free delivery above ₹499'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/offers')}
                className="text-xs font-medium underline underline-offset-4 shrink-0 hover:text-white/80"
              >
                View offers
              </button>
            </div>
          </motion.div>
        </section>

        {/* 2. Cuisine Quick Filter Strip */}
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <h2 className="font-display text-2xl font-semibold text-zinc-900 dark:text-white">
              Browse by cuisine
            </h2>
            <button
              type="button"
              onClick={() => navigate('/restaurants')}
              className="inline-flex items-center gap-1 text-sm font-medium text-[#D9480F] hover:underline whitespace-nowrap shrink-0"
            >
              All kitchens <ArrowRight className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {cuisines.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => navigate(`/restaurants?cuisine=${encodeURIComponent(c)}`)}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:border-[#D9480F] hover:text-[#D9480F] transition-colors whitespace-nowrap shrink-0"
              >
                {c}
              </button>
            ))}
          </div>
        </section>

        {/* 3. Featured Local Kitchens Grid (uniform 3-column desktop) */}
        <section className="space-y-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-zinc-900 dark:text-white">
                Kitchens near you
              </h2>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                Fresh meals from neighbourhood restaurants and tiffin rooms.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/restaurants')}
              className="text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:text-[#D9480F] whitespace-nowrap shrink-0"
            >
              See map & filters
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {loading
              ? Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)
              : restaurants.map((r) => (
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
        </section>

        {/* 4. Popular Dishes Strip */}
        <section className="space-y-6">
          <h2 className="font-display text-2xl font-semibold text-zinc-900 dark:text-white">
            Popular dishes right now
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {dishes.slice(0, 6).map((dish) => {
              const effectivePrice = dish.discountedPrice ?? dish.price;
              return (
                <div
                  key={dish.id}
                  className="flex gap-4 p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <div className="w-24 h-24 shrink-0 rounded-lg overflow-hidden">
                    <FoodImage src={dish.imageUrl} alt={dish.name} aspect="aspect-square" />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col">
                    <div className="flex items-center gap-2">
                      <DietMark isVeg={dish.isVeg} />
                      <button
                        type="button"
                        onClick={() =>
                          dish.restaurantSlug && navigate(`/restaurants/${dish.restaurantSlug}`)
                        }
                        className="text-xs text-zinc-500 dark:text-zinc-400 truncate hover:text-[#D9480F]"
                      >
                        {dish.restaurantName}
                      </button>
                    </div>
                    <h3 className="mt-1 font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 line-clamp-1">
                      {dish.name}
                    </h3>
                    <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                      <div className="font-mono tabular-nums text-sm font-semibold">
                        {formatINR(effectivePrice)}
                        {dish.discountedPrice && (
                          <span className="ml-1.5 text-xs text-zinc-400 line-through font-normal">
                            {formatINR(dish.price)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          addToCart({
                            restaurantId: dish.restaurantId,
                            foodItemId: dish.id,
                            quantity: 1,
                            selectedCustomizations: [],
                            specialInstructions: '',
                          })
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-[#D9480F] border border-[#D9480F]/40 rounded-lg hover:bg-[#D9480F] hover:text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </>
  );
}
