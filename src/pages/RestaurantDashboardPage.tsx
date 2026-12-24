import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChefHat, Plus, RefreshCw, Store, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { MenuItem, Order, Restaurant } from '../lib/types';
import { ImageUploadField } from '../components/ImageUploadField';
import { DietMark } from '../components/UI';

export function RestaurantDashboardPage() {
  const { user, health, navigate, toast } = useApp();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedRestId, setSelectedRestId] = useState<string>('');
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'orders' | 'menu'>('orders');

  // New dish form
  const [dishName, setDishName] = useState('');
  const [dishCategory, setDishCategory] = useState('Main Course');
  const [dishDesc, setDishDesc] = useState('');
  const [dishPrice, setDishPrice] = useState('');
  const [dishVeg, setDishVeg] = useState(true);
  const [dishSpice, setDishSpice] = useState<'Mild' | 'Medium' | 'Spicy' | 'None'>('Medium');
  const [dishPrep, setDishPrep] = useState('20');
  const [dishImage, setDishImage] = useState('');
  const [savingDish, setSavingDish] = useState(false);

  // Partner onboarding fallback form
  const [applyName, setApplyName] = useState('');
  const [applyKitchen, setApplyKitchen] = useState('');
  const [applyPhone, setApplyPhone] = useState('');
  const [applyEmail, setApplyEmail] = useState('');
  const [applyArea, setApplyArea] = useState('');
  const [applied, setApplied] = useState(false);

  const authorized = user && ['RESTAURANT_OWNER', 'SUPER_ADMIN'].includes(user.role);

  const loadOverview = useCallback(async () => {
    if (!authorized) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ restaurants: Restaurant[]; orders: Order[] }>(
        '/api/restaurant/overview'
      );
      setRestaurants(res.restaurants);
      setOrders(res.orders);
      setSelectedRestId((prev) => prev || res.restaurants[0]?.id || '');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load kitchen dashboard', 'error');
    } finally {
      setLoading(false);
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
    loadOverview();
  }, [loadOverview]);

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
      const res = await apiFetch<{ order: Order }>(`/api/restaurant/orders/${orderId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      toast(`Order updated to ${status}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update order status', 'error');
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

  const handleCreateDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRestId) return;
    setSavingDish(true);
    try {
      const res = await apiFetch<{ item: MenuItem }>(`/api/restaurant/${selectedRestId}/menu`, {
        method: 'POST',
        body: JSON.stringify({
          name: dishName.trim(),
          categoryName: dishCategory.trim() || 'Main Course',
          description: dishDesc.trim(),
          imageUrl: dishImage,
          price: Number(dishPrice),
          isVeg: dishVeg,
          spiceLevel: dishSpice,
          prepTimeMins: Number(dishPrep) || 20,
        }),
      });
      setMenu((prev) => [res.item, ...prev]);
      setDishName('');
      setDishDesc('');
      setDishPrice('');
      setDishImage('');
      toast(`${res.item.name} added to menu`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to add menu item', 'error');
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
      <div className="flex gap-6 border-b border-zinc-200 dark:border-zinc-800 text-sm font-medium">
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
          Menu & Photo Uploads ({menu.length})
        </button>
      </div>

      {tab === 'orders' ? (
        <section className="space-y-3">
          {kitchenOrders.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500 text-center">
              No orders for this kitchen yet.
            </div>
          ) : (
            kitchenOrders.map((order) => (
              <div
                key={order.id}
                className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <p className="font-mono text-sm font-semibold">
                    {order.orderNumber} · {formatINR(order.pricing.grandTotal)}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                  </p>
                  <p className="text-xs text-zinc-500">
                    Status: <span className="font-medium text-zinc-900 dark:text-zinc-100">{order.status}</span> ·{' '}
                    {order.paymentMethod} ({order.paymentStatus.replace(/_/g, ' ')})
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {order.status === 'PLACED' && (
                    <>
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
                    <button
                      type="button"
                      onClick={() => handleOrderStatus(order.id, 'READY')}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                    >
                      Mark Food Ready
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <form
            onSubmit={handleCreateDish}
            className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4 h-fit"
          >
            <h2 className="font-display text-lg font-semibold inline-flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#D9480F]" /> Add New Dish
            </h2>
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
              {savingDish ? 'Saving dish...' : 'Save Dish'}
            </button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            {menu.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4"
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
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
