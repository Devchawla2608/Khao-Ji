import React, { useState } from 'react';
import { Heart, UtensilsCrossed } from 'lucide-react';
import { formatINR } from '../lib/api';
import type { Restaurant } from '../lib/types';

// Accessible Veg / Non-Veg marker — never relies on hue alone
export function DietMark({ isVeg, showLabel = false }: { isVeg: boolean; showLabel?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 shrink-0 whitespace-nowrap">
      <span
        aria-hidden="true"
        className={`w-3.5 h-3.5 rounded-[2px] border-[1.5px] flex items-center justify-center ${
          isVeg
            ? 'border-emerald-700 dark:border-emerald-500'
            : 'border-red-700 dark:border-red-500'
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            isVeg ? 'bg-emerald-700 dark:bg-emerald-500' : 'bg-red-700 dark:bg-red-500'
          }`}
        />
      </span>
      {showLabel && <span>{isVeg ? 'Veg' : 'Non-veg'}</span>}
    </span>
  );
}

// Resilient FoodImage enforcing the Zero-Broken-Image Policy
export function FoodImage({
  src,
  alt,
  className = '',
  aspect = 'aspect-[4/3]',
}: {
  src: string;
  alt: string;
  className?: string;
  aspect?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${aspect} ${className} bg-zinc-100 dark:bg-zinc-800 flex flex-col items-center justify-center text-zinc-400 dark:text-zinc-500 p-4 text-center`}
      >
        <UtensilsCrossed className="w-7 h-7 mb-2 stroke-[1.5]" />
        <span className="text-xs font-medium line-clamp-2">{alt}</span>
      </div>
    );
  }

  return (
    <div className={`${aspect} ${className} overflow-hidden bg-zinc-100 dark:bg-zinc-800`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    </div>
  );
}

export function SkeletonCard() {
  return (
    <div className="rounded-xl overflow-hidden bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 animate-pulse">
      <div className="aspect-[4/3] bg-zinc-200 dark:bg-zinc-800" />
      <div className="p-4 space-y-2.5">
        <div className="h-4 w-2/3 bg-zinc-200 dark:bg-zinc-800 rounded" />
        <div className="h-3 w-1/2 bg-zinc-200 dark:bg-zinc-800 rounded" />
        <div className="h-3 w-3/4 bg-zinc-200 dark:bg-zinc-800 rounded" />
      </div>
    </div>
  );
}

// Uniform Restaurant Card following Zero-Pill metadata discipline
export function RestaurantCard({
  restaurant,
  isFavorite,
  onToggleFavorite,
  onClick,
}: {
  restaurant: Restaurant;
  isFavorite: boolean;
  onToggleFavorite: (e: React.MouseEvent) => void;
  onClick: () => void;
}) {
  return (
    <article
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className="group cursor-pointer rounded-xl overflow-hidden bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9480F]"
    >
      <div className="relative">
        <FoodImage
          src={restaurant.coverImage}
          alt={restaurant.name}
          aspect="aspect-[4/3]"
          className={!restaurant.isOpen ? 'grayscale opacity-75' : ''}
        />
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/70 via-black/25 to-transparent pointer-events-none" />
        {restaurant.offerBanner && (
          <div className="absolute left-3 bottom-2.5 right-12 text-xs font-medium text-white truncate">
            {restaurant.offerBanner}
          </div>
        )}
        <button
          type="button"
          onClick={onToggleFavorite}
          aria-label={isFavorite ? 'Remove from favorites' : 'Save to favorites'}
          className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 dark:bg-zinc-950/80 text-zinc-800 dark:text-zinc-100 flex items-center justify-center hover:bg-white dark:hover:bg-zinc-900 transition-colors"
        >
          <Heart
            className={`w-4 h-4 ${
              isFavorite ? 'fill-[#D9480F] text-[#D9480F]' : 'stroke-[1.75]'
            }`}
          />
        </button>
      </div>

      <div className="p-4 flex-1 flex flex-col">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display font-semibold text-base text-zinc-900 dark:text-zinc-100 leading-snug line-clamp-1">
            {restaurant.name}
          </h3>
          <span className="font-mono tabular-nums text-xs font-semibold text-zinc-900 dark:text-zinc-100 shrink-0 pt-0.5">
            {restaurant.rating > 0 ? `${restaurant.rating.toFixed(1)} ★` : 'New'}
          </span>
        </div>

        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400 line-clamp-1">
          {restaurant.cuisines.join(' · ')}
        </p>

        <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-400 font-mono tabular-nums mt-auto">
          <span>
            {restaurant.isOpen ? `${restaurant.avgPrepTimeMins} min` : 'Closed'} ·{' '}
            {restaurant.distanceKm.toFixed(1)} km
          </span>
          <span>{formatINR(restaurant.averageCostForTwo)} for two</span>
        </div>

        <div className="mt-1.5 flex items-center justify-between text-[12px] text-zinc-500 dark:text-zinc-400">
          <span>
            {restaurant.isPureVeg ? 'Pure Veg' : restaurant.category} ·{' '}
            {restaurant.deliveryFee === 0 ? 'Free delivery' : `${formatINR(restaurant.deliveryFee)} delivery`}
          </span>
          {!restaurant.serviceable && (
            <span className="text-red-700 dark:text-red-400 font-medium">Out of zone</span>
          )}
        </div>
      </div>
    </article>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-6 shadow-xl">
        <h3 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          {title}
        </h3>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">{message}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              destructive
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-[#D9480F] hover:bg-[#C2410C]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
