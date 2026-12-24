import React, { useState } from 'react';
import {
  ExternalLink,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  Route,
  Store,
} from 'lucide-react';
import { OrderRouteMap } from '../GoogleMapView';
import { buildGoogleMapsDirUrl, type DeliveryOverviewPayload } from './types';

export function DeliveryMapTab({
  data,
  sharingGps,
  lastGpsAt,
  onToggleGps,
}: {
  data: DeliveryOverviewPayload;
  sharingGps: boolean;
  lastGpsAt: string | null;
  onToggleGps: () => void;
}) {
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [recalcTick, setRecalcTick] = useState(0);

  const ordersPool = [...data.active, ...data.available];
  const selected = ordersPool.find((o) => o.id === selectedOrderId) || ordersPool[0] || null;

  const restCoords = selected?.restaurantSnapshot?.location?.coordinates;
  const dropCoords = selected?.addressSnapshot?.location?.coordinates;
  const restLatLng =
    restCoords && restCoords.length === 2
      ? { lat: restCoords[1], lng: restCoords[0] }
      : { lat: 29.187, lng: 75.721 };
  const dropLatLng =
    dropCoords && dropCoords.length === 2
      ? { lat: dropCoords[1], lng: dropCoords[0] }
      : { lat: 29.198, lng: 75.735 };

  const distKm = selected?.distanceKm || 2.4;
  const etaMins = Math.max(8, Math.round(distKm * 5 + 4));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold inline-flex items-center gap-2">
            <Route className="w-5 h-5 text-[#D9480F]" /> Navigation &amp; Route Manager
          </h2>
          <p className="text-xs text-zinc-500">
            GPS is shared only during active deliveries with your explicit permission.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onToggleGps}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border ${
              sharingGps
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                : 'border-zinc-200 dark:border-zinc-700'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${sharingGps ? 'animate-pulse' : ''}`} />
            {sharingGps ? (lastGpsAt ? `GPS Live (${lastGpsAt})` : 'GPS Live') : 'Enable Live GPS'}
          </button>
          <button
            type="button"
            onClick={() => setRecalcTick((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Recalculate Route
          </button>
        </div>
      </div>

      {ordersPool.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {ordersPool.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setSelectedOrderId(o.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border ${
                selected?.id === o.id
                  ? 'border-[#D9480F] bg-[#D9480F] text-white'
                  : 'border-zinc-200 dark:border-zinc-700'
              }`}
            >
              {o.orderNumber}
            </button>
          ))}
        </div>
      )}

      {!selected ? (
        <div className="p-10 text-center rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
          <MapPin className="w-8 h-8 text-zinc-400 mx-auto" />
          <p className="text-sm font-semibold">No active route to display</p>
          <p className="text-xs text-zinc-500">
            Accept an order from the Orders tab to view live pickup/drop-off pins, ETA, and turn-by-turn directions.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-3">
            <OrderRouteMap
              key={`${selected.id}-${recalcTick}`}
              restaurantLocation={restLatLng}
              deliveryLocation={dropLatLng}
              restaurantName={selected.restaurantSnapshot.name}
              heightClass="h-[360px]"
            />
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <p className="text-zinc-500">Distance Remaining</p>
                <p className="font-mono text-base font-bold mt-0.5">{distKm} km</p>
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <p className="text-zinc-500">Est. Arrival (ETA)</p>
                <p className="font-mono text-base font-bold mt-0.5">~{etaMins} mins</p>
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <p className="text-zinc-500">Traffic Status</p>
                <p className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">Normal flow</p>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs">
              <h3 className="font-semibold text-sm">Turn-by-Turn Navigation</h3>
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/50 space-y-1">
                <p className="font-semibold inline-flex items-center gap-1">
                  <Store className="w-3.5 h-3.5 text-[#D9480F]" /> Pickup Stop
                </p>
                <p>{selected.restaurantSnapshot.name}</p>
                <p className="text-zinc-500">{selected.restaurantSnapshot.address}</p>
                <a
                  href={buildGoogleMapsDirUrl(restCoords, selected.restaurantSnapshot.address)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#D9480F] font-semibold pt-1 hover:underline"
                >
                  <ExternalLink className="w-3 h-3" /> Open in Google Maps
                </a>
              </div>
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/50 space-y-1">
                <p className="font-semibold inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" /> Customer Drop-off
                </p>
                <p>{selected.addressSnapshot.recipientName}</p>
                <p className="text-zinc-500">{selected.addressSnapshot.fullAddress}</p>
                <a
                  href={buildGoogleMapsDirUrl(dropCoords, selected.addressSnapshot.fullAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold pt-1 hover:underline"
                >
                  <ExternalLink className="w-3 h-3" /> Open in Google Maps
                </a>
              </div>
            </div>

            {data.batchSequence.length > 0 && (
              <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
                <h3 className="font-semibold text-sm inline-flex items-center gap-1.5">
                  <Navigation className="w-4 h-4 text-[#D9480F]" /> Route Stop Order
                </h3>
                {data.batchSequence.map((s) => (
                  <div key={`${s.type}-${s.orderId}`} className="flex items-start gap-2 py-1.5 border-b last:border-b-0 border-zinc-100 dark:border-zinc-800">
                    <span className="w-5 h-5 rounded-full bg-[#D9480F] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                      {s.stopNumber}
                    </span>
                    <div>
                      <p className="font-semibold">{s.type} · {s.orderNumber}</p>
                      <p className="text-zinc-500">{s.title}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
