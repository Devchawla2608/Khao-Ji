import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Boxes,
  Copy,
  Download,
  FolderKanban,
  Layers,
  Pencil,
  Plus,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../../lib/api';
import type { CustomizationGroup, MenuItem, Restaurant } from '../../lib/types';
import { ImageUploadField } from '../ImageUploadField';
import { DietMark } from '../UI';
import { downloadSafeCsv } from '../AdminFinancePanels';
import type { FoodItemExtended, IngredientRecord, MenuCategoryRecord, StockLogEntry } from './types';

type EnrichedItem = MenuItem & { ext: FoodItemExtended };

export function RestaurantMenuTab({
  restaurant,
  cloudinaryEnabled,
  toast,
}: {
  restaurant: Restaurant;
  cloudinaryEnabled: boolean;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [subTab, setSubTab] = useState<'items' | 'categories' | 'bulk' | 'inventory'>('items');
  const [items, setItems] = useState<EnrichedItem[]>([]);
  const [categories, setCategories] = useState<MenuCategoryRecord[]>([]);
  const [ingredients, setIngredients] = useState<IngredientRecord[]>([]);
  const [logs, setLogs] = useState<StockLogEntry[]>([]);
  const [lowStockItems, setLowStockItems] = useState<{ id: string; name: string; stockQty: number | null; threshold: number }[]>([]);
  const [lowStockIngredients, setLowStockIngredients] = useState<IngredientRecord[]>([]);

  // Dish editor
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dishName, setDishName] = useState('');
  const [dishCategory, setDishCategory] = useState('Main Course');
  const [dishDesc, setDishDesc] = useState('');
  const [dishPrice, setDishPrice] = useState('');
  const [dishDiscountPrice, setDishDiscountPrice] = useState('');
  const [dishVeg, setDishVeg] = useState(true);
  const [dishRecommended, setDishRecommended] = useState(false);
  const [dishSpice, setDishSpice] = useState<'Mild' | 'Medium' | 'Spicy' | 'None'>('Medium');
  const [dishPrep, setDishPrep] = useState('20');
  const [dishTax, setDishTax] = useState('5');
  const [dishPack, setDishPack] = useState('10');
  const [dishServing, setDishServing] = useState('1 plate');
  const [dishPortion, setDishPortion] = useState('Serves 1');
  const [dishIngredients, setDishIngredients] = useState('');
  const [dishAllergens, setDishAllergens] = useState('');
  const [dishCalories, setDishCalories] = useState('');
  const [dishTags, setDishTags] = useState('');
  const [dishStation, setDishStation] = useState<FoodItemExtended['station']>('CURRY');
  const [dishStock, setDishStock] = useState('');
  const [dishLowThreshold, setDishLowThreshold] = useState('5');
  const [dishImage, setDishImage] = useState('');
  const [savingDish, setSavingDish] = useState(false);

  // Customization editor modal
  const [custItem, setCustItem] = useState<EnrichedItem | null>(null);
  const [custGroups, setCustGroups] = useState<CustomizationGroup[]>([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupType, setNewGroupType] = useState<'SINGLE' | 'MULTI'>('SINGLE');
  const [newGroupReq, setNewGroupReq] = useState(false);

  // Categories form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catImage, setCatImage] = useState('');

  // Bulk ops
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkPricePct, setBulkPricePct] = useState('10');
  const [bulkPriceFlat, setBulkPriceFlat] = useState('20');
  const [bulkCategory, setBulkCategory] = useState('Main Course');

  // Ingredients form
  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState('kg');
  const [ingStock, setIngStock] = useState('10');
  const [ingMin, setIngMin] = useState('2');
  const [ingAdjQty, setIngAdjQty] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    try {
      const [mRes, cRes, iRes] = await Promise.all([
        apiFetch<{ items: EnrichedItem[] }>(`/api/restaurant/${restaurant.id}/menu-extended`),
        apiFetch<{ categories: MenuCategoryRecord[] }>(`/api/restaurant/${restaurant.id}/categories`),
        apiFetch<{
          ingredients: IngredientRecord[];
          logs: StockLogEntry[];
          lowStockItems: any[];
          lowStockIngredients: IngredientRecord[];
        }>(`/api/restaurant/${restaurant.id}/inventory`),
      ]);
      setItems(mRes.items || []);
      setCategories(cRes.categories || []);
      setIngredients(iRes.ingredients || []);
      setLogs(iRes.logs || []);
      setLowStockItems(iRes.lowStockItems || []);
      setLowStockIngredients(iRes.lowStockIngredients || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load menu data', 'error');
    }
  }, [restaurant.id, toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const resetForm = () => {
    setEditingId(null);
    setDishName('');
    setDishCategory('Main Course');
    setDishDesc('');
    setDishPrice('');
    setDishDiscountPrice('');
    setDishVeg(true);
    setDishRecommended(false);
    setDishSpice('Medium');
    setDishPrep('20');
    setDishTax('5');
    setDishPack('10');
    setDishServing('1 plate');
    setDishPortion('Serves 1');
    setDishIngredients('');
    setDishAllergens('');
    setDishCalories('');
    setDishTags('');
    setDishStation('CURRY');
    setDishStock('');
    setDishLowThreshold('5');
    setDishImage('');
  };

  const startEdit = (item: EnrichedItem) => {
    setEditingId(item.id);
    setDishName(item.name);
    setDishCategory(item.categoryName || 'Main Course');
    setDishDesc(item.description || '');
    setDishPrice(String(item.price));
    setDishDiscountPrice(item.ext?.discountedPrice ? String(item.ext.discountedPrice) : '');
    setDishVeg(Boolean(item.isVeg));
    setDishRecommended(Boolean(item.ext?.isRecommended));
    setDishSpice(item.spiceLevel || 'Medium');
    setDishPrep(String(item.prepTimeMins || 20));
    setDishTax(String(item.ext?.taxPercent ?? 5));
    setDishPack(String(item.ext?.packagingCharge ?? 10));
    setDishServing(item.ext?.servingSize || '1 plate');
    setDishPortion(item.ext?.portionInfo || 'Serves 1');
    setDishIngredients(item.ext?.ingredients || '');
    setDishAllergens(item.ext?.allergens || '');
    setDishCalories(item.ext?.nutrition?.calories ? String(item.ext.nutrition.calories) : '');
    setDishTags((item.ext?.tags || []).join(', '));
    setDishStation(item.ext?.station || 'CURRY');
    setDishStock(item.ext?.stockQty === null || item.ext?.stockQty === undefined ? '' : String(item.ext.stockQty));
    setDishLowThreshold(String(item.ext?.lowStockThreshold ?? 5));
    setDishImage(item.imageUrl || '');
    setSubTab('items');
  };

  const handleSaveDish = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDish(true);
    try {
      const basePayload = {
        name: dishName.trim(),
        categoryName: dishCategory.trim() || 'Main Course',
        description: dishDesc.trim(),
        imageUrl: dishImage,
        price: Number(dishPrice),
        isVeg: dishVeg,
        spiceLevel: dishSpice,
        prepTimeMins: Number(dishPrep) || 20,
      };
      let targetId = editingId;
      if (editingId) {
        await apiFetch(`/api/restaurant/menu/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(basePayload),
        });
      } else {
        const res = await apiFetch<{ item: MenuItem }>(`/api/restaurant/${restaurant.id}/menu`, {
          method: 'POST',
          body: JSON.stringify(basePayload),
        });
        targetId = res.item.id;
      }
      if (targetId) {
        await apiFetch(`/api/restaurant/menu/${targetId}/extended`, {
          method: 'PATCH',
          body: JSON.stringify({
            discountedPrice: Number(dishDiscountPrice) || 0,
            isRecommended: dishRecommended,
            taxPercent: Number(dishTax) || 0,
            packagingCharge: Number(dishPack) || 0,
            servingSize: dishServing.trim(),
            portionInfo: dishPortion.trim(),
            ingredients: dishIngredients.trim(),
            allergens: dishAllergens.trim(),
            ...(dishCalories ? { nutrition: { calories: Number(dishCalories) || 0 } } : {}),
            tags: dishTags.split(',').map((t) => t.trim()).filter(Boolean),
            station: dishStation,
            stockQty: dishStock.trim() === '' ? null : Math.max(0, Number(dishStock)),
            lowStockThreshold: Math.max(0, Number(dishLowThreshold) || 5),
          }),
        });
      }
      resetForm();
      await loadAll();
      toast(editingId ? 'Dish updated!' : 'Dish added to menu!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save dish', 'error');
    } finally {
      setSavingDish(false);
    }
  };

  const toggleItem = async (item: EnrichedItem, field: 'isAvailable' | 'isBestseller') => {
    try {
      await apiFetch(`/api/restaurant/menu/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: !item[field] }),
      });
      await loadAll();
    } catch {
      toast('Could not update dish', 'error');
    }
  };

  const duplicateItem = async (itemId: string) => {
    try {
      await apiFetch(`/api/restaurant/${restaurant.id}/menu/bulk`, {
        method: 'POST',
        body: JSON.stringify({ action: 'DUPLICATE', itemIds: [itemId] }),
      });
      await loadAll();
      toast('Dish duplicated!', 'success');
    } catch {
      toast('Could not duplicate dish', 'error');
    }
  };

  const deleteItem = async (itemId: string) => {
    try {
      await apiFetch(`/api/restaurant/menu/${itemId}`, { method: 'DELETE' });
      await loadAll();
      toast('Dish deleted', 'info');
    } catch {
      toast('Could not delete dish', 'error');
    }
  };

  const openCustomizations = (item: EnrichedItem) => {
    setCustItem(item);
    setCustGroups(Array.isArray(item.customizations) ? JSON.parse(JSON.stringify(item.customizations)) : []);
  };

  const addCustGroup = () => {
    if (!newGroupName.trim()) return;
    setCustGroups((prev) => [
      ...prev,
      {
        id: `grp-${Date.now()}`,
        name: newGroupName.trim(),
        type: newGroupType,
        isRequired: newGroupReq,
        maxSelect: newGroupType === 'SINGLE' ? 1 : 3,
        options: [{ label: 'Regular', priceDelta: 0, isVeg: true }],
      },
    ]);
    setNewGroupName('');
  };

  const saveCustomizations = async () => {
    if (!custItem) return;
    try {
      await apiFetch(`/api/restaurant/menu/${custItem.id}/customizations`, {
        method: 'PATCH',
        body: JSON.stringify({ customizations: custGroups }),
      });
      setCustItem(null);
      await loadAll();
      toast('Customization groups saved!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save customizations', 'error');
    }
  };

  // Categories handlers
  const handleCreateCat = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/restaurant/${restaurant.id}/categories`, {
        method: 'POST',
        body: JSON.stringify({ name: catName.trim(), description: catDesc.trim(), imageUrl: catImage }),
      });
      setCatName('');
      setCatDesc('');
      setCatImage('');
      await loadAll();
      toast('Category created', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create category', 'error');
    }
  };

  const moveCategory = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= categories.length) return;
    const next = [...categories];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setCategories(next);
    await apiFetch(`/api/restaurant/${restaurant.id}/categories/reorder`, {
      method: 'POST',
      body: JSON.stringify({ orderedIds: next.map((c) => c.id) }),
    });
  };

  // Bulk handlers
  const runBulk = async (body: Record<string, unknown>, label: string) => {
    if (selectedIds.length === 0 && body.action !== 'IMPORT') {
      toast('Select at least one dish first.', 'error');
      return;
    }
    try {
      const res = await apiFetch<{ affected: number }>(`/api/restaurant/${restaurant.id}/menu/bulk`, {
        method: 'POST',
        body: JSON.stringify({ ...body, itemIds: selectedIds }),
      });
      await loadAll();
      toast(`${label}: ${res.affected} item(s) updated`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Bulk action failed', 'error');
    }
  };

  const handleCsvImport = async (file?: File | null) => {
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const dataLines = lines[0]?.toLowerCase().includes('name') ? lines.slice(1) : lines;
    const rows = dataLines.slice(0, 100).map((line) => {
      const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      return {
        name: cols[0] || 'Imported Dish',
        categoryName: cols[1] || 'Main Course',
        price: Math.max(1, Number(cols[2]) || 100),
        isVeg: (cols[3] || 'veg').toLowerCase() !== 'non-veg' && (cols[3] || 'true').toLowerCase() !== 'false',
        description: cols[4] || '',
      };
    });
    if (rows.length === 0) {
      toast('No valid rows found in CSV.', 'error');
      return;
    }
    await runBulk({ action: 'IMPORT', rows }, 'CSV Imported');
  };

  const exportMenuCsv = () => {
    downloadSafeCsv(
      `khao-ji-menu-${restaurant.slug || restaurant.id}.csv`,
      ['Name', 'Category', 'Price', 'Veg', 'Description', 'Available', 'Bestseller', 'Stock', 'Station'],
      items.map((i) => [
        i.name,
        i.categoryName,
        i.price,
        i.isVeg ? 'Veg' : 'Non-Veg',
        i.description || '',
        i.isAvailable ? 'Yes' : 'No',
        i.isBestseller ? 'Yes' : 'No',
        i.ext?.stockQty ?? 'Unlimited',
        i.ext?.station || 'CURRY',
      ])
    );
    toast('Menu exported to CSV', 'success');
  };

  // Inventory handlers
  const handleAddIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/restaurant/${restaurant.id}/ingredients`, {
        method: 'POST',
        body: JSON.stringify({
          name: ingName.trim(),
          unit: ingUnit.trim() || 'kg',
          currentStock: Number(ingStock) || 0,
          minStock: Number(ingMin) || 2,
        }),
      });
      setIngName('');
      await loadAll();
      toast('Ingredient added', 'success');
    } catch {
      toast('Could not add ingredient', 'error');
    }
  };

  const adjustIngredient = async (ingId: string, action: 'RESTOCK' | 'CONSUME' | 'WASTAGE') => {
    const qty = Number(ingAdjQty[ingId] || '1') || 1;
    await apiFetch(`/api/restaurant/${restaurant.id}/ingredients/${ingId}/adjust`, {
      method: 'POST',
      body: JSON.stringify({ action, qty, reason: `${action} logged in dashboard` }),
    });
    await loadAll();
    toast(`Ingredient ${action.toLowerCase()} logged`, 'success');
  };

  const lowAlertsCount = lowStockItems.length + lowStockIngredients.length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-xs font-medium">
          {[
            ['items', `Food Items (${items.length})`, Layers],
            ['categories', `Categories (${categories.length})`, FolderKanban],
            ['bulk', 'Bulk Import / Export', Upload],
            ['inventory', `Inventory & Stock${lowAlertsCount > 0 ? ` (${lowAlertsCount} low)` : ''}`, Boxes],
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
        <button type="button" onClick={exportMenuCsv} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700">
          <Download className="w-3.5 h-3.5" /> Export Menu CSV
        </button>
      </div>

      {/* FOOD ITEMS */}
      {subTab === 'items' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleSaveDish} className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">{editingId ? 'Edit Dish' : 'Add Food Item'}</h3>
              {editingId && <button type="button" onClick={resetForm} className="text-zinc-500 underline">Cancel</button>}
            </div>
            <input type="text" required placeholder="Dish name *" value={dishName} onChange={(e) => setDishName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            <div className="grid grid-cols-2 gap-2">
              <select value={dishCategory} onChange={(e) => setDishCategory(e.target.value)} className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                {Array.from(new Set([...categories.map((c) => c.name), 'Main Course'])).map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
              <select value={dishStation} onChange={(e) => setDishStation(e.target.value as any)} className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                {['TANDOOR', 'CURRY', 'BIRYANI', 'CHINESE', 'BEVERAGE', 'DESSERT', 'PACKING'].map((s) => (
                  <option key={s} value={s}>{s} station</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" required min={1} placeholder="Regular Price ₹ *" value={dishPrice} onChange={(e) => setDishPrice(e.target.value)} className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} placeholder="Discounted ₹ (opt)" value={dishDiscountPrice} onChange={(e) => setDishDiscountPrice(e.target.value)} className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            </div>
            <textarea rows={2} placeholder="Food description" value={dishDesc} onChange={(e) => setDishDesc(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            <div className="grid grid-cols-3 gap-2">
              <input type="number" min={0} placeholder="Prep min" value={dishPrep} onChange={(e) => setDishPrep(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} max={28} placeholder="Tax %" value={dishTax} onChange={(e) => setDishTax(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} placeholder="Pack ₹" value={dishPack} onChange={(e) => setDishPack(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="text" placeholder="Serving size (e.g. 350g)" value={dishServing} onChange={(e) => setDishServing(e.target.value)} className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="text" placeholder="Portion (Serves 1-2)" value={dishPortion} onChange={(e) => setDishPortion(e.target.value)} className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} placeholder="Stock qty (blank = ∞)" value={dishStock} onChange={(e) => setDishStock(e.target.value)} className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} placeholder="Low stock alert" value={dishLowThreshold} onChange={(e) => setDishLowThreshold(e.target.value)} className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            </div>
            <input type="text" placeholder="Ingredients (comma-separated)" value={dishIngredients} onChange={(e) => setDishIngredients(e.target.value)} className="w-full px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" placeholder="Allergens (nuts, dairy)" value={dishAllergens} onChange={(e) => setDishAllergens(e.target.value)} className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <input type="number" min={0} placeholder="Calories (opt)" value={dishCalories} onChange={(e) => setDishCalories(e.target.value)} className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            </div>
            <input type="text" placeholder="Tags (e.g. Spicy, Jain, Chef Special)" value={dishTags} onChange={(e) => setDishTags(e.target.value)} className="w-full px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={dishVeg} onChange={(e) => setDishVeg(e.target.checked)} className="accent-emerald-600" /> Veg</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={dishRecommended} onChange={(e) => setDishRecommended(e.target.checked)} className="accent-[#D9480F]" /> Recommended</label>
              <select value={dishSpice} onChange={(e) => setDishSpice(e.target.value as any)} className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                <option value="Mild">Mild</option><option value="Medium">Medium</option><option value="Spicy">Spicy</option><option value="None">None</option>
              </select>
            </div>
            <ImageUploadField label="Dish Photo" folder="katora/dishes" value={dishImage} onChange={setDishImage} cloudinaryEnabled={cloudinaryEnabled} />
            <button type="submit" disabled={savingDish} className="w-full py-2.5 font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg disabled:opacity-60">
              {savingDish ? 'Saving...' : editingId ? 'Update Dish' : 'Add Dish to Menu'}
            </button>
          </form>

          <div className="lg:col-span-2 space-y-2.5">
            {items.map((item) => {
              const isLow = item.ext?.stockQty !== null && item.ext?.stockQty !== undefined && item.ext.stockQty <= (item.ext.lowStockThreshold ?? 5);
              return (
                <div key={item.id} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {item.imageUrl ? <img src={item.imageUrl} alt={item.name} className="w-14 h-14 rounded-lg object-cover shrink-0 border border-zinc-200 dark:border-zinc-700" /> : null}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <DietMark isVeg={item.isVeg} />
                        <p className="font-semibold text-sm truncate">{item.name}</p>
                        {item.ext?.isRecommended && <span className="text-[10px] px-1.5 py-0.5 rounded bg-orange-50 text-[#D9480F] dark:bg-orange-950/40 font-semibold">Recommended</span>}
                        {isLow && <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-50 text-red-700 dark:bg-red-950/40 font-semibold">Low stock: {item.ext.stockQty}</span>}
                      </div>
                      <p className="text-xs text-zinc-500 font-mono">
                        {formatINR(item.price)}
                        {item.ext?.discountedPrice ? ` (Offer ${formatINR(item.ext.discountedPrice)})` : ''} · {item.categoryName} · {item.ext?.station || 'CURRY'}
                        {item.customizations?.length ? ` · ${item.customizations.length} custom grp` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button type="button" onClick={() => openCustomizations(item)} title="Customizations" className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:text-[#D9480F]">
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => toggleItem(item, 'isBestseller')} title="Toggle Bestseller" className={`p-1.5 rounded-lg border ${item.isBestseller ? 'border-amber-300 bg-amber-50 text-amber-600 dark:bg-amber-950/40' : 'border-zinc-200 dark:border-zinc-700 text-zinc-400'}`}>
                      <Star className={`w-3.5 h-3.5 ${item.isBestseller ? 'fill-current' : ''}`} />
                    </button>
                    <button type="button" onClick={() => toggleItem(item, 'isAvailable')} className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg ${item.isAvailable ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800'}`}>
                      {item.isAvailable ? 'In Stock' : 'Paused'}
                    </button>
                    <button type="button" onClick={() => duplicateItem(item.id)} title="Duplicate" className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500">
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => startEdit(item)} title="Edit" className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-[#D9480F]">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => deleteItem(item.id)} title="Delete" className="p-1.5 text-zinc-400 hover:text-red-600">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* CATEGORIES */}
      {subTab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateCat} className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit text-xs">
            <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#D9480F]" /> Create Category
            </h3>
            <input type="text" required placeholder="Category name (e.g. Biryani)" value={catName} onChange={(e) => setCatName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            <input type="text" placeholder="Short description" value={catDesc} onChange={(e) => setCatDesc(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            <input type="url" placeholder="Category image URL (optional)" value={catImage} onChange={(e) => setCatImage(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            <button type="submit" className="w-full py-2 font-semibold text-white bg-[#D9480F] rounded-lg">Add Category</button>
          </form>
          <div className="lg:col-span-2 space-y-2">
            {categories.map((cat, idx) => (
              <div key={cat.id} className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-sm">{idx + 1}. {cat.name}</p>
                  {cat.description && <p className="text-zinc-500">{cat.description}</p>}
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => moveCategory(idx, -1)} disabled={idx === 0} className="p-1.5 rounded border border-zinc-200 dark:border-zinc-700 disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => moveCategory(idx, 1)} disabled={idx === categories.length - 1} className="p-1.5 rounded border border-zinc-200 dark:border-zinc-700 disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/restaurant/${restaurant.id}/categories/${cat.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !cat.isActive }) });
                      await loadAll();
                    }}
                    className={`px-2.5 py-1 rounded font-semibold ${cat.isActive ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800'}`}
                  >
                    {cat.isActive ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/restaurant/${restaurant.id}/categories/${cat.id}`, { method: 'DELETE' });
                      await loadAll();
                    }}
                    className="p-1.5 text-zinc-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BULK OPERATIONS */}
      {subTab === 'bulk' && (
        <div className="space-y-4">
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-sm">Import Menu from CSV</p>
              <p className="text-zinc-500">Format: Name, Category, Price, Veg/Non-Veg, Description (max 100 rows)</p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-[#D9480F] rounded-lg cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Upload CSV
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => handleCsvImport(e.target.files?.[0])} />
            </label>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-sm">Bulk Update Selected ({selectedIds.length})</p>
              <button type="button" onClick={() => setSelectedIds(selectedIds.length === items.length ? [] : items.map((i) => i.id))} className="underline text-[#D9480F] font-medium">
                {selectedIds.length === items.length ? 'Deselect all' : 'Select all'}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => runBulk({ action: 'AVAILABILITY', isAvailable: true }, 'Enabled')} className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold">Mark Available</button>
              <button type="button" onClick={() => runBulk({ action: 'AVAILABILITY', isAvailable: false }, 'Paused')} className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold">Mark Unavailable</button>
              <div className="flex items-center gap-1">
                <input type="number" value={bulkPricePct} onChange={(e) => setBulkPricePct(e.target.value)} className="w-16 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono" />
                <button type="button" onClick={() => runBulk({ action: 'PRICE_PERCENT', amount: Number(bulkPricePct) }, 'Price % updated')} className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 font-medium">Apply %</button>
              </div>
              <div className="flex items-center gap-1">
                <input type="number" value={bulkPriceFlat} onChange={(e) => setBulkPriceFlat(e.target.value)} className="w-16 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono" />
                <button type="button" onClick={() => runBulk({ action: 'PRICE_FLAT', amount: Number(bulkPriceFlat) }, 'Price ₹ updated')} className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 font-medium">Add ₹</button>
              </div>
              <div className="flex items-center gap-1">
                <select value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                  {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
                <button type="button" onClick={() => runBulk({ action: 'CATEGORY', categoryName: bulkCategory }, 'Category updated')} className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 font-medium">Move Category</button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-2">
              {items.map((item) => {
                const checked = selectedIds.includes(item.id);
                return (
                  <label key={item.id} className={`p-2.5 rounded-lg border flex items-center gap-2 cursor-pointer ${checked ? 'border-[#D9480F] bg-[#D9480F]/5' : 'border-zinc-200 dark:border-zinc-800'}`}>
                    <input type="checkbox" checked={checked} onChange={() => setSelectedIds((prev) => checked ? prev.filter((id) => id !== item.id) : [...prev, item.id])} className="accent-[#D9480F]" />
                    <span className="truncate font-medium">{item.name}</span>
                    <span className="ml-auto font-mono text-zinc-500">{formatINR(item.price)}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* INVENTORY & INGREDIENTS */}
      {subTab === 'inventory' && (
        <div className="space-y-5">
          {lowAlertsCount > 0 && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs text-amber-950 dark:text-amber-100 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span><strong>Low-stock alert:</strong> {lowStockItems.length} dish(es) and {lowStockIngredients.length} ingredient(s) are at or below minimum stock.</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form onSubmit={handleAddIngredient} className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit text-xs">
              <h3 className="font-display text-base font-semibold">Add Ingredient</h3>
              <input type="text" required placeholder="Ingredient (e.g. Paneer)" value={ingName} onChange={(e) => setIngName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <div className="grid grid-cols-3 gap-2">
                <input type="text" placeholder="Unit" value={ingUnit} onChange={(e) => setIngUnit(e.target.value)} className="px-2 py-2 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                <input type="number" min={0} placeholder="Stock" value={ingStock} onChange={(e) => setIngStock(e.target.value)} className="px-2 py-2 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                <input type="number" min={0} placeholder="Min" value={ingMin} onChange={(e) => setIngMin(e.target.value)} className="px-2 py-2 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </div>
              <button type="submit" className="w-full py-2 font-semibold text-white bg-[#D9480F] rounded-lg">Add Ingredient</button>
            </form>

            <div className="lg:col-span-2 space-y-2.5">
              {ingredients.length === 0 ? (
                <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 text-center">
                  No ingredients tracked yet. Add raw materials to log consumption &amp; wastage.
                </div>
              ) : (
                ingredients.map((ing) => (
                  <div key={ing.id} className={`p-4 rounded-xl bg-white dark:bg-zinc-900 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${ing.currentStock <= ing.minStock ? 'border-amber-400' : 'border-zinc-200 dark:border-zinc-800'}`}>
                    <div>
                      <p className="font-semibold text-sm">{ing.name} — <span className="font-mono">{ing.currentStock} {ing.unit}</span></p>
                      <p className="text-zinc-500">Min: {ing.minStock} · Consumed: {ing.consumedTotal} · Wasted: {ing.wastedTotal}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input type="number" min={0.1} step="0.5" placeholder="Qty" value={ingAdjQty[ing.id] || ''} onChange={(e) => setIngAdjQty((p) => ({ ...p, [ing.id]: e.target.value }))} className="w-16 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono" />
                      <button type="button" onClick={() => adjustIngredient(ing.id, 'RESTOCK')} className="px-2 py-1 rounded bg-emerald-700 text-white font-semibold">+ Stock</button>
                      <button type="button" onClick={() => adjustIngredient(ing.id, 'CONSUME')} className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700">Use</button>
                      <button type="button" onClick={() => adjustIngredient(ing.id, 'WASTAGE')} className="px-2 py-1 rounded border border-red-200 text-red-700">Waste</button>
                    </div>
                  </div>
                ))
              )}

              {logs.length > 0 && (
                <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
                  <p className="font-semibold text-sm">Recent Stock Adjustment History</p>
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-56 overflow-y-auto">
                    {logs.slice(0, 15).map((l) => (
                      <div key={l.id} className="py-1.5 flex items-center justify-between gap-2">
                        <span><strong>{l.targetName}</strong> · {l.reason}</span>
                        <span className={`font-mono ${l.change >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                          {l.change >= 0 ? `+${l.change}` : l.change} · {formatDateIST(l.at)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Customization Groups Modal */}
      {custItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4 border border-zinc-200 dark:border-zinc-700 text-xs">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold">Customizations — {custItem.name}</h3>
                <p className="text-zinc-500">Add size, crust, extra cheese, spice level, toppings, or beverage add-ons.</p>
              </div>
              <button type="button" onClick={() => setCustItem(null)} className="text-lg text-zinc-400">×</button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input type="text" placeholder="Group name (e.g. Crust / Add-ons)" value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} className="flex-1 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              <select value={newGroupType} onChange={(e) => setNewGroupType(e.target.value as any)} className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                <option value="SINGLE">Single choice</option>
                <option value="MULTI">Multiple choice</option>
              </select>
              <label className="flex items-center gap-1.5 px-2"><input type="checkbox" checked={newGroupReq} onChange={(e) => setNewGroupReq(e.target.checked)} className="accent-[#D9480F]" /> Mandatory</label>
              <button type="button" onClick={addCustGroup} className="px-3 py-2 font-semibold text-white bg-[#D9480F] rounded-lg">Add Group</button>
            </div>
            <div className="space-y-3">
              {custGroups.map((g, gi) => (
                <div key={g.id} className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm">{g.name} ({g.type}, {g.isRequired ? 'Required' : 'Optional'}, max {g.maxSelect})</span>
                    <button type="button" onClick={() => setCustGroups((prev) => prev.filter((_, idx) => idx !== gi))} className="text-red-600">Remove</button>
                  </div>
                  {g.options.map((opt, oi) => (
                    <div key={oi} className="flex items-center gap-2">
                      <input type="text" value={opt.label} onChange={(e) => setCustGroups((prev) => prev.map((grp, x) => x === gi ? { ...grp, options: grp.options.map((o, y) => y === oi ? { ...o, label: e.target.value } : o) } : grp))} className="flex-1 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                      <input type="number" min={0} value={opt.priceDelta} onChange={(e) => setCustGroups((prev) => prev.map((grp, x) => x === gi ? { ...grp, options: grp.options.map((o, y) => y === oi ? { ...o, priceDelta: Number(e.target.value) || 0 } : o) } : grp))} className="w-20 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono" placeholder="+₹" />
                      <button type="button" onClick={() => setCustGroups((prev) => prev.map((grp, x) => x === gi ? { ...grp, options: grp.options.filter((_, y) => y !== oi) } : grp))} className="text-zinc-400 hover:text-red-600">×</button>
                    </div>
                  ))}
                  <button type="button" onClick={() => setCustGroups((prev) => prev.map((grp, x) => x === gi ? { ...grp, options: [...grp.options, { label: 'New Option', priceDelta: 0, isVeg: true }] } : grp))} className="text-[#D9480F] font-semibold">
                    + Add Option
                  </button>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCustItem(null)} className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700">Cancel</button>
              <button type="button" onClick={saveCustomizations} className="px-4 py-2 font-semibold text-white bg-[#D9480F] rounded-lg">Save Customizations</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
