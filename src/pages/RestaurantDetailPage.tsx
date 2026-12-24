import React, { useEffect, useState } from 'react';
import { ArrowLeft, Clock, Heart, MapPin, Plus, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatDateIST, formatINR } from '../lib/api';
import type { Coupon, CustomizationGroup, MenuItem, Restaurant, Review } from '../lib/types';
import { DietMark, FoodImage } from '../components/UI';
import { RestaurantDiscoveryMap } from '../components/GoogleMapView';

interface DetailPayload {
  restaurant: Restaurant;
  categories: string[];
  items: MenuItem[];
  reviews: Review[];
  coupons: Coupon[];
}

export function RestaurantDetailPage({ slug }: { slug: string }) {
  const { navigate, location, favorites, toggleFavorite, addToCart } = useApp();
  const [data, setData] = useState<DetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [customizing, setCustomizing] = useState<MenuItem | null>(null);

  // Customization selection state
  const [selectedOpts, setSelectedOpts] = useState<Record<string, string[]>>({});
  const [instructions, setInstructions] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    apiFetch<DetailPayload>(
      `/api/restaurants/${encodeURIComponent(slug)}?lat=${location.lat}&lng=${location.lng}`
    )
      .then((res) => setData(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load kitchen'))
      .finally(() => setLoading(false));
  }, [slug, location.lat, location.lng]);

  const openItemAdd = (item: MenuItem) => {
    if (item.customizations.length === 0) {
      addToCart({
        restaurantId: item.restaurantId,
        foodItemId: item.id,
        quantity: 1,
        selectedCustomizations: [],
        specialInstructions: '',
      });
      return;
    }
    const defaults: Record<string, string[]> = {};
    for (const g of item.customizations) {
      if (g.isRequired && g.type === 'SINGLE' && g.options[0]) {
        defaults[g.name] = [g.options[0].label];
      } else {
        defaults[g.name] = [];
      }
    }
    setSelectedOpts(defaults);
    setInstructions('');
    setCustomizing(item);
  };

  const toggleOption = (group: CustomizationGroup, label: string) => {
    setSelectedOpts((prev) => {
      const current = prev[group.name] || [];
      if (group.type === 'SINGLE') {
        return { ...prev, [group.name]: [label] };
      }
      if (current.includes(label)) {
        return { ...prev, [group.name]: current.filter((x) => x !== label) };
      }
      if (current.length >= group.maxSelect) return prev;
      return { ...prev, [group.name]: [...current, label] };
    });
  };

  const confirmCustomize = async () => {
    if (!customizing) return;
    const chosen: { groupName: string; label: string; priceDelta: number }[] = [];
    for (const group of customizing.customizations) {
      const labels = selectedOpts[group.name] || [];
      for (const lbl of labels) {
        const opt = group.options.find((o) => o.label === lbl);
        if (opt) chosen.push({ groupName: group.name, label: opt.label, priceDelta: opt.priceDelta });
      }
    }
    const ok = await addToCart({
      restaurantId: customizing.restaurantId,
      foodItemId: customizing.id,
      quantity: 1,
      selectedCustomizations: chosen,
      specialInstructions: instructions.trim(),
    });
    if (ok) setCustomizing(null);
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 animate-pulse space-y-6">
        <div className="h-64 rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
        <div className="h-6 w-1/3 bg-zinc-200 dark:bg-zinc-800 rounded" />
        <div className="h-4 w-2/3 bg-zinc-200 dark:bg-zinc-800 rounded" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <p className="font-display text-xl font-semibold">Kitchen not found</p>
        <p className="text-sm text-zinc-500 mt-2">{error || 'This listing may have moved.'}</p>
        <button
          type="button"
          onClick={() => navigate('/restaurants')}
          className="mt-6 px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
        >
          Browse kitchens
        </button>
      </div>
    );
  }

  const { restaurant, categories, items, reviews, coupons } = data;
  const isFav = favorites.restaurants.includes(restaurant.id);
  const filteredItems = items.filter(
    (it) =>
      (activeCategory === 'All' || it.categoryName === activeCategory) &&
      (!vegOnly || it.isVeg)
  );

  const customTotal = customizing
    ? (customizing.discountedPrice ?? customizing.price) +
      customizing.customizations.reduce((sum, g) => {
        const picked = selectedOpts[g.name] || [];
        return (
          sum +
          picked.reduce((s, lbl) => s + (g.options.find((o) => o.label === lbl)?.priceDelta || 0), 0)
        );
      }, 0)
    : 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
      <button
        type="button"
        onClick={() => navigate('/restaurants')}
        className="inline-flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to kitchens
      </button>

      {/* Hero Info */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-5 rounded-2xl overflow-hidden bg-zinc-200 dark:bg-zinc-800">
          <FoodImage src={restaurant.coverImage} alt={restaurant.name} aspect="aspect-[4/3] lg:h-full" />
        </div>

        <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {restaurant.isDemo ? 'Demo kitchen listing · ' : ''}
                  {restaurant.category} · {restaurant.isPureVeg ? 'Pure Veg' : 'Veg & Non-veg'}
                </p>
                <h1 className="mt-1 font-display text-3xl font-bold text-zinc-900 dark:text-white">
                  {restaurant.name}
                </h1>
              </div>
              <button
                type="button"
                onClick={() => toggleFavorite('RESTAURANT', restaurant.id)}
                aria-label="Toggle favorite kitchen"
                className="p-2.5 rounded-full border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <Heart
                  className={`w-5 h-5 ${isFav ? 'fill-[#D9480F] text-[#D9480F]' : ''}`}
                />
              </button>
            </div>

            <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {restaurant.description}
            </p>

            <p className="mt-3 text-sm text-zinc-700 dark:text-zinc-300 font-medium">
              {restaurant.cuisines.join(' · ')}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-zinc-200 dark:border-zinc-800 text-sm">
            <div>
              <p className="text-xs text-zinc-500">Rating</p>
              <p className="font-mono tabular-nums font-semibold">
                {restaurant.rating > 0 ? `${restaurant.rating.toFixed(1)} ★` : 'New'}
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Delivery time</p>
              <p className="font-mono tabular-nums font-semibold">
                {restaurant.isOpen ? `${restaurant.avgPrepTimeMins} min` : 'Closed'}
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Min order</p>
              <p className="font-mono tabular-nums font-semibold">
                {formatINR(restaurant.minOrderAmount)}
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Distance</p>
              <p className="font-mono tabular-nums font-semibold">
                {restaurant.distanceKm.toFixed(1)} km
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-600 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#D9480F]" />
              {restaurant.address.line1}, {restaurant.address.city}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              {restaurant.operatingHours}
            </span>
            {!restaurant.serviceable && (
              <span className="text-red-700 dark:text-red-400 font-medium">
                Outside delivery zone ({restaurant.deliveryRadiusKm} km max)
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Available Offers */}
      {coupons.length > 0 && (
        <section className="flex gap-3 overflow-x-auto pb-1">
          {coupons.slice(0, 3).map((c) => (
            <div
              key={c.id}
              className="min-w-[240px] p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shrink-0"
            >
              <p className="font-mono text-xs font-semibold text-[#D9480F]">{c.code}</p>
              <p className="mt-1 text-sm font-medium text-zinc-900 dark:text-white">{c.title}</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                Min order {formatINR(c.minOrderAmount)}
              </p>
            </div>
          ))}
        </section>
      )}

      {/* Menu Category Filter */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
          <div className="flex items-center gap-2 overflow-x-auto">
            {['All', ...categories].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-3.5 py-1.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  activeCategory === cat
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              vegOnly
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            Veg only
          </button>
        </div>

        {/* Menu Items List */}
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
          {filteredItems.map((item) => {
            const effectivePrice = item.discountedPrice ?? item.price;
            return (
              <div
                key={item.id}
                className="p-5 flex flex-col sm:flex-row gap-5 items-start sm:items-center justify-between"
              >
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <DietMark isVeg={item.isVeg} showLabel />
                    {item.isBestseller && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#D9480F]">Bestseller</span>
                      </>
                    )}
                    {item.spiceLevel !== 'None' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.spiceLevel}</span>
                      </>
                    )}
                  </div>
                  <h3 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
                    {item.name}
                  </h3>
                  <p className="font-mono tabular-nums text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {formatINR(effectivePrice)}
                    {item.discountedPrice && (
                      <span className="ml-2 text-xs font-normal text-zinc-400 line-through">
                        {formatINR(item.price)}
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="flex sm:flex-col items-center gap-3 shrink-0 w-full sm:w-32">
                  <div className="w-24 sm:w-32 rounded-lg overflow-hidden">
                    <FoodImage src={item.imageUrl} alt={item.name} aspect="aspect-[4/3]" />
                  </div>
                  <button
                    type="button"
                    disabled={!restaurant.isOpen || !item.isAvailable}
                    onClick={() => openItemAdd(item)}
                    className="ml-auto sm:ml-0 sm:w-full inline-flex items-center justify-center gap-1 px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:bg-zinc-300 dark:disabled:bg-zinc-700 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {item.customizations.length > 0 ? 'Customize' : 'Add'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Location Map & Reviews */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-6 space-y-3">
          <h2 className="font-display text-xl font-semibold">Location</h2>
          <RestaurantDiscoveryMap
            center={{ lat: restaurant.location.coordinates[1], lng: restaurant.location.coordinates[0] }}
            restaurants={[restaurant]}
            onSelectRestaurant={() => {}}
            heightClass="h-[280px]"
          />
        </div>

        <div className="lg:col-span-6 space-y-3">
          <h2 className="font-display text-xl font-semibold">Verified order reviews</h2>
          {reviews.length === 0 ? (
            <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm text-zinc-500">
              No verified customer reviews yet. Only customers with completed orders can post a review.
            </div>
          ) : (
            <div className="space-y-3">
              {reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900"
                >
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {rev.userName} · Verified order
                    </span>
                    <span className="font-mono tabular-nums">{formatDateIST(rev.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-sm font-mono font-semibold text-[#D9480F]">
                    {rev.restaurantRating} / 5 ★
                  </p>
                  {rev.comment && (
                    <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-300">{rev.comment}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Customization Modal */}
      {customizing && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <h3 className="font-display text-lg font-semibold">{customizing.name}</h3>
                <p className="text-xs text-zinc-500 mt-0.5">Select options & add-ons</p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizing(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {customizing.customizations.map((group) => (
                <div key={group.id} className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">{group.name}</p>
                    <p className="text-xs text-zinc-500">
                      {group.isRequired ? 'Required' : `Up to ${group.maxSelect}`}
                    </p>
                  </div>
                  <div className="space-y-2">
                    {group.options.map((opt) => {
                      const checked = (selectedOpts[group.name] || []).includes(opt.label);
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => toggleOption(group, opt.label)}
                          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-sm transition-colors ${
                            checked
                              ? 'border-[#D9480F] bg-[#D9480F]/5 text-zinc-900 dark:text-white'
                              : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <DietMark isVeg={opt.isVeg} />
                            {opt.label}
                          </span>
                          <span className="font-mono tabular-nums text-xs">
                            {opt.priceDelta > 0 ? `+${formatINR(opt.priceDelta)}` : 'Included'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div>
                <label className="block text-sm font-semibold mb-1.5">Special instructions</label>
                <textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  maxLength={250}
                  rows={2}
                  placeholder="Less spicy, no cutlery, etc."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4">
              <p className="font-mono tabular-nums font-semibold text-base">
                {formatINR(customTotal)}
              </p>
              <button
                type="button"
                onClick={confirmCustomize}
                className="px-6 py-2.5 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg transition-colors"
              >
                Add to cart
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
