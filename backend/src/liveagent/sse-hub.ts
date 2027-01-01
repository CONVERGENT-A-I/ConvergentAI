// API process only: LISTEN for live events and write them to the right open SSE streams.
// Several API instances each LISTEN and each deliver to their own connections.
import pkg from 'pg';
import type { Response } from 'express';
import { LIVE_CHANNEL, type LiveEnvelope } from './live-events.js';
import { safeErrorMessage } from '../utils/security.js';

const { Client } = pkg;

interface Conn {
  res: Response;
  tenantId: string;
}
const conns = new Map<string, Set<Conn>>(); // staffUserId -> open streams

export function addConnection(staffUserId: string, tenantId: string, res: Response): () => void {
  const conn: Conn = { res, tenantId };
  let set = conns.get(staffUserId);
  if (!set) {
    set = new Set();
    conns.set(staffUserId, set);
  }
  set.add(conn);
  return () => {
    const s = conns.get(staffUserId);
    if (!s) return;
    s.delete(conn);
    if (!s.size) conns.delete(staffUserId);
  };
}

export function sseFrame(type: string, data: unknown): string {
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function sendTo(staffUserId: string, tenantId: string, type: string, data: unknown): void {
  const set = conns.get(staffUserId);
  if (!set) return;
  const frame = sseFrame(type, data);
  for (const c of set) {
    if (c.tenantId !== tenantId) continue;
    try {
      c.res.write(frame);
    } catch {
      /* closed; cleanup happens on 'close' */
    }
  }
}

export function dispatch(raw: string): void {
  let evt: LiveEnvelope;
  try {
    evt = JSON.parse(raw);
  } catch {
    return;
  }
  if (!evt || typeof evt.type !== 'string' || typeof evt.tenantId !== 'string' || !Array.isArray(evt.audience)) return;
  for (const id of new Set(evt.audience)) sendTo(String(id), evt.tenantId, evt.type, evt.data);
}

let started = false;
let listening = false;

/** LISTEN needs a direct session: set LIVE_EVENTS_DATABASE_URL if DATABASE_URL goes through a transaction pooler. */
export function startLiveEventListener(): void {
  const url = process.env.LIVE_EVENTS_DATABASE_URL || process.env.DATABASE_URL;
  if (started || !url) return;
  started = true;
  let delay = 1_000;
  const connect = async () => {
    const client = new Client({ connectionString: url });
    let retried = false;
    const retry = () => {
      if (retried) return;
      retried = true;
      listening = false;
      client.removeAllListeners();
      client.end().catch(() => undefined);
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    };
    client.on('error', (e) => {
      console.warn('[sse-hub]: listener error:', safeErrorMessage(e));
      retry();
    });
    client.on('end', retry);
    client.on('notification', (msg) => {
      if (msg.channel === LIVE_CHANNEL && msg.payload) dispatch(msg.payload);
    });
    try {
      await client.connect();
      await client.query(`LISTEN ${LIVE_CHANNEL}`);
      delay = 1_000;
      listening = true;
      console.log('[sse-hub]: listening for live events');
    } catch (e) {
      console.warn('[sse-hub]: connect failed:', safeErrorMessage(e));
      retry();
    }
  };
  void connect();
}

export const connectionCount = (): number => [...conns.values()].reduce((n, s) => n + s.size, 0);
export const isListening = (): boolean => listening;
