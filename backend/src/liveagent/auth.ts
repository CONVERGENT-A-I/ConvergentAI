import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { staffJwtSecret, staffJwtTtlSeconds } from './config.js';

export type StaffRole = 'LOAN_OFFICER' | 'PROCESSOR' | 'UNDERWRITER' | 'SME' | 'MANAGER' | 'ADMIN';
export const STAFF_ROLES: readonly StaffRole[] = ['LOAN_OFFICER', 'PROCESSOR', 'UNDERWRITER', 'SME', 'MANAGER', 'ADMIN'];

export interface StaffContext {
  id: string;
  tenantId: string;
  role: StaffRole;
  contactId: string | null;
  email: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      staff?: StaffContext;
    }
  }
}

const ISSUER = 'convergentai-liveagent';

interface TokenClaims {
  sub: string;
  tid: string;
  role: StaffRole;
}

export function signStaffToken(user: { id: string; tenantId: string; role: StaffRole }): string {
  const claims: TokenClaims = { sub: user.id, tid: user.tenantId, role: user.role };
  return jwt.sign(claims, staffJwtSecret(), { algorithm: 'HS256', expiresIn: staffJwtTtlSeconds(), issuer: ISSUER });
}

/** Returns the claims, or null when the token is missing, expired, tampered with or malformed. */
export function verifyStaffToken(token: string): TokenClaims | null {
  try {
    const claims = jwt.verify(token, staffJwtSecret(), { algorithms: ['HS256'], issuer: ISSUER });
    if (typeof claims !== 'object' || claims === null) return null;
    const { sub, tid, role } = claims as Partial<TokenClaims>;
    if (typeof sub !== 'string' || typeof tid !== 'string' || !STAFF_ROLES.includes(role as StaffRole)) return null;
    return { sub, tid, role: role as StaffRole };
  } catch {
    return null;
  }
}

export async function requireStaff(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!isDatabaseEnabled()) {
    res.status(503).json({ error: 'Service unavailable' });
    return;
  }
  const header = req.headers.authorization || '';
  const claims = header.startsWith('Bearer ') ? verifyStaffToken(header.slice(7)) : null;
  if (!claims) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  // Re-read the user so deactivation and role changes apply immediately.
  const user = await prisma.staffUser.findUnique({
    where: { id: claims.sub },
    select: { id: true, tenantId: true, role: true, contactId: true, email: true, active: true },
  });
  if (!user || !user.active || user.tenantId !== claims.tid) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  req.staff = { id: user.id, tenantId: user.tenantId, role: user.role, contactId: user.contactId, email: user.email };
  next();
}

export function requireRole(...roles: StaffRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.staff || !roles.includes(req.staff.role)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    next();
  };
}

export const MANAGE_DIRECTORY: StaffRole[] = ['MANAGER', 'ADMIN'];

/** Narrow helper for handlers mounted behind requireStaff. */
export function staffOf(req: Request): StaffContext {
  if (!req.staff) throw new Error('requireStaff did not run');
  return req.staff;
}
