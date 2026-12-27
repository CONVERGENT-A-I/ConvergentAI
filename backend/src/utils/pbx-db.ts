/**
 * Connection timeout for the FSPBX PostgreSQL pools (ZIP → queue routing, queue membership,
 * calendar routes). pg's default is no limit, so an unreachable database (VPN off, IP not
 * allow-listed) left Ailana silent for ~20 s per lookup before the OS gave up.
 * FSPBX_DB_CONNECT_TIMEOUT_MS overrides; otherwise 5 s with Stage 6 on, pg's default (0 = no
 * limit) with STAGE_6_ENABLED=false — the demo build is unchanged.
 */
import { ailanaConfig } from '../config/ailana-config.js';

export function pbxConnectTimeoutMillis(): number {
  const raw = Number(process.env.FSPBX_DB_CONNECT_TIMEOUT_MS);
  if (Number.isFinite(raw) && raw >= 0) return Math.min(raw, 60_000);
  return ailanaConfig.stage6Enabled ? 5_000 : 0;
}
