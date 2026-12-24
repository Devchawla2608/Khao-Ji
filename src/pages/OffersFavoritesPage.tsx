import React, { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { Coupon, Restaurant } from '../lib/types';
import { RestaurantCard } from '../components/UI';

export function OffersPage() {
  const { applyCoupon, cart, navigate, toast } = useApp();
  const [coupons, setCoupons] = useState<Coupon[]>([]);

  useEffect(() => {
    apiFetch<{ coupons: Coupon[] }>('/api/coupons')
      .then((d) => setCoupons(d.coupons))
      .catch(() => {});
  }, []);

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast(`Copied ${code}`, 'success');
    } catch {
      toast(`Coupon code: ${code}`, 'info');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold">Offers & coupons</h1>
        <p className="mt-1 text-sm text-zinc-500">
          All discounts are validated server-side against your cart subtotal.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {coupons.map((c) => (
          <div
            key={c.id}
            className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between gap-4"
          >
            <div>
              <p className="font-mono text-sm font-semibold text-[#D9480F]">{c.code}</p>
              <h2 className="mt-1 font-display text-xl font-semibold">{c.title}</h2>
              <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">{c.description}</p>
              <p className="mt-3 text-xs text-zinc-500 font-mono tabular-nums">
                Min order {formatINR(c.minOrderAmount)}
                {c.maxDiscountAmount > 0 && ` · Max discount ${formatINR(c.maxDiscountAmount)}`}
                {c.firstOrderOnly && ' · First order only'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => copyCode(c.code)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy code
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (cart.items.length === 0) {
                    await copyCode(c.code);
                    navigate('/restaurants');
                    return;
                  }
                  await applyCoupon(c.code);
                  navigate('/checkout');
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
              >
                {cart.items.length > 0 ? 'Apply to cart' : 'Browse kitchens'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function FavoritesPage() {
  const { user, favorites, toggleFavorite, navigate } = useApp();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);

  useEffect(() => {
    apiFetch<{ restaurants: Restaurant[] }>('/api/restaurants')
      .then((d) => setRestaurants(d.restaurants))
      .catch(() => {});
  }, []);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold">Saved kitchens</h1>
        <p className="text-sm text-zinc-500">Sign in to keep track of your favorite places.</p>
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="px-6 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
        >
          Sign in
        </button>
      </div>
    );
  }

  const savedList = restaurants.filter((r) => favorites.restaurants.includes(r.id));

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <h1 className="font-display text-3xl font-bold">Saved kitchens</h1>
      {savedList.length === 0 ? (
        <div className="py-16 text-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
          <p className="text-sm text-zinc-500">You haven’t saved any kitchens yet.</p>
          <button
            type="button"
            onClick={() => navigate('/restaurants')}
            className="px-5 py-2 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
          >
            Explore kitchens
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {savedList.map((r) => (
            <RestaurantCard
              key={r.id}
              restaurant={r}
              isFavorite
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
