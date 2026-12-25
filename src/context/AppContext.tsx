import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, ApiError, setAuthToken } from '../lib/api';
import type { CartState, HealthInfo, User } from '../lib/types';

interface Toast {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface LocationState {
  label: string;
  lat: number;
  lng: number;
  source: 'default' | 'gps' | 'manual';
  houseNumber?: string;
  street?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  formattedAddress?: string;
}

interface PendingCartAdd {
  restaurantId: string;
  foodItemId: string;
  quantity: number;
  selectedCustomizations: { groupName: string; label: string; priceDelta: number }[];
  specialInstructions: string;
}

interface AppContextValue {
  path: string;
  navigate: (to: string) => void;
  dark: boolean;
  toggleTheme: () => void;
  user: User | null;
  setSession: (token: string, user: User) => void;
  logout: () => void;
  refreshUser: () => Promise<void>;
  cart: CartState;
  refreshCart: (fulfillment?: 'DELIVERY' | 'TAKEAWAY') => Promise<void>;
  addToCart: (item: PendingCartAdd, replaceRestaurant?: boolean) => Promise<boolean>;
  updateCartQty: (itemKey: string, quantity: number) => Promise<void>;
  applyCoupon: (code: string) => Promise<void>;
  removeCoupon: () => Promise<void>;
  clearCart: () => Promise<void>;
  cartDrawerOpen: boolean;
  setCartDrawerOpen: (open: boolean) => void;
  locationModalOpen: boolean;
  setLocationModalOpen: (open: boolean) => void;
  pendingReplace: PendingCartAdd | null;
  confirmReplaceCart: () => Promise<void>;
  cancelReplaceCart: () => void;
  location: LocationState;
  setLocation: (loc: LocationState) => void;
  detectGpsLocation: () => Promise<LocationState | null>;
  favorites: { restaurants: string[]; dishes: string[] };
  toggleFavorite: (targetType: 'RESTAURANT' | 'DISH', targetId: string) => Promise<void>;
  health: HealthInfo | null;
  toast: (message: string, tone?: Toast['tone']) => void;
  mapsQuotaExceeded: boolean;
}

const EMPTY_CART: CartState = {
  restaurant: null,
  items: [],
  couponCode: null,
  coupon: null,
  bill: {
    subtotal: 0,
    packagingFee: 0,
    deliveryFee: 0,
    platformFee: 0,
    taxAmount: 0,
    discountAmount: 0,
    grandTotal: 0,
  },
  distanceKm: 0,
  serviceable: true,
  minOrderShortfall: 0,
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('katora_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [user, setUser] = useState<User | null>(null);
  const [cart, setCart] = useState<CartState>(EMPTY_CART);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [pendingReplace, setPendingReplace] = useState<PendingCartAdd | null>(null);
  const [favorites, setFavorites] = useState<{ restaurants: string[]; dishes: string[] }>({
    restaurants: [],
    dishes: [],
  });
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const [location, setLocation] = useState<LocationState>({
    label: 'Anupgarh',
    lat: 29.1903,
    lng: 73.2089,
    source: 'default',
  });

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('katora_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  // Listen to browser navigation
  useEffect(() => {
    const onPop = () => {
      setPath(window.location.pathname || '/');
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Listen to Google Maps quota events (Case A demo key handling)
  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const toast = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = `${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const navigate = useCallback((to: string) => {
    if (window.location.pathname !== to) {
      window.history.pushState({}, '', to);
    }
    setPath(to);
    setCartDrawerOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const refreshCart = useCallback(
    async (fulfillment: 'DELIVERY' | 'TAKEAWAY' = 'DELIVERY') => {
      try {
        const next = await apiFetch<CartState>(
          `/api/cart?lat=${location.lat}&lng=${location.lng}&fulfillment=${fulfillment}`
        );
        setCart(next);
      } catch {
        // silent initial error
      }
    },
    [location.lat, location.lng]
  );

  // Boot health & cart
  useEffect(() => {
    apiFetch<HealthInfo>('/api/health')
      .then((info) => {
        setHealth(info);
        setLocation((prev) =>
          prev.source === 'default'
            ? {
                label: info.serviceArea.city,
                lat: info.serviceArea.center.lat,
                lng: info.serviceArea.center.lng,
                source: 'default',
              }
            : prev
        );
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const refreshFavorites = useCallback(async () => {
    try {
      const data = await apiFetch<{ restaurants: string[]; dishes: string[] }>('/api/favorites');
      setFavorites(data);
    } catch {
      // unauthenticated
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: User; token?: string }>('/api/auth/me');
      if (data.token) setAuthToken(data.token);
      setUser(data.user);
      if (data.user.role === 'CUSTOMER' && !data.user.partnerInfo) {
        refreshFavorites();
      }
    } catch {
      setUser(null);
    }
  }, [refreshFavorites]);

  const setSession = useCallback(
    (token: string, nextUser: User) => {
      setAuthToken(token);
      setUser(nextUser);
      refreshFavorites();
      refreshCart();
    },
    [refreshFavorites, refreshCart]
  );

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setFavorites({ restaurants: [], dishes: [] });
    toast('Signed out cleanly.', 'info');
    navigate('/');
  }, [navigate, toast]);

  const addToCart = useCallback(
    async (item: PendingCartAdd, replaceRestaurant = false): Promise<boolean> => {
      try {
        const next = await apiFetch<CartState>('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({ ...item, replaceRestaurant }),
        });
        setCart(next);
        toast('Added to cart', 'success');
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'DIFFERENT_RESTAURANT') {
          setPendingReplace(item);
          return false;
        }
        toast(err instanceof Error ? err.message : 'Unable to add item', 'error');
        return false;
      }
    },
    [toast]
  );

  const confirmReplaceCart = useCallback(async () => {
    if (!pendingReplace) return;
    const item = pendingReplace;
    setPendingReplace(null);
    await addToCart(item, true);
  }, [pendingReplace, addToCart]);

  const updateCartQty = useCallback(
    async (itemKey: string, quantity: number) => {
      try {
        const next = await apiFetch<CartState>(`/api/cart/items/${encodeURIComponent(itemKey)}`, {
          method: 'PATCH',
          body: JSON.stringify({ quantity }),
        });
        setCart(next);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Could not update item', 'error');
      }
    },
    [toast]
  );

  const applyCoupon = useCallback(
    async (code: string) => {
      try {
        const next = await apiFetch<CartState>('/api/cart/coupon', {
          method: 'POST',
          body: JSON.stringify({ code }),
        });
        setCart(next);
        toast(`Coupon ${code.toUpperCase()} applied`, 'success');
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Coupon could not be applied', 'error');
      }
    },
    [toast]
  );

  const removeCoupon = useCallback(async () => {
    try {
      const next = await apiFetch<CartState>('/api/cart/coupon', { method: 'DELETE' });
      setCart(next);
      toast('Coupon removed', 'info');
    } catch {
      // ignore
    }
  }, [toast]);

  const clearCart = useCallback(async () => {
    try {
      const next = await apiFetch<CartState>('/api/cart', { method: 'DELETE' });
      setCart(next);
    } catch {
      // ignore
    }
  }, []);

  const toggleFavorite = useCallback(
    async (targetType: 'RESTAURANT' | 'DISH', targetId: string) => {
      if (!user) {
        toast('Sign in to save favorites', 'info');
        navigate('/login');
        return;
      }
      try {
        const next = await apiFetch<{ restaurants: string[]; dishes: string[] }>(
          '/api/favorites/toggle',
          {
            method: 'POST',
            body: JSON.stringify({ targetType, targetId }),
          }
        );
        setFavorites(next);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Unable to update favorites', 'error');
      }
    },
    [user, navigate, toast]
  );

  const detectGpsLocation = useCallback(async (): Promise<LocationState | null> => {
    if (!navigator.geolocation) {
      toast('Geolocation is not supported by your browser.', 'error');
      return null;
    }

    return new Promise<LocationState | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(5));
          const lng = Number(pos.coords.longitude.toFixed(5));

          let detected: LocationState = {
            label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
            lat,
            lng,
            source: 'gps',
            street: '',
            formattedAddress: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          };

          // Try server-side reverse geocoding first (works with or without Google Maps Geocoding API key)
          try {
            const rev = await apiFetch<{
              label?: string;
              houseNumber?: string;
              street?: string;
              landmark?: string;
              city?: string;
              state?: string;
              pincode?: string;
              formattedAddress?: string;
            }>(`/api/geo/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);

            detected = {
              label: rev.label || detected.label,
              lat,
              lng,
              source: 'gps',
              houseNumber: rev.houseNumber || '',
              street: rev.street || rev.label || '',
              landmark: rev.landmark || '',
              city: rev.city || '',
              state: rev.state || '',
              pincode: rev.pincode || '',
              formattedAddress: rev.formattedAddress || rev.label || detected.label,
            };
          } catch {
            // Fall back to coordinates if reverse geocoding is unreachable
          }

          setLocation(detected);
          toast(`Location detected: ${detected.label}`, 'success');
          resolve(detected);
        },
        (err) => {
          if (err?.code === 1) {
            toast('Location permission denied. Allow location access in your browser settings.', 'error');
          } else if (err?.code === 3) {
            toast('GPS timed out. Please try again or enter your address manually.', 'error');
          } else {
            toast('Could not detect your current location. Enter your address manually.', 'error');
          }
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
      );
    });
  }, [toast]);

  return (
    <AppContext.Provider
      value={{
        path,
        navigate,
        dark,
        toggleTheme: () => setDark((d) => !d),
        user,
        setSession,
        logout,
        refreshUser,
        cart,
        refreshCart,
        addToCart,
        updateCartQty,
        applyCoupon,
        removeCoupon,
        clearCart,
        cartDrawerOpen,
        setCartDrawerOpen,
        locationModalOpen,
        setLocationModalOpen,
        pendingReplace,
        confirmReplaceCart,
        cancelReplaceCart: () => setPendingReplace(null),
        location,
        setLocation,
        detectGpsLocation,
        favorites,
        toggleFavorite,
        health,
        toast,
        mapsQuotaExceeded,
      }}
    >
      {children}

      {/* Minimal Toast Stack */}
      <div
        aria-live="polite"
        className="fixed bottom-20 md:bottom-6 right-4 z-[80] flex flex-col gap-2 max-w-xs w-full pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-3 rounded-lg text-sm font-medium shadow-lg border transition-all ${
              t.tone === 'error'
                ? 'bg-red-950 text-red-50 border-red-800'
                : t.tone === 'success'
                ? 'bg-zinc-900 text-white border-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-200'
                : 'bg-white text-zinc-900 border-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:border-zinc-700'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
