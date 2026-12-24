import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Flag,
  Megaphone,
  MessageSquare,
  Plus,
  Star,
  Tag,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../../lib/api';
import type {
  FunnelMetrics,
  MarketingCampaignRecord,
  RestaurantOfferRecord,
  RestaurantOfferType,
  RestaurantReviewRow,
} from './types';

const OFFER_TYPES: { value: RestaurantOfferType; label: string }[] = [
  { value: 'PERCENTAGE', label: 'Percentage Off' },
  { value: 'FLAT', label: 'Flat ₹ Off' },
  { value: 'BOGO', label: 'Buy 1 Get 1' },
  { value: 'ITEM_DISCOUNT', label: 'Item Discount' },
  { value: 'CATEGORY_DISCOUNT', label: 'Category Discount' },
  { value: 'COMBO', label: 'Combo Offer' },
  { value: 'FREE_ITEM', label: 'Free Item' },
  { value: 'TIME_BASED', label: 'Time-Based (Happy Hour)' },
  { value: 'FIRST_ORDER', label: 'First Order Only' },
  { value: 'REPEAT_CUSTOMER', label: 'Repeat Customer' },
];

const CAMPAIGN_TYPES: { value: MarketingCampaignRecord['type']; label: string }[] = [
  { value: 'SPONSORED_LISTING', label: 'Sponsored Listing' },
  { value: 'FEATURED_RESTAURANT', label: 'Featured Restaurant' },
  { value: 'PROMO_BANNER', label: 'Promotional Banner' },
  { value: 'SPECIAL_MENU', label: 'Special Menu Promo' },
  { value: 'BESTSELLER_PROMO', label: 'Bestseller Promotion' },
  { value: 'DISCOUNT_CAMPAIGN', label: 'Discount Campaign' },
];

