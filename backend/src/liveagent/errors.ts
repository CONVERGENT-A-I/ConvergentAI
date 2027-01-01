import type { Request, Response, NextFunction } from 'express';
import { safeErrorMessage } from '../utils/security.js';

/** An error with an HTTP status. `fields` paths follow WarpMeUI's convention: `data.<field>` / `routing.<field>`. */
export class HttpError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

export function liveAgentErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, ...(err.fields ? { fields: err.fields } : {}) });
    return;
  }
  const code = (err as { code?: unknown })?.code;
  if (code === 'P2002') {
    // Unique constraint. Tell WarpMeUI which input clashed when Prisma says so.
    const target = String((err as { meta?: { target?: unknown } })?.meta?.target ?? '');
    const fields: Record<string, string> = {};
    if (target.includes('extension')) fields['routing.extension'] = 'Another contact already uses this extension.';
    if (target.includes('nmls')) fields['data.nmlsId'] = 'Another contact already uses this NMLS ID.';
    if (target.includes('state_code') || target.includes('stateCode')) fields['state'] = 'This contact already has a licence for that state.';
    res.status(409).json({ error: 'A record with the same unique value already exists.', ...(Object.keys(fields).length ? { fields } : {}) });
    return;
  }
  if (code === 'P2025') {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  if ((err as { type?: unknown })?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON body' });
    return;
  }
  console.error('[liveagent]', safeErrorMessage(err));
  res.status(500).json({ error: 'Something went wrong' });
}

/** zod issues → `{ "data.firstName": "..." }`. */
export function zodFields(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) out[i.path.map(String).join('.') || '_'] = i.message;
  return out;
}
