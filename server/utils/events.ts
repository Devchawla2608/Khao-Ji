import type { Response } from 'express';

// Lightweight Server-Sent Events hub for real-time order updates inside web & proxy environments.
// Easily bridged to WebSockets / Socket.IO or FCM push notifications in production multi-instance deploys.
const orderSubscribers: Record<string, Set<Response>> = {};

export function subscribeOrderEvents(orderId: string, res: Response) {
  if (!orderSubscribers[orderId]) {
    orderSubscribers[orderId] = new Set();
  }
  orderSubscribers[orderId].add(res);

  res.on('close', () => {
    orderSubscribers[orderId]?.delete(res);
    if (orderSubscribers[orderId]?.size === 0) {
      delete orderSubscribers[orderId];
    }
  });
}

export function emitOrderUpdate(orderId: string, payload: unknown) {
  const subs = orderSubscribers[orderId];
  if (!subs || subs.size === 0) return;
  const serialized = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of subs) {
    try {
      res.write(serialized);
    } catch {
      subs.delete(res);
    }
  }
}
