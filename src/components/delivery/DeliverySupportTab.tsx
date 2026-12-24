import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  PhoneCall,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  TRAINING_MODULES,
  type DeliveryOrder,
  type PartnerExtendedProfile,
} from './types';

const ISSUE_OPTIONS = {
  RESTAURANT: [
    'Restaurant closed',
    'Restaurant not responding',
    'Food not ready',
    'Wrong order',
    'Missing items',
    'Restaurant refusing handover',
  ],
  CUSTOMER: [
    'Customer unavailable',
    'Customer not answering calls',
    'Wrong address',
    'Customer refusing order',
    'Location inaccessible',
  ],
  DELIVERY: [
    'Vehicle breakdown',
    'GPS not working',
    'Mobile battery problem',
    'Network issue',
    'Unable to complete delivery',
  ],
  SAFETY: [
    'Accident or emergency',
    'Suspicious delivery request',
    'Unsafe road / weather condition',
    'Harassment or safety incident',
  ],
};

const FAQS = [
  {
    q: 'What happens if I go offline while carrying an active order?',
    a: 'Going offline stops new requests from being assigned to you, but your already accepted active delivery stays assigned until you complete it or support assists you.',
  },
  {
    q: 'Can I mark an order picked up before the restaurant marks it Ready?',
    a: 'No. The platform requires kitchen Ready confirmation before pickup collection except through an authorized support exception.',
  },
  {
    q: 'What if the customer cannot share the 4-digit Delivery OTP?',
    a: 'Do not mark the order delivered. Use the "Failed / Issue" workflow on your active order card to log an exception ticket for support.',
  },
  {
    q: 'How are my delivery earnings calculated?',
    a: 'All earnings are calculated on the backend: Base Fee + Distance Fee + Peak/Rain/Surge bonuses + Tips + Incentives minus disclosed deductions or penalties.',
  },
];

