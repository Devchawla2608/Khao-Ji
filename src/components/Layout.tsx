import React, { useState } from 'react';
import {
  BadgePercent,
  Bike,
  Compass,
  Heart,
  Home,
  LocateFixed,
  LogOut,
  MapPin,
  Minus,
  Moon,
  Plus,
  ReceiptText,
  Search,
  ShoppingBag,
  Store,
  Sun,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatINR } from '../lib/api';
import { getPartnerTypeForUser } from '../lib/types';
import { ConfirmDialog, DietMark } from './UI';
import { PlaceAutocompleteInput } from './GoogleMapView';

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    path,
    navigate,
    dark,
    toggleTheme,
    user,
    logout,
    cart,
    cartDrawerOpen,
    setCartDrawerOpen,
    locationModalOpen,
    setLocationModalOpen,
    updateCartQty,
    clearCart,
    pendingReplace,
    confirmReplaceCart,
    cancelReplaceCart,
    location,
    setLocation,
    detectGpsLocation,
    health,
    mapsQuotaExceeded,
  } = useApp();

  const [bannerDismissed, setBannerDismissed] = useState(false);
  const totalItems = cart.items.reduce((sum, i) => sum + i.quantity, 0);

  const partnerType = getPartnerTypeForUser(user);
  const isPartner = partnerType !== null;
  const partnerHome =
    partnerType === 'RESTAURANT'
      ? '/restaurant-dashboard'
      : partnerType === 'DELIVERY'
      ? '/delivery-dashboard'
      : '/';

  const navItems = partnerType
    ? [
        {
          label: partnerType === 'RESTAURANT' ? 'Kitchen Dashboard' : 'Delivery Dashboard',
          href: partnerHome,
        },
        { label: 'Account', href: '/profile' },
      ]
    : [
        { label: 'Discover', href: '/' },
        { label: 'Restaurants', href: '/restaurants' },
        { label: 'Offers', href: '/offers' },
        { label: 'Orders', href: '/orders' },
      ];

  const isActive = (href: string) =>
    href === '/' ? path === '/' : path.startsWith(href);
  const isMobileHomeHero = !isPartner && (path === '/' || path === '');

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-zinc-900 dark:bg-[#0F0F12] dark:text-zinc-100 transition-colors">
      {/* Required Google Maps Platform Demo Quota Notice (Case A) */}
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-[70] shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Slim optional notice when preview runs on labelled demo records instead of live MongoDB Atlas */}
      {health && !health.database.connected && !bannerDismissed && (
        <div className="bg-zinc-900 text-zinc-100 dark:bg-zinc-800 text-xs px-4 py-2 flex items-center justify-between gap-4">
          <p className="truncate mx-auto">
            Preview mode: showing clearly labelled demo kitchen records. Connect MongoDB Atlas via{' '}
            <span className="font-mono">MONGODB_URI</span> to enable live database persistence.
          </p>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss preview notice"
            className="text-zinc-400 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Strict 3-Zone Top Bar Contract (hidden on mobile customer home where the integrated hero header sits) */}
      <header className={`${isMobileHomeHero ? 'hidden md:block ' : ''}sticky top-0 z-40 h-16 bg-white/95 dark:bg-[#0F0F12]/95 backdrop-blur border-b border-zinc-200 dark:border-zinc-800`}>
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => navigate(isPartner ? partnerHome : '/')}
            className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9480F] rounded"
          >
            Khao Ji
          </button>

          {/* Zone 2: 4 concise single-line text nav links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => (
              <button
                key={item.href}
                type="button"
                onClick={() => navigate(item.href)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                  isActive(item.href)
                    ? 'border-[#D9480F] text-zinc-900 dark:text-white'
                    : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action (Sign out for partners, Cart for customers) */}
          {isPartner ? (
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">
                {totalItems > 0 ? `Cart (${totalItems})` : 'Cart'}
              </span>
            </button>
          )}
        </div>
      </header>

      {/* Contextual utility strip — partner mode shows role badge & account; customer mode shows location/search/saved */}
      <div className={`${isMobileHomeHero ? 'hidden md:block ' : ''}bg-white dark:bg-[#141418] border-b border-zinc-200/80 dark:border-zinc-800/80`}>
        {isPartner ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-11 flex items-center justify-between gap-4 text-xs sm:text-sm">
            <span className="inline-flex items-center gap-2 font-medium text-[#D9480F]">
              {partnerType === 'RESTAURANT' ? (
                <Store className="w-4 h-4 shrink-0" />
              ) : (
                <Bike className="w-4 h-4 shrink-0" />
              )}
              <span>
                {partnerType === 'RESTAURANT' ? 'Restaurant Partner Portal' : 'Delivery Partner Portal'}
                {user?.role === 'CUSTOMER' && user?.partnerInfo?.status === 'PENDING'
                  ? ' · Pending Approval'
                  : ''}
              </span>
            </span>
            <div className="flex items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={() => navigate('/profile')}
                className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white font-medium whitespace-nowrap shrink-0"
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>{user ? user.name.split(' ')[0] : 'Account'}</span>
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        ) : (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-11 flex items-center justify-between gap-4 text-xs sm:text-sm">
            <button
              type="button"
              onClick={() => setLocationModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors min-w-0 truncate"
            >
              <MapPin className="w-3.5 h-3.5 text-[#D9480F] shrink-0" />
              <span className="truncate font-medium">{location.label}</span>
              <span className="hidden sm:inline text-zinc-400">· Change</span>
            </button>

            <div className="flex items-center gap-4 shrink-0">
              {user?.role === 'SUPER_ADMIN' && (
                <button
                  type="button"
                  onClick={() => navigate('/admin')}
                  className="text-xs font-semibold text-[#D9480F] hover:underline whitespace-nowrap shrink-0"
                >
                  Admin Console
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/search')}
                className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Search</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/favorites')}
                className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                <Heart className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Saved</span>
              </button>

              <button
                type="button"
                onClick={() => navigate(user ? '/profile' : '/login')}
                className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white font-medium whitespace-nowrap shrink-0"
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>{user ? user.name.split(' ')[0] : 'Sign in'}</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Content */}
      <main className={`flex-1 w-full ${isPartner ? 'pb-16 md:pb-0' : 'pb-24 md:pb-0'}`}>{children}</main>

      {/* Footer (compact for partners; full discovery footer for customers) */}
      {isPartner ? (
        <footer className="mt-12 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#141418]">
          <div className="py-5 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-zinc-500">
            <p>
              © {new Date().getFullYear()} Khao Ji ·{' '}
              {partnerType === 'RESTAURANT' ? 'Restaurant Partner Portal' : 'Delivery Partner Portal'}
            </p>
            <button
              type="button"
              onClick={logout}
              className="text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-[#D9480F]"
            >
              Sign out
            </button>
          </div>
        </footer>
      ) : (
        <footer className={`${isMobileHomeHero ? 'hidden md:block ' : ''}mt-16 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#141418]`}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div>
              <p className="font-display text-xl font-bold text-zinc-900 dark:text-white">Khao Ji</p>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-xs">
                Local food discovery and delivery built for{' '}
                {health?.serviceArea.city || 'your hometown'},{' '}
                {health?.serviceArea.state || 'India'}. Prices in INR (₹) · IST.
              </p>
            </div>

            <div>
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Explore</p>
              <ul className="mt-3 space-y-2 text-sm text-zinc-600 dark:text-zinc-400">
                <li>
                  <button type="button" onClick={() => navigate('/restaurants')} className="hover:text-zinc-900 dark:hover:text-white">
                    All kitchens
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigate('/search')} className="hover:text-zinc-900 dark:hover:text-white">
                    Search dishes
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigate('/offers')} className="hover:text-zinc-900 dark:hover:text-white">
                    Offers & coupons
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigate('/orders')} className="hover:text-zinc-900 dark:hover:text-white">
                    Track orders
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Account</p>
              <ul className="mt-3 space-y-2 text-sm text-zinc-600 dark:text-zinc-400">
                <li>
                  <button type="button" onClick={() => navigate('/profile')} className="hover:text-zinc-900 dark:hover:text-white">
                    Profile & loyalty
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigate('/addresses')} className="hover:text-zinc-900 dark:hover:text-white">
                    Saved addresses
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigate('/favorites')} className="hover:text-zinc-900 dark:hover:text-white">
                    Saved kitchens
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Platform portals</p>
              <ul className="mt-3 space-y-2 text-sm text-zinc-600 dark:text-zinc-400">
                <li>
                  <button type="button" onClick={() => navigate('/restaurant-dashboard')} className="hover:text-zinc-900 dark:hover:text-white">
                    Restaurant owner dashboard
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigate('/delivery-dashboard')} className="hover:text-zinc-900 dark:hover:text-white">
                    Delivery partner dashboard
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigate('/admin')} className="hover:text-zinc-900 dark:hover:text-white">
                    Super admin console
                  </button>
                </li>
              </ul>
            </div>
          </div>
          <div className="border-t border-zinc-200 dark:border-zinc-800 py-5 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-zinc-500">
            <p>© {new Date().getFullYear()} Khao Ji. All rights reserved.</p>
            <p>
              Maps powered by Google Maps Platform · MongoDB Atlas architecture ready
            </p>
          </div>
        </footer>
      )}

      {/* Mobile Bottom Nav — Floating pill bar for customers; standard bar for partners */}
      {isPartner ? (
        <nav
          aria-label="Mobile"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-white dark:bg-[#141418] border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-2 text-[11px] font-medium"
        >
          {[
            {
              label: partnerType === 'RESTAURANT' ? 'Kitchen' : 'Delivery',
              href: partnerHome,
              Icon: partnerType === 'RESTAURANT' ? Store : Bike,
            },
            { label: 'Account', href: '/profile', Icon: UserIcon },
          ].map(({ label, href, Icon }) => {
            const active = isActive(href);
            return (
              <button
                key={href}
                type="button"
                onClick={() => navigate(href)}
                className={`flex flex-col items-center justify-center gap-0.5 ${
                  active ? 'text-[#D9480F]' : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      ) : (
        <nav
          aria-label="Mobile"
          className="md:hidden fixed bottom-3 inset-x-3 z-40 flex items-center justify-center gap-2.5 pointer-events-none"
        >
          <button
            type="button"
            onClick={() => setCartDrawerOpen(true)}
            aria-label={totalItems > 0 ? `Open cart with ${totalItems} items` : 'Open cart'}
            className="pointer-events-auto relative w-[54px] h-[54px] rounded-full shrink-0 flex items-center justify-center text-white bg-gradient-to-br from-[#F97316] via-[#D9480F] to-[#9A3412] border border-white/25 shadow-[0_8px_24px_rgba(217,72,15,0.45)] active:scale-95 transition-transform"
          >
            <ShoppingBag className="w-5 h-5" />
            {totalItems > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-white text-[#D9480F] text-[11px] font-bold font-mono tabular-nums flex items-center justify-center shadow">
                {totalItems}
              </span>
            )}
          </button>

          <div className="pointer-events-auto flex-1 max-w-[330px] h-[54px] px-1.5 rounded-full bg-zinc-900/92 dark:bg-[#191B20]/92 backdrop-blur-xl border border-white/12 shadow-[0_12px_32px_rgba(0,0,0,0.42)] grid grid-cols-4 items-center gap-0.5">
            {[
              { label: 'Delivery', href: '/', Icon: Home },
              { label: 'History', href: '/orders', Icon: ReceiptText },
              { label: 'Explore', href: '/restaurants', Icon: Compass },
              { label: 'Offers', href: '/offers', Icon: BadgePercent },
            ].map(({ label, href, Icon }) => {
              const active = isActive(href);
              return (
                <button
                  key={href}
                  type="button"
                  onClick={() => navigate(href)}
                  className={`h-[44px] rounded-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white/14 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? 'text-[#FB923C]' : ''}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Slide-Over Cart Drawer (customers only) */}
      {!isPartner && cartDrawerOpen && (
        <div className="fixed inset-0 z-[65] flex justify-end bg-black/50">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 h-full flex flex-col shadow-2xl border-l border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
                  Your Cart
                </h2>
                {cart.restaurant && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate max-w-[260px]">
                    {cart.restaurant.name}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCartDrawerOpen(false)}
                aria-label="Close cart"
                className="p-2 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {cart.items.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <ShoppingBag className="w-10 h-10 text-zinc-300 dark:text-zinc-700 mb-3" />
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Your cart is empty
                </p>
                <p className="text-xs text-zinc-500 mt-1">
                  Explore local kitchens to add dishes.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setCartDrawerOpen(false);
                    navigate('/restaurants');
                  }}
                  className="mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg transition-colors"
                >
                  Browse kitchens
                </button>
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto px-6 py-4 divide-y divide-zinc-100 dark:divide-zinc-800">
                  {cart.items.map((item) => (
                    <div key={item.itemKey} className="py-4 flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <DietMark isVeg={item.isVeg} />
                          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {item.name}
                          </p>
                        </div>
                        {item.selectedCustomizations.length > 0 && (
                          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                            {item.selectedCustomizations.map((c) => c.label).join(' · ')}
                          </p>
                        )}
                        <p className="mt-1 text-xs font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                          {formatINR(item.unitPrice * item.quantity)}
                        </p>
                      </div>

                      <div className="flex items-center border border-zinc-200 dark:border-zinc-700 rounded-lg shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.itemKey, item.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-l-lg"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2.5 text-xs font-mono tabular-nums font-semibold">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.itemKey, item.quantity + 1)}
                          aria-label="Increase quantity"
                          className="p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-r-lg"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-6 border-t border-zinc-200 dark:border-zinc-800 space-y-3 bg-zinc-50 dark:bg-zinc-950/50">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-zinc-600 dark:text-zinc-400">Item subtotal</span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatINR(cart.bill.subtotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-base font-semibold">
                    <span>Estimated total</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(cart.bill.grandTotal)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => clearCart()}
                      aria-label="Clear cart"
                      className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-red-600 hover:border-red-300 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/checkout')}
                      className="flex-1 py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg transition-colors"
                    >
                      Proceed to checkout
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Location Picker Modal */}
      {locationModalOpen && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold">Select delivery location</h2>
              <button
                type="button"
                onClick={() => setLocationModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={async () => {
                await detectGpsLocation();
                setLocationModalOpen(false);
              }}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-[#D9480F] text-[#D9480F] font-medium text-sm hover:bg-[#D9480F]/5 transition-colors"
            >
              <LocateFixed className="w-4 h-4" />
              Detect my location with GPS
            </button>

            <div className="mt-4">
              <p className="text-xs text-zinc-500 mb-2">Or search via Google Maps</p>
              <PlaceAutocompleteInput
                onSelectPlace={(p) => {
                  setLocation({ ...p, source: 'manual' });
                  setLocationModalOpen(false);
                }}
              />
            </div>

            <div className="mt-5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
              <p className="text-xs text-zinc-500 mb-2">Quick service zones</p>
              <div className="flex flex-wrap gap-2">
                {[
                  {
                    label: health?.serviceArea.city || 'Anupgarh',
                    lat: health?.serviceArea.center.lat || 29.1903,
                    lng: health?.serviceArea.center.lng || 73.2089,
                  },
                  {
                    label: 'East Market (Demo Zone)',
                    lat: (health?.serviceArea.center.lat || 29.1903) + 0.012,
                    lng: (health?.serviceArea.center.lng || 73.2089) - 0.01,
                  },
                  {
                    label: 'West Boulevard (Demo Zone)',
                    lat: (health?.serviceArea.center.lat || 29.1903) - 0.008,
                    lng: (health?.serviceArea.center.lng || 73.2089) + 0.014,
                  },
                ].map((zone) => (
                  <button
                    key={zone.label}
                    type="button"
                    onClick={() => {
                      setLocation({ ...zone, source: 'manual' });
                      setLocationModalOpen(false);
                    }}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    {zone.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Replace Cart Confirmation */}
      <ConfirmDialog
        open={Boolean(pendingReplace)}
        title="Replace items in cart?"
        message={`Your cart already contains items from ${cart.restaurant?.name || 'another kitchen'}. Clear the current cart and add this new dish?`}
        confirmLabel="Replace cart"
        onConfirm={confirmReplaceCart}
        onCancel={cancelReplaceCart}
      />
    </div>
  );
}