export function RestaurantGrowthTab({
  restaurantId,
  toast,
}: {
  restaurantId: string;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [subTab, setSubTab] = useState<'offers' | 'marketing' | 'reviews'>('offers');
  const [offers, setOffers] = useState<RestaurantOfferRecord[]>([]);
  const [campaigns, setCampaigns] = useState<MarketingCampaignRecord[]>([]);
  const [funnel, setFunnel] = useState<FunnelMetrics>({ impressions: 0, pageViews: 0, menuItemViews: 0, addToCartCount: 0, ordersCount: 0 });
  const [reviews, setReviews] = useState<RestaurantReviewRow[]>([]);

  // Offer form
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [offerType, setOfferType] = useState<RestaurantOfferType>('PERCENTAGE');
  const [discountValue, setDiscountValue] = useState('20');
  const [minOrderAmount, setMinOrderAmount] = useState('199');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('100');
  const [targetName, setTargetName] = useState('');
  const [timeWindow, setTimeWindow] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  const [usageLimit, setUsageLimit] = useState('100');

  // Campaign form
  const [cmpType, setCmpType] = useState<MarketingCampaignRecord['type']>('SPONSORED_LISTING');
  const [cmpTitle, setCmpTitle] = useState('');
  const [cmpBudget, setCmpBudget] = useState('1500');
  const [cmpBanner, setCmpBanner] = useState('');

  // Reviews filters & replies
  const [ratingFilter, setRatingFilter] = useState<number>(0);
  const [reviewDateFilter, setReviewDateFilter] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [reportDrafts, setReportDrafts] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    try {
      const [oRes, mRes, rRes] = await Promise.all([
        apiFetch<{ offers: RestaurantOfferRecord[] }>(`/api/restaurant/${restaurantId}/offers`),
        apiFetch<{ campaigns: MarketingCampaignRecord[]; funnel: FunnelMetrics }>(`/api/restaurant/${restaurantId}/marketing`),
        apiFetch<{ reviews: RestaurantReviewRow[] }>(`/api/restaurant/${restaurantId}/reviews`),
      ]);
      setOffers(oRes.offers || []);
      setCampaigns(mRes.campaigns || []);
      setFunnel(mRes.funnel);
      setReviews(rRes.reviews || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load growth tools', 'error');
    }
  }, [restaurantId, toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ offer: RestaurantOfferRecord }>(`/api/restaurant/${restaurantId}/offers`, {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          title: title.trim(),
          offerType,
          discountValue: Number(discountValue) || 0,
          minOrderAmount: Number(minOrderAmount) || 0,
          maxDiscountAmount: Number(maxDiscountAmount) || 0,
          ...(offerType === 'ITEM_DISCOUNT' ? { targetItemName: targetName.trim() } : {}),
          ...(offerType === 'CATEGORY_DISCOUNT' ? { targetCategory: targetName.trim() } : {}),
          ...(offerType === 'FREE_ITEM' ? { freeItemName: targetName.trim() } : {}),
          ...(offerType === 'TIME_BASED' ? { timeWindow: timeWindow.trim() } : {}),
          startDate,
          endDate,
          usageLimit: Number(usageLimit) || 0,
          isActive: true,
        }),
      });
      setOffers((prev) => [res.offer, ...prev]);
      setCode('');
      setTitle('');
      toast('Offer created!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create offer', 'error');
    }
  };

  const toggleOffer = async (offer: RestaurantOfferRecord) => {
    try {
      const res = await apiFetch<{ offer: RestaurantOfferRecord }>(
        `/api/restaurant/${restaurantId}/offers/${offer.id}`,
        { method: 'PATCH', body: JSON.stringify({ isActive: !offer.isActive }) }
      );
      setOffers((prev) => prev.map((o) => (o.id === offer.id ? res.offer : o)));
    } catch {
      toast('Could not toggle offer', 'error');
    }
  };

  const deleteOffer = async (id: string) => {
    try {
      await apiFetch(`/api/restaurant/${restaurantId}/offers/${id}`, { method: 'DELETE' });
      setOffers((prev) => prev.filter((o) => o.id !== id));
      toast('Offer deleted', 'info');
    } catch {
      toast('Could not delete offer', 'error');
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ campaign: MarketingCampaignRecord }>(
        `/api/restaurant/${restaurantId}/marketing/campaigns`,
        {
          method: 'POST',
          body: JSON.stringify({
            type: cmpType,
            title: cmpTitle.trim(),
            budget: Number(cmpBudget) || 0,
            startDate,
            endDate,
            bannerText: cmpBanner.trim(),
          }),
        }
      );
      setCampaigns((prev) => [res.campaign, ...prev]);
      setCmpTitle('');
      setCmpBanner('');
      toast('Campaign requested — Super Admin will review and activate.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create campaign', 'error');
    }
  };

  const submitReply = async (reviewId: string) => {
    const reply = (replyDrafts[reviewId] || '').trim();
    if (!reply) return;
    try {
      await apiFetch(`/api/restaurant/${restaurantId}/reviews/${reviewId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ reply }),
      });
      setReviews((prev) =>
        prev.map((r) => (r.id === reviewId ? { ...r, ownerReply: reply, repliedAt: new Date().toISOString() } : r))
      );
      setReplyDrafts((prev) => ({ ...prev, [reviewId]: '' }));
      toast('Reply posted!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not post reply', 'error');
    }
  };

  const reportReview = async (reviewId: string) => {
    const reason = (reportDrafts[reviewId] || '').trim();
    if (reason.length < 5) {
      toast('Enter a short reason (at least 5 characters) to report this review.', 'error');
      return;
    }
    try {
      await apiFetch(`/api/restaurant/${restaurantId}/reviews/${reviewId}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? { ...r, reported: true, reportReason: reason } : r)));
      setReportDrafts((prev) => ({ ...prev, [reviewId]: '' }));
      toast('Review flagged for moderation.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not report review', 'error');
    }
  };

  const filteredReviews = useMemo(() => {
    return reviews.filter((r) => {
      if (ratingFilter > 0 && Math.round(r.restaurantRating) !== ratingFilter) return false;
      if (reviewDateFilter && !r.createdAt.startsWith(reviewDateFilter)) return false;
      return true;
    });
  }, [reviews, ratingFilter, reviewDateFilter]);

  const avgRating = useMemo(() => {
    if (reviews.length === 0) return 0;
    return Math.round((reviews.reduce((s, r) => s + r.restaurantRating, 0) / reviews.length) * 10) / 10;
  }, [reviews]);

  const issueCounts = useMemo(() => {
    const keywords = ['cold', 'late', 'delay', 'spicy', 'salt', 'packaging', 'missing', 'portion'];
    const map: Record<string, number> = {};
    for (const r of reviews) {
      const txt = (r.comment || '').toLowerCase();
      for (const kw of keywords) {
        if (txt.includes(kw)) map[kw] = (map[kw] || 0) + 1;
      }
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [reviews]);

  const conversionRate = funnel.pageViews > 0 ? Math.round((funnel.ordersCount / funnel.pageViews) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-xs font-medium w-fit">
        {[
          ['offers', `Offers & Discounts (${offers.length})`, Tag],
          ['marketing', `Marketing & Visibility`, Megaphone],
          ['reviews', `Reviews & Ratings (${reviews.length})`, MessageSquare],
        ].map(([k, label, Icon]: any) => (
          <button
            key={k}
            type="button"
            onClick={() => setSubTab(k)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md ${
              subTab === k ? 'bg-white dark:bg-zinc-900 text-[#D9480F] shadow-sm' : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* OFFERS & DISCOUNTS */}
      {subTab === 'offers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateOffer} className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit text-xs">
            <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#D9480F]" /> Create Offer
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input type="text" required placeholder="CODE (e.g. TASTE20)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="px-2.5 py-2 font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <select value={offerType} onChange={(e) => setOfferType(e.target.value as any)} className="px-2 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                {OFFER_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <input type="text" required placeholder="Offer headline" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            <div className="grid grid-cols-3 gap-2">
              <input type="number" min={0} placeholder="Value" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} className="px-2 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} placeholder="Min ₹" value={minOrderAmount} onChange={(e) => setMinOrderAmount(e.target.value)} className="px-2 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} placeholder="Max ₹" value={maxDiscountAmount} onChange={(e) => setMaxDiscountAmount(e.target.value)} className="px-2 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            </div>
            {['ITEM_DISCOUNT', 'CATEGORY_DISCOUNT', 'FREE_ITEM'].includes(offerType) && (
              <input type="text" placeholder="Target item / category / free item" value={targetName} onChange={(e) => setTargetName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            )}
            {offerType === 'TIME_BASED' && (
              <input type="text" placeholder="Time window (e.g. 12:00-15:00)" value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            )}
            <div className="grid grid-cols-3 gap-2">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} placeholder="Limit" value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            </div>
            <button type="submit" className="w-full py-2 font-semibold text-white bg-[#D9480F] rounded-lg">Launch Offer</button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            {offers.length === 0 ? (
              <div className="p-8 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500 text-center">
                No restaurant-specific offers yet. Create percentage, flat, BOGO, combo, or happy-hour deals.
              </div>
            ) : (
              offers.map((o) => (
                <div key={o.id} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800">{o.code}</span>
                      <span className="font-semibold text-sm">{o.title}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">{o.offerType}</span>
                    </div>
                    <p className="text-zinc-500">
                      Min {formatINR(o.minOrderAmount)} · Max {o.maxDiscountAmount ? formatINR(o.maxDiscountAmount) : 'No cap'} · Valid {o.startDate} → {o.endDate}
                    </p>
                    <p className="text-zinc-500 font-mono">
                      Used: {o.usedCount}/{o.usageLimit || '∞'} · Revenue: {formatINR(o.revenueGenerated)} · Discount given: {formatINR(o.discountGiven)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => toggleOffer(o)} className={`px-3 py-1 rounded-lg font-semibold ${o.isActive ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800'}`}>
                      {o.isActive ? 'Active' : 'Paused'}
                    </button>
                    <button type="button" onClick={() => deleteOffer(o.id)} className="p-1.5 text-zinc-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* MARKETING & VISIBILITY */}
      {subTab === 'marketing' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              ['Impressions', funnel.impressions],
              ['Page Views', funnel.pageViews],
              ['Menu Views', funnel.menuItemViews],
              ['Add-to-Cart', funnel.addToCartCount],
              ['Orders (Conv.)', `${funnel.ordersCount} (${conversionRate}%)`],
            ].map(([label, val]) => (
              <div key={String(label)} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <p className="text-xs text-zinc-500">{label}</p>
                <p className="font-mono text-xl font-bold mt-1">{val}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form onSubmit={handleCreateCampaign} className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit text-xs">
              <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-[#D9480F]" /> Request Campaign
              </h3>
              <select value={cmpType} onChange={(e) => setCmpType(e.target.value as any)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                {CAMPAIGN_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <input type="text" required placeholder="Campaign name" value={cmpTitle} onChange={(e) => setCmpTitle(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} placeholder="Proposed budget (₹)" value={cmpBudget} onChange={(e) => setCmpBudget(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="text" placeholder="Promo banner tagline" value={cmpBanner} onChange={(e) => setCmpBanner(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <button type="submit" className="w-full py-2 font-semibold text-white bg-[#D9480F] rounded-lg">Submit Request</button>
            </form>

            <div className="lg:col-span-2 space-y-3">
              {campaigns.length === 0 ? (
                <div className="p-8 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500 text-center">
                  No marketing campaigns requested yet.
                </div>
              ) : (
                campaigns.map((c) => (
                  <div key={c.id} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-sm">{c.title} <span className="text-[11px] font-normal text-zinc-500">({c.type.replace(/_/g, ' ')})</span></p>
                      <p className="text-zinc-500">Budget {formatINR(c.budget)} · {c.startDate} → {c.endDate} {c.bannerText ? `· "${c.bannerText}"` : ''}</p>
                      <p className="font-mono text-zinc-500">Impressions: {c.impressions} · Clicks: {c.clicks} · Orders: {c.orders}</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-md font-semibold bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 w-fit">
                      {c.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* CUSTOMER REVIEWS & RATINGS */}
      {subTab === 'reviews' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1">
              <p className="text-xs text-zinc-500">Overall Rating</p>
              <p className="font-display text-4xl font-bold inline-flex items-center gap-2">
                {reviews.length > 0 ? avgRating : '—'} <Star className="w-7 h-7 text-amber-500 fill-amber-500" />
              </p>
              <p className="text-xs text-zinc-500">{reviews.length} verified reviews</p>
            </div>
            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1.5 text-xs">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = reviews.filter((r) => Math.round(r.restaurantRating) === star).length;
                const pct = reviews.length > 0 ? Math.round((count / reviews.length) * 100) : 0;
                return (
                  <div key={star} className="flex items-center gap-2">
                    <span className="w-5 font-mono">{star}★</span>
                    <div className="flex-1 h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                      <div className="h-full bg-amber-500" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-6 text-right font-mono text-zinc-500">{count}</span>
                  </div>
                );
              })}
            </div>
            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
              <p className="font-semibold text-sm">Commonly Reported Feedback</p>
              {issueCounts.length === 0 ? (
                <p className="text-zinc-500">No recurring complaint keywords detected.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {issueCounts.map(([kw, cnt]) => (
                    <span key={kw} className="px-2 py-1 rounded bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 font-medium capitalize">
                      {kw} ({cnt})
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select value={ratingFilter} onChange={(e) => setRatingFilter(Number(e.target.value))} className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
              <option value={0}>All Ratings</option>
              {[5, 4, 3, 2, 1].map((s) => <option key={s} value={s}>{s} Stars</option>)}
            </select>
            <input type="date" value={reviewDateFilter} onChange={(e) => setReviewDateFilter(e.target.value)} className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
          </div>

          {filteredReviews.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500 text-center">
              No reviews match the selected filters.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredReviews.map((r) => (
                <div key={r.id} className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm">{r.userName} <span className="text-amber-600 ml-1">{r.restaurantRating}/5 ★</span></p>
                      <p className="text-zinc-500">{formatDateIST(r.createdAt)}{r.isVerifiedPurchase ? ' · Verified order' : ''}</p>
                    </div>
                    {r.reported && (
                      <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300 font-semibold">
                        Reported for moderation
                      </span>
                    )}
                  </div>
                  <p className="text-zinc-700 dark:text-zinc-300 text-sm">{r.comment || 'Rated without comment.'}</p>

                  {r.ownerReply ? (
                    <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border-l-2 border-[#D9480F]">
                      <p className="font-semibold text-[11px] text-[#D9480F]">Your Reply</p>
                      <p className="text-zinc-700 dark:text-zinc-300 mt-0.5">{r.ownerReply}</p>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Write a polite reply to this customer..."
                        value={replyDrafts[r.id] || ''}
                        onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      />
                      <button type="button" onClick={() => submitReply(r.id)} className="px-3.5 py-1.5 font-semibold text-white bg-[#D9480F] rounded-lg">
                        Reply
                      </button>
                    </div>
                  )}

                  {!r.reported && (
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        placeholder="Reason if inappropriate/spam..."
                        value={reportDrafts[r.id] || ''}
                        onChange={(e) => setReportDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        className="flex-1 px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px]"
                      />
                      <button type="button" onClick={() => reportReview(r.id)} className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-red-700 border border-red-200 dark:border-red-900 rounded">
                        <Flag className="w-3 h-3" /> Report
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
