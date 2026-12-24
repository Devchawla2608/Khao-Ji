import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, MessageSquare, PhoneCall, ShieldAlert } from 'lucide-react';
import { apiFetch, formatDateIST } from '../../lib/api';

interface NotifRow {
  id: string;
  title: string;
  body: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export function DeliveryNotificationsTab({
  emergencyContact,
  onNavigateSupport,
  toast,
}: {
  emergencyContact?: string;
  onNavigateSupport: () => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [items, setItems] = useState<NotifRow[]>([]);
  const [filter, setFilter] = useState<'ALL' | 'ORDER' | 'SYSTEM'>('ALL');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ notifications: NotifRow[] }>('/api/notifications');
      setItems(res.notifications || []);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const markAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      toast('All notifications marked read', 'success');
    } catch {
      toast('Unable to mark notifications read', 'error');
    }
  };

  const filtered = items.filter((n) => {
    if (filter === 'ALL') return true;
    if (filter === 'ORDER') return n.type === 'ORDER';
    return n.type !== 'ORDER';
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {(['ALL', 'ORDER', 'SYSTEM'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                filter === f
                  ? 'bg-[#D9480F] text-white'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
              }`}
            >
              {f === 'ALL' ? 'All Alerts' : f === 'ORDER' ? 'Order Alerts' : 'Account & Payouts'}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={markAllRead}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700"
        >
          <CheckCheck className="w-3.5 h-3.5" /> Mark all read
        </button>
      </div>

      {/* Communication Shortcuts */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <button
          type="button"
          onClick={onNavigateSupport}
          className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-left"
        >
          <MessageSquare className="w-4 h-4 text-[#D9480F] shrink-0" />
          <div>
            <p className="font-semibold">Support Chat &amp; Tickets</p>
            <p className="text-[11px] text-zinc-500">Raise an order or payout issue</p>
          </div>
        </button>
        <a
          href={emergencyContact ? `tel:${emergencyContact}` : 'tel:112'}
          className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
        >
          <PhoneCall className="w-4 h-4 text-emerald-600 shrink-0" />
          <div>
            <p className="font-semibold">Emergency Contact</p>
            <p className="text-[11px] text-zinc-500">{emergencyContact || 'National Helpline 112'}</p>
          </div>
        </a>
        <button
          type="button"
          onClick={onNavigateSupport}
          className="p-3.5 rounded-xl bg-red-50/60 dark:bg-red-950/20 border border-red-200 dark:border-red-900 flex items-center gap-2.5 text-left"
        >
          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
          <div>
            <p className="font-semibold text-red-700 dark:text-red-400">SOS Safety Desk</p>
            <p className="text-[11px] text-zinc-500">Immediate escalation</p>
          </div>
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-zinc-500 py-8 text-center">Loading alerts…</p>
      ) : filtered.length === 0 ? (
        <div className="p-10 text-center rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
          <Bell className="w-6 h-6 text-zinc-400 mx-auto" />
          <p className="text-xs text-zinc-500">No notifications in this category yet.</p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
          {filtered.map((n) => (
            <div key={n.id} className={`p-4 text-xs flex items-start justify-between gap-3 ${!n.isRead ? 'bg-orange-50/40 dark:bg-orange-950/15' : ''}`}>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#D9480F]" />}
                  <span className="font-semibold text-sm">{n.title}</span>
                </div>
                <p className="text-zinc-600 dark:text-zinc-400">{n.body}</p>
              </div>
              <span className="text-[11px] text-zinc-400 whitespace-nowrap">{formatDateIST(n.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
