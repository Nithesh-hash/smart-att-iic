/**
 * Client-Side Burst & Offline-Tolerant Scan Retry Buffer
 * Queues scans locally with client_scan_id, retries transient network/5xx errors with exponential backoff,
 * deduplicates identical pending `(eventId, regNo)` entries, and flushes via `/api/scanner/events/:eventId/scan-batch`.
 */

import { apiRequest } from './apiClient';

const SCAN_QUEUE_KEY = 'smart_att_pending_scan_queue_v1';
let flushTimer = null;
let isFlushing = false;

function readQueue() {
  try {
    const raw = localStorage.getItem(SCAN_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(queue) {
  try {
    localStorage.setItem(SCAN_QUEUE_KEY, JSON.stringify(queue));
  } catch (e) {
    console.warn('Scan queue write warning:', e);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_scan_queue_updated', {
      detail: { count: queue.length, queue }
    }));
  }
}

export function getPendingScansCount(eventId = null) {
  const q = readQueue();
  return eventId ? q.filter((item) => item.eventId === eventId).length : q.length;
}

export function enqueueScanForRetry(scanItem) {
  const queue = readQueue();
  const key = `${scanItem.eventId}__${String(scanItem.regNo || '').toUpperCase()}`;
  if (queue.some((q) => `${q.eventId}__${String(q.regNo || '').toUpperCase()}` === key)) {
    return queue.length;
  }

  queue.push({
    ...scanItem,
    client_scan_id: scanItem.client_scan_id || `cs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    retryCount: 0,
    queuedAt: new Date().toISOString()
  });
  writeQueue(queue);
  scheduleQueueFlush(1500);
  return queue.length;
}

export function scheduleQueueFlush(delayMs = 2000) {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushPendingScanQueue().catch(() => {});
  }, delayMs);
}

export async function flushPendingScanQueue() {
  if (isFlushing) return { flushed: 0, remaining: readQueue().length };
  const queue = readQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    scheduleQueueFlush(5000);
    return { flushed: 0, remaining: queue.length };
  }

  isFlushing = true;
  let flushedCount = 0;
  const remaining = [];

  try {
    // Group queued items by eventId cleanly
    const byEvent = new Map();
    for (const item of queue) {
      if (!byEvent.has(item.eventId)) byEvent.set(item.eventId, []);
      byEvent.get(item.eventId).push(item);
    }

    for (const [eventId, items] of byEvent.entries()) {
      for (let i = 0; i < items.length; i += 50) {
        const batch = items.slice(i, i + 50);
        try {
          const res = await apiRequest(`/api/scanner/events/${eventId}/scan-batch`, {
            method: 'POST',
            body: { scans: batch }
          });

          const results = res?.results || [];
          batch.forEach((orig, idx) => {
            const r = results[idx];
            // Drop if created, duplicate (409), or permanent validation error (400/403)
            if (r && (r.success || r.duplicate || r.statusCode === 400 || r.statusCode === 403 || r.notRegistered)) {
              flushedCount++;
            } else {
              remaining.push({ ...orig, retryCount: (orig.retryCount || 0) + 1 });
            }
          });
        } catch (err) {
          // On 401/403 stop retrying permanently for those items; on network/5xx keep for retry
          if (err?.status === 403 || err?.status === 404) {
            // Permanent authorization denial -> drop from queue
          } else {
            batch.forEach((orig) => {
              if ((orig.retryCount || 0) < 8) {
                remaining.push({ ...orig, retryCount: (orig.retryCount || 0) + 1 });
              }
            });
          }
        }
      }
    }

    writeQueue(remaining);
    if (remaining.length > 0) {
      const backoff = Math.min(30000, 2000 * Math.pow(2, remaining[0].retryCount || 1));
      scheduleQueueFlush(backoff);
    } else if (flushedCount > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('smart_att_attendance_updated', {
        detail: { syncedFromQueue: flushedCount }
      }));
    }

    return { flushed: flushedCount, remaining: remaining.length };
  } finally {
    isFlushing = false;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    flushPendingScanQueue().catch(() => {});
  });
}
