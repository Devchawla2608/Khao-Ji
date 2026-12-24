import React, { useEffect, useState } from 'react';
import { Search as SearchIcon, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { MenuItem, Restaurant } from '../lib/types';
import { DietMark, FoodImage, RestaurantCard } from '../components/UI';

const RECENT_KEY = 'katora_recent_searches';

export function SearchPage() {
  const { navigate, favorites, toggleFavorite, addToCart } = useApp();
  const initialQ = new URLSearchParams(window.location.search).get('q') || '';
  const [query, setQuery] = useState(initialQ);
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [results, setResults] = useState<{
    restaurants: Restaurant[];
    dishes: MenuItem[];
    cuisines: string[];
  }>({ restaurants: [], dishes: [], cuisines: [] });
  const [loading, setLoading] = useState(false);

  const saveRecent = (term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    const next = [clean, ...recent.filter((r) => r.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      apiFetch<{ restaurants: Restaurant[]; dishes: MenuItem[]; cuisines: string[] }>(
        `/api/search?q=${encodeURIComponent(query)}`
      )
        .then((data) => {
          setResults(data);
          if (query.trim().length >= 3) saveRecent(query);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 220);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold">Search</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Search dishes, kitchens, or cuisines across your hometown.
        </p>
      </div>

      <div className="relative">
        <SearchIcon className="w-5 h-5 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Try biryani, masala dosa, papdi chaat, cold brew..."
          autoFocus
          className="w-full pl-12 pr-12 py-3.5 text-base rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-zinc-700"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Recent & Popular Searches */}
      {!query && (
        <div className="space-y-4">
          {recent.length > 0 && (
            <div>
              <p className="text-xs font-medium text-zinc-500 mb-2">Recent searches</p>
              <div className="flex flex-wrap gap-2">
                {recent.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQuery(term)}
                    className="px-3 py-1.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-[#D9480F]"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <p className="text-xs font-medium text-zinc-500 mb-2">Popular right now</p>
            <div className="flex flex-wrap gap-2">
              {['Biryani', 'Paneer', 'Dosa', 'Chaat', 'Naan', 'Cold Brew', 'Thali'].map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setQuery(term)}
                  className="px-3 py-1.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-[#D9480F]"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {loading && <p className="text-sm text-zinc-500">Searching...</p>}

      {/* Dishes */}
      {results.dishes.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-semibold">Dishes ({results.dishes.length})</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {results.dishes.map((dish) => {
              const price = dish.discountedPrice ?? dish.price;
              return (
                <div
                  key={dish.id}
                  className="flex gap-4 p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <div className="w-20 h-20 rounded-lg overflow-hidden shrink-0">
                    <FoodImage src={dish.imageUrl} alt={dish.name} aspect="aspect-square" />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col">
                    <div className="flex items-center gap-2 text-xs text-zinc-500">
                      <DietMark isVeg={dish.isVeg} />
                      <button
                        type="button"
                        onClick={() =>
                          dish.restaurantSlug && navigate(`/restaurants/${dish.restaurantSlug}`)
                        }
                        className="truncate hover:text-[#D9480F]"
                      >
                        {dish.restaurantName}
                      </button>
                    </div>
                    <p className="mt-1 font-display font-semibold text-sm truncate">{dish.name}</p>
                    <div className="mt-auto pt-2 flex items-center justify-between">
                      <span className="font-mono tabular-nums text-sm font-semibold">
                        {formatINR(price)}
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
                        className="px-3 py-1 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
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
      )}

      {/* Kitchens */}
      {results.restaurants.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-semibold">
            Kitchens ({results.restaurants.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {results.restaurants.map((r) => (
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
      )}

      {!loading && query && results.restaurants.length === 0 && results.dishes.length === 0 && (
        <div className="py-12 text-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <p className="font-display text-lg font-semibold">No results for “{query}”</p>
          <p className="text-sm text-zinc-500 mt-1">
            Try checking spelling or searching for a broader cuisine like Biryani or South Indian.
          </p>
        </div>
      )}
    </div>
  );
}
