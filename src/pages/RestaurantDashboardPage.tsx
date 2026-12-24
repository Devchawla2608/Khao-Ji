import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, ChefHat, Download, Pencil, Plus, RefreshCw, Star, Store, Trash2, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { MenuItem, Order, Restaurant } from '../lib/types';
import { ImageUploadField } from '../components/ImageUploadField';
import { DietMark } from '../components/UI';
import { RestaurantAnalyticsPanel, RestaurantSettingsPanel } from '../components/PartnerExtraPanels';
import { downloadSafeCsv } from '../components/AdminFinancePanels';

export function RestaurantDashboardPage() {
  const { user, health, navigate, toast } = useApp();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedRestId, setSelectedRestId] = useState<string>('');
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'orders' | 'menu' | 'analytics' | 'settings'>('orders');
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [newOrderCount, setNewOrderCount] = useState(0);
  const knownOrderIdsRef = useRef<Set<string> | null>(null);

  // New dish form
  const [dishName, setDishName] = useState('');
  const [dishCategory, setDishCategory] = useState('Main Course');
  const [dishDesc, setDishDesc] = useState('');
  const [dishPrice, setDishPrice] = useState('');
  const [dishVeg, setDishVeg] = useState(true);
  const [dishSpice, setDishSpice] = useState<'Mild' | 'Medium' | 'Spicy' | 'None'>('Medium');
  const [dishPrep, setDishPrep] = useState('20');
  const [dishImage, setDishImage] = useState('');
  const [editingDishId, setEditingDishId] = useState<string | null>(null);
  const [savingDish, setSavingDish] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Partner onboarding fallback form
  const [applyName, setApplyName] = useState('');
  const [applyKitchen, setApplyKitchen] = useState('');
  const [applyPhone, setApplyPhone] = useState('');
  const [applyEmail, setApplyEmail] = useState('');
  const [applyArea, setApplyArea] = useState('');
  const [applied, setApplied] = useState(false);

  const authorized = user && ['RESTAURANT_OWNER', 'SUPER_ADMIN'].includes(user.role);

  const loadOverview = useCallback(async (silent = false) => {
    if (!authorized) return;
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{ restaurants: Restaurant[]; orders: Order[] }>(
        '/api/restaurant/overview'
      );
      const nextIds = new Set(res.orders.map((o) => o.id));
      if (knownOrderIdsRef.current !== null) {
        const fresh = res.orders.filter((o) => !knownOrderIdsRef.current!.has(o.id));
        if (fresh.length > 0) {
          setNewOrderCount((c) => c + fresh.length);
          toast(`New order received: ${fresh[0].orderNumber}`, 'info');
        }
      }
      knownOrderIdsRef.current = nextIds;
      setRestaurants(res.restaurants);
      setOrders(res.orders);
      setSelectedRestId((prev) => prev || res.restaurants[0]?.id || '');
    } catch (err) {
      if (!silent) {
        toast(err instanceof Error ? err.message : 'Unable to load kitchen dashboard', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authorized, toast]);

  const loadMenu = useCallback(
    async (restId: string) => {
      if (!authorized || !restId) return;
      try {
        const res = await apiFetch<{ items: MenuItem[] }>(`/api/restaurant/${restId}/menu`);
        setMenu(res.items);
      } catch {
        // ignore
      }
    },
    [authorized]
  );

  useEffect(() => {
    loadOverview(false);
  }, [loadOverview]);

  useEffect(() => {
    if (!authorized) return;
    const timer = setInterval(() => {
      loadOverview(true);
      setNowMs(Date.now());
    }, 6000);
    return () => clearInterval(timer);
  }, [authorized, loadOverview]);

  useEffect(() => {
    if (selectedRestId) loadMenu(selectedRestId);
  }, [selectedRestId, loadMenu]);

  const selectedRestaurant = restaurants.find((r) => r.id === selectedRestId) || null;
  const kitchenOrders = orders.filter((o) =>
    selectedRestId ? o.restaurantId === selectedRestId : true
  );

  const handleToggleOpen = async (rest: Restaurant) => {
    try {
      const next = !rest.isOpen;
      await apiFetch(`/api/restaurant/${rest.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isOpen: next }),
      });
      setRestaurants((prev) => prev.map((r) => (r.id === rest.id ? { ...r, isOpen: next } : r)));
      toast(`${rest.name} marked ${next ? 'open' : 'closed'}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update store status', 'error');
    }
  };

  const handleOrderStatus = async (
    orderId: string,
    status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'REJECTED'
  ) => {
    try {
      const note = status === 'REJECTED' ? (rejectReasons[orderId] || '').trim() || undefined : undefined;
      const res = await apiFetch<{ order: Order }>(`/api/restaurant/orders/${orderId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, ...(note ? { note } : {}) }),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      toast(
        status === 'READY'
          ? 'Order marked Ready — online delivery partners alerted!'
          : `Order updated to ${status}`,
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update order status', 'error');
    }
  };

  const handleToggleBestseller = async (item: MenuItem) => {
    try {
      const next = !item.isBestseller;
      await apiFetch(`/api/restaurant/menu/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isBestseller: next }),
      });
      setMenu((prev) => prev.map((i) => (i.id === item.id ? { ...i, isBestseller: next } : i)));
      toast(`${item.name} ${next ? 'marked' : 'unmarked'} as bestseller`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update item', 'error');
    }
  };

  const handleDeleteDish = async (item: MenuItem) => {
    try {
      await apiFetch(`/api/restaurant/menu/${item.id}`, { method: 'DELETE' });
      setMenu((prev) => prev.filter((i) => i.id !== item.id));
      toast(`${item.name} removed from menu`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to delete item', 'error');
    }
  };

  const handleToggleDish = async (item: MenuItem) => {
    try {
      const next = !item.isAvailable;
      await apiFetch(`/api/restaurant/menu/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable: next }),
      });
      setMenu((prev) => prev.map((i) => (i.id === item.id ? { ...i, isAvailable: next } : i)));
      toast(`${item.name} marked ${next ? 'available' : 'out of stock'}`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update availability', 'error');
    }
  };

  const resetDishForm = () => {
    setEditingDishId(null);
    setDishName('');
    setDishCategory('Main Course');
    setDishDesc('');
    setDishPrice('');
    setDishVeg(true);
    setDishSpice('Medium');
    setDishPrep('20');
    setDishImage('');
  };

  const startEditDish = (item: MenuItem) => {
    setEditingDishId(item.id);
    setDishName(item.name);
    setDishCategory(item.categoryName || 'Main Course');
    setDishDesc(item.description || '');
    setDishPrice(String(item.price));
    setDishVeg(Boolean(item.isVeg));
    setDishSpice(item.spiceLevel || 'Medium');
    setDishPrep(String(item.prepTimeMins || 20));
    setDishImage(item.imageUrl || '');
  };

  const handleExportMenuCsv = () => {
    if (menu.length === 0) {
      toast('No menu items to export yet.', 'info');
      return;
    }
    const slug = (selectedRestaurant?.slug || selectedRestaurant?.name || 'restaurant')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-');
    downloadSafeCsv(
      `khao-ji-menu-${slug}.csv`,
      ['Name', 'Category', 'Price (INR)', 'Veg', 'Spice Level', 'Prep Mins', 'Available', 'Bestseller', 'Description'],
      menu.map((item) => [
        item.name,
        item.categoryName,
        item.price,
        item.isVeg ? 'Veg' : 'Non-Veg',
        item.spiceLevel,
        item.prepTimeMins,
        item.isAvailable ? 'Yes' : 'No',
        item.isBestseller ? 'Yes' : 'No',
        item.description || '',
      ])
    );
    toast('Menu exported to CSV', 'success');
  };

  const handleCreateDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRestId) return;
    setSavingDish(true);
    try {
      const payload = {
        name: dishName.trim(),
        categoryName: dishCategory.trim() || 'Main Course',
        description: dishDesc.trim(),
        imageUrl: dishImage,
        price: Number(dishPrice),
        isVeg: dishVeg,
        spiceLevel: dishSpice,
        prepTimeMins: Number(dishPrep) || 20,
      };
      if (editingDishId) {
        await apiFetch(`/api/restaurant/menu/${editingDishId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setMenu((prev) =>
          prev.map((i) => (i.id === editingDishId ? { ...i, ...payload } : i))
        );
        resetDishForm();
        toast(`${payload.name} updated`, 'success');
      } else {
        const res = await apiFetch<{ item: MenuItem }>(`/api/restaurant/${selectedRestId}/menu`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setMenu((prev) => [res.item, ...prev]);
        resetDishForm();
        toast(`${res.item.name} added to menu`, 'success');
      }
    } catch (err) {
      toast(
        err instanceof Error ? err.message : editingDishId ? 'Unable to update menu item' : 'Unable to add menu item',
        'error'
      );
    } finally {
      setSavingDish(false);
    }
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/onboarding/partner', {
        method: 'POST',
        body: JSON.stringify({
          type: 'RESTAURANT',
          name: applyName,
          businessName: applyKitchen,
          phone: applyPhone,
          email: applyEmail,
          area: applyArea,
        }),
      });
      setApplied(true);
      toast('Kitchen onboarding application saved', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to submit application', 'error');
    }
  };

  if (!authorized) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-8">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#D9480F]">Restaurant Partner Portal</p>
          <h1 className="font-display text-3xl font-bold">Restaurant Owner Dashboard</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Sign in with a Restaurant Owner or Super Admin account to manage live kitchen orders, open/close status, and Cloudinary dish photos.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="px-4 py-2 text-sm font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg"
            >
              Admin login
            </button>
          </div>
        </div>

        <section className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 max-w-xl space-y-4">
          <h2 className="font-display text-xl font-semibold">Apply to onboard your kitchen</h2>
          {applied ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-400">
              Application saved to MongoDB. Super Admin can review it inside the Admin Console.
            </p>
          ) : (
            <form onSubmit={handleApply} className="space-y-3">
              <input
                type="text"
                required
                placeholder="Owner full name"
                value={applyName}
                onChange={(e) => setApplyName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                required
                placeholder="Restaurant / kitchen name"
                value={applyKitchen}
                onChange={(e) => setApplyKitchen(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="tel"
                  required
                  placeholder="10-digit Indian mobile"
                  value={applyPhone}
                  onChange={(e) => setApplyPhone(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="email"
                  required
                  placeholder="Email address"
                  value={applyEmail}
                  onChange={(e) => setApplyEmail(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <input
                type="text"
                required
                placeholder="Locality / area"
                value={applyArea}
                onChange={(e) => setApplyArea(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <button
                type="submit"
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
              >
                Submit application
              </button>
            </form>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#D9480F] inline-flex items-center gap-1.5">
            <ChefHat className="w-4 h-4" />
            Restaurant Operations
          </p>
          <h1 className="font-display text-3xl font-bold mt-1">Restaurant Owner Dashboard</h1>
        </div>
        <div className="flex items-center gap-3">
          {restaurants.length > 0 && (
            <select
              value={selectedRestId}
              onChange={(e) => setSelectedRestId(e.target.value)}
              className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              loadOverview();
              if (selectedRestId) loadMenu(selectedRestId);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {selectedRestaurant && (
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Store className="w-5 h-5 text-[#D9480F]" />
            <div>
              <p className="font-semibold">{selectedRestaurant.name}</p>
              <p className="text-xs text-zinc-500">
                {selectedRestaurant.isOpen ? 'Accepting live orders' : 'Paused — hidden from checkout'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleToggleOpen(selectedRestaurant)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg ${
              selectedRestaurant.isOpen
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {selectedRestaurant.isOpen ? 'Kitchen Open (Click to Pause)' : 'Kitchen Closed (Click to Open)'}
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-6 border-b border-zinc-200 dark:border-zinc-800 text-sm font-medium">
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`pb-3 border-b-2 transition-colors ${
            tab === 'orders'
              ? 'border-[#D9480F] text-[#D9480F]'
              : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          Incoming Orders ({kitchenOrders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('menu')}
          className={`pb-3 border-b-2 transition-colors ${
            tab === 'menu'
              ? 'border-[#D9480F] text-[#D9480F]'
              : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          Menu &amp; Photo Uploads ({menu.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('analytics')}
          className={`pb-3 border-b-2 transition-colors ${
            tab === 'analytics'
              ? 'border-[#D9480F] text-[#D9480F]'
              : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          Analytics &amp; Financials
        </button>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`pb-3 border-b-2 transition-colors ${
            tab === 'settings'
              ? 'border-[#D9480F] text-[#D9480F]'
              : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          Kitchen Settings
        </button>
      </div>

      {tab === 'analytics' && selectedRestaurant ? (
        <RestaurantAnalyticsPanel restaurantId={selectedRestaurant.id} toast={toast} />
      ) : tab === 'settings' && selectedRestaurant ? (
        <RestaurantSettingsPanel
          restaurantId={selectedRestaurant.id}
          initialPrep={selectedRestaurant.avgPrepTimeMins || 25}
          initialMinOrder={selectedRestaurant.minOrderAmount || 0}
          initialRadius={selectedRestaurant.deliveryRadiusKm || 6}
          initialPackaging={selectedRestaurant.packagingFee || 10}
          initialPhone={selectedRestaurant.contactPhone || ''}
          initialOffer={selectedRestaurant.offerBanner || ''}
          toast={toast}
        />
      ) : tab === 'orders' ? (
        <section className="space-y-3">
          {newOrderCount > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 flex items-center justify-between text-xs text-amber-950 dark:text-amber-100">
              <span className="inline-flex items-center gap-2 font-semibold">
                <Bell className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                {newOrderCount} new incoming order{newOrderCount > 1 ? 's' : ''} arrived!
              </span>
              <button
                type="button"
                onClick={() => setNewOrderCount(0)}
                className="underline font-medium"
              >
                Dismiss
              </button>
            </div>
          )}
          {kitchenOrders.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500 text-center">
              No orders for this kitchen yet. Auto-refreshes every 6 seconds.
            </div>
          ) : (
            kitchenOrders.map((order) => {
              const waitedMs = nowMs - new Date(order.createdAt).getTime();
              const isOverdueAccept = order.status === 'PLACED' && waitedMs > 180_000;
              const waitedMins = Math.max(1, Math.floor(waitedMs / 60_000));
              return (
              <div
                key={order.id}
                className={`p-5 rounded-xl bg-white dark:bg-zinc-900 border flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  isOverdueAccept
                    ? 'border-red-400 dark:border-red-700 ring-1 ring-red-200 dark:ring-red-900/60'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="space-y-1">
                  {isOverdueAccept && (
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 px-2.5 py-0.5 rounded-md mb-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Acceptance overdue ({waitedMins} min waiting — please accept or reject now)
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-sm font-semibold">
                      {order.orderNumber} · {formatINR(order.pricing.grandTotal)}
                    </p>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                        order.paymentStatus === 'PAID'
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : order.paymentStatus === 'FAILED'
                          ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                          : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                      }`}
                    >
                      {order.paymentStatus === 'PAID'
                        ? 'UPI Paid ✓'
                        : order.paymentStatus === 'FAILED'
                        ? 'Payment Failed'
                        : 'UPI Verifying'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500">
                    {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                  </p>
                  <p className="text-xs text-zinc-500">
                    Status: <span className="font-medium text-zinc-900 dark:text-zinc-100">{order.status}</span> ·{' '}
                    {order.fulfillmentType}
                    {order.utrReference ? ` · UTR ${order.utrReference}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {order.status === 'PLACED' && (
                    <>
                      <input
                        type="text"
                        placeholder="Reject reason (optional)"
                        value={rejectReasons[order.id] || ''}
                        onChange={(e) =>
                          setRejectReasons((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        className="w-40 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      />
                      <button
                        type="button"
                        onClick={() => handleOrderStatus(order.id, 'ACCEPTED')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOrderStatus(order.id, 'REJECTED')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 border border-red-200 dark:border-red-900 rounded-lg"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </>
                  )}
                  {order.status === 'ACCEPTED' && (
                    <button
                      type="button"
                      onClick={() => handleOrderStatus(order.id, 'PREPARING')}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                    >
                      Start Preparing
                    </button>
                  )}
                  {order.status === 'PREPARING' && (
                    <div className="flex flex-col items-end gap-1">
                      <button
                        type="button"
                        onClick={() => handleOrderStatus(order.id, 'READY')}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                      >
                        Mark Food Ready
                      </button>
                      <span className="text-[10px] text-zinc-500">Alerts delivery partners</span>
                    </div>
                  )}
                </div>
              </div>
              );
            })
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <form
            onSubmit={handleCreateDish}
            className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold inline-flex items-center gap-2">
                {editingDishId ? (
                  <>
                    <Pencil className="w-4 h-4 text-[#D9480F]" /> Edit Dish
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 text-[#D9480F]" /> Add New Dish
                  </>
                )}
              </h2>
              {editingDishId && (
                <button
                  type="button"
                  onClick={resetDishForm}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                >
                  Cancel
                </button>
              )}
            </div>
            <input
              type="text"
              required
              placeholder="Dish name"
              value={dishName}
              onChange={(e) => setDishName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Category"
                value={dishCategory}
                onChange={(e) => setDishCategory(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="number"
                required
                min={1}
                placeholder="Price (₹)"
                value={dishPrice}
                onChange={(e) => setDishPrice(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <textarea
              rows={2}
              placeholder="Short description"
              value={dishDesc}
              onChange={(e) => setDishDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <div className="grid grid-cols-3 gap-2 text-xs">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={dishVeg}
                  onChange={(e) => setDishVeg(e.target.checked)}
                />
                Pure Veg
              </label>
              <select
                value={dishSpice}
                onChange={(e) => setDishSpice(e.target.value as any)}
                className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="Mild">Mild</option>
                <option value="Medium">Medium</option>
                <option value="Spicy">Spicy</option>
                <option value="None">None</option>
              </select>
              <input
                type="number"
                min={5}
                value={dishPrep}
                onChange={(e) => setDishPrep(e.target.value)}
                placeholder="Mins"
                className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <ImageUploadField
              label="Dish photo"
              folder="katora/dishes"
              value={dishImage}
              onChange={setDishImage}
              cloudinaryEnabled={Boolean(health?.integrations?.cloudinary)}
            />
            <button
              type="submit"
              disabled={savingDish}
              className="w-full py-2.5 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg"
            >
              {savingDish
                ? editingDishId
                  ? 'Updating dish...'
                  : 'Saving dish...'
                : editingDishId
                ? 'Update Dish'
                : 'Save Dish'}
            </button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-zinc-500">
                {menu.length} dish{menu.length === 1 ? '' : 'es'} in menu
              </p>
              <button
                type="button"
                onClick={handleExportMenuCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <Download className="w-3.5 h-3.5" /> Export Menu CSV
              </button>
            </div>
            {menu.map((item) => (
              <div
                key={item.id}
                className={`p-4 rounded-xl bg-white dark:bg-zinc-900 border flex items-center justify-between gap-4 ${
                  editingDishId === item.id
                    ? 'border-[#D9480F] ring-1 ring-[#D9480F]/30'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-14 h-14 rounded-lg object-cover shrink-0 border border-zinc-200 dark:border-zinc-800"
                    />
                  ) : null}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <DietMark isVeg={item.isVeg} />
                      <p className="font-medium text-sm truncate">{item.name}</p>
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5 font-mono tabular-nums">
                      {formatINR(item.price)} · {item.categoryName}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleBestseller(item)}
                    title={item.isBestseller ? 'Remove bestseller tag' : 'Mark bestseller'}
                    className={`p-1.5 rounded-lg border ${
                      item.isBestseller
                        ? 'border-amber-300 bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:border-amber-700'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-400'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${item.isBestseller ? 'fill-current' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleDish(item)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg shrink-0 ${
                      item.isAvailable
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    {item.isAvailable ? 'In Stock' : 'Out of Stock'}
                  </button>
                  <button
                    type="button"
                    onClick={() => startEditDish(item)}
                    title="Edit dish"
                    aria-label="Edit dish"
                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-[#D9480F]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteDish(item)}
                    aria-label="Delete dish"
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