export function DeliverySupportTab({
  activeOrders,
  profile,
  onProfileUpdated,
  toast,
}: {
  activeOrders: DeliveryOrder[];
  profile?: PartnerExtendedProfile;
  onProfileUpdated: () => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [subTab, setSubTab] = useState<'issues' | 'safety' | 'training'>('issues');
  const [group, setGroup] = useState<'RESTAURANT' | 'CUSTOMER' | 'DELIVERY' | 'SAFETY'>('RESTAURANT');
  const [issueType, setIssueType] = useState(ISSUE_OPTIONS.RESTAURANT[0]);
  const [orderId, setOrderId] = useState('');
  const [description, setDescription] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [sosNote, setSosNote] = useState('');
  const [triggeringSos, setTriggeringSos] = useState(false);
  const [sosSentAt, setSosSentAt] = useState<string | null>(null);

  const handleGroupChange = (next: 'RESTAURANT' | 'CUSTOMER' | 'DELIVERY' | 'SAFETY') => {
    setGroup(next);
    setIssueType(ISSUE_OPTIONS[next][0]);
  };

  const submitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const ord = activeOrders.find((o) => o.id === orderId);
      await apiFetch('/api/delivery/support-ticket', {
        method: 'POST',
        body: JSON.stringify({
          orderId: ord?.id,
          orderNumber: ord?.orderNumber,
          group,
          issueType,
          description: description.trim(),
          evidenceUrl: evidenceUrl.trim() || undefined,
        }),
      });
      toast('Support ticket created & routed to the ops desk.', 'success');
      setDescription('');
      setEvidenceUrl('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to create ticket.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const triggerSos = async () => {
    setTriggeringSos(true);
    let coords: { lat?: number; lng?: number } = {};
    if (navigator.geolocation) {
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3000 })
        );
        coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      } catch {
        // optional GPS
      }
    }
    try {
      await apiFetch('/api/delivery/sos', {
        method: 'POST',
        body: JSON.stringify({
          orderId: activeOrders[0]?.id,
          note: sosNote.trim() || 'Emergency SOS triggered by delivery partner.',
          ...coords,
        }),
      });
      setSosSentAt(new Date().toLocaleTimeString('en-IN'));
      setSosNote('');
      toast('URGENT SOS alert sent to Super Admin Safety Desk!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not send SOS alert.', 'error');
    } finally {
      setTriggeringSos(false);
    }
  };

  const completeModule = async (moduleId: string) => {
    try {
      await apiFetch('/api/delivery/training/complete', {
        method: 'POST',
        body: JSON.stringify({ moduleId }),
      });
      toast('Training module marked complete!', 'success');
      onProfileUpdated();
    } catch {
      toast('Could not update training progress.', 'error');
    }
  };

  const completedMods = profile?.completedTrainingModules || [];
  const trainingPct = Math.round((completedMods.length / TRAINING_MODULES.length) * 100);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-3">
        {[
          { id: 'issues', label: 'Report an Issue' },
          { id: 'safety', label: 'Emergency & Safety (SOS)' },
          { id: 'training', label: `Training & Help (${trainingPct}%)` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg ${
              subTab === t.id
                ? t.id === 'safety'
                  ? 'bg-red-600 text-white'
                  : 'bg-[#D9480F] text-white'
                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'issues' && (
        <form onSubmit={submitTicket} className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4 max-w-2xl text-xs">
          <h3 className="font-display text-base font-bold inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#D9480F]" /> Create Support Ticket
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Issue Category</span>
              <select
                value={group}
                onChange={(e) => handleGroupChange(e.target.value as any)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="RESTAURANT">Restaurant-related</option>
                <option value="CUSTOMER">Customer-related</option>
                <option value="DELIVERY">Delivery / Vehicle / App</option>
                <option value="SAFETY">Safety / Accident</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Specific Issue</span>
              <select
                value={issueType}
                onChange={(e) => setIssueType(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                {ISSUE_OPTIONS[group].map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-zinc-500 font-medium">Related Active Order (optional)</span>
            <select
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              <option value="">General / Not order-specific</option>
              {activeOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} — {o.restaurantSnapshot.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-zinc-500 font-medium">Description *</span>
            <textarea
              required
              minLength={5}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain what happened clearly so our support team can assist quickly…"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-zinc-500 font-medium">Evidence Photo / Link (optional)</span>
            <input
              type="url"
              value={evidenceUrl}
              onChange={(e) => setEvidenceUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 text-xs font-semibold text-white bg-[#D9480F] disabled:opacity-60 rounded-lg"
          >
            {submitting ? 'Submitting…' : 'Submit Support Ticket'}
          </button>
        </form>
      )}

      {subTab === 'safety' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="p-6 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 space-y-4">
            <div className="flex items-center gap-2 text-red-800 dark:text-red-300">
              <ShieldAlert className="w-6 h-6" />
              <h3 className="font-display text-lg font-bold">Emergency SOS Alert</h3>
            </div>
            <p className="text-xs text-red-900/80 dark:text-red-200/80">
              Pressing SOS immediately creates an URGENT escalated ticket with your live GPS coordinates (when permitted) and alerts the Admin Safety Desk.
            </p>
            <textarea
              rows={2}
              value={sosNote}
              onChange={(e) => setSosNote(e.target.value)}
              placeholder="Optional note (e.g., accident location, need roadside help)…"
              className="w-full px-3 py-2 text-xs rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-zinc-950"
            />
            <button
              type="button"
              disabled={triggeringSos}
              onClick={triggerSos}
              className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm disabled:opacity-60"
            >
              {triggeringSos ? 'Sending Emergency Alert…' : 'TRIGGER SOS NOW'}
            </button>
            {sosSentAt && (
              <p className="text-xs font-semibold text-red-800 dark:text-red-300">
                SOS dispatched at {sosSentAt}. Stay safe — keep your phone reachable.
              </p>
            )}
          </div>

          <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4 text-xs">
            <h3 className="font-display text-base font-bold">Emergency Contacts &amp; Safety Rules</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <a href="tel:112" className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center gap-2 font-semibold">
                <PhoneCall className="w-4 h-4 text-red-600" /> Police / Emergency: 112
              </a>
              <a
                href={profile?.emergencyContact ? `tel:${profile.emergencyContact}` : 'tel:108'}
                className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center gap-2 font-semibold"
              >
                <PhoneCall className="w-4 h-4 text-emerald-600" />
                {profile?.emergencyContact ? `Contact: ${profile.emergencyContact}` : 'Ambulance: 108'}
              </a>
            </div>
            <ul className="space-y-1.5 text-zinc-600 dark:text-zinc-400 list-disc list-inside">
              <li>Always wear an ISI-certified helmet and follow local traffic signals.</li>
              <li>Pull over safely before calling customers or checking route maps.</li>
              <li>Never share your login password, OTP, or bank details with anyone.</li>
              <li>Report suspicious delivery requests immediately via Safety ticket or SOS.</li>
              <li>Live GPS data is encrypted in transit and restricted to authorized ops staff.</li>
            </ul>
          </div>
        </div>
      )}

      {subTab === 'training' && (
        <div className="space-y-5">
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold inline-flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#D9480F]" /> Partner Training Checklist
              </h3>
              <span className="font-mono text-xs font-bold text-[#D9480F]">
                {completedMods.length}/{TRAINING_MODULES.length} Completed ({trainingPct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
              <div className="h-full bg-emerald-600 transition-all" style={{ width: `${trainingPct}%` }} />
            </div>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {TRAINING_MODULES.map((mod) => {
                const done = completedMods.includes(mod.id);
                return (
                  <div key={mod.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold flex items-center gap-1.5">
                        {done && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                        {mod.title} <span className="text-zinc-400 font-normal">({mod.duration})</span>
                      </p>
                      <p className="text-zinc-500">{mod.summary}</p>
                    </div>
                    {!done ? (
                      <button
                        type="button"
                        onClick={() => completeModule(mod.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#D9480F] text-white font-semibold shrink-0"
                      >
                        Mark Complete
                      </button>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold shrink-0">Done</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs">
            <h3 className="font-display text-base font-bold inline-flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[#D9480F]" /> Frequently Asked Questions
            </h3>
            <div className="space-y-3">
              {FAQS.map((f) => (
                <div key={f.q} className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/40 space-y-1">
                  <p className="font-semibold">{f.q}</p>
                  <p className="text-zinc-600 dark:text-zinc-400">{f.a}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
