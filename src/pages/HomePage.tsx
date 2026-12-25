import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, LocateFixed, Search } from 'lucide-react';
import { motion } from 'framer-motion';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { Coupon, MenuItem, Restaurant } from '../lib/types';
import { DietMark, FoodImage, RestaurantCard, SkeletonCard } from '../components/UI';

const HERO_IMG = '/src/assets/images/hero_indian_feast_1798108474693.jpg';

export function HomePage() {
  const { navigate, location, setLocation, detectGpsLocation, favorites, toggleFavorite, addToCart, health } =
    useApp();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [dishes, setDishes] = useState<MenuItem[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiFetch<{ restaurants: Restaurant[]; popularCuisines: string[] }>(
        `/api/restaurants?lat=${location.lat}&lng=${location.lng}`
      ),
      apiFetch<{ dishes: MenuItem[] }>('/api/dishes/featured?limit=6'),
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

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  };

  const isLocationUnserviceable =
    !loading && restaurants.length > 0 && restaurants.every((r) => !r.serviceable);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-16">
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
              Clearly labelled demo listings until local partners are onboarded via Admin.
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
          {dishes.map((dish) => {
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
  );
}
