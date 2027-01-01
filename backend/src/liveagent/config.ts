// LiveAgent UI (WarpMeUI) integration settings. Everything agent-side is behind
// LIVEAGENT_INTEGRATION_ENABLED; with it off the agent behaves exactly as before.

export const liveAgentEnabled = (): boolean => process.env.LIVEAGENT_INTEGRATION_ENABLED === 'true';

export function staffJwtSecret(): string {
  const s = process.env.STAFF_JWT_SECRET;
  if (!s || s.length < 64) throw new Error('STAFF_JWT_SECRET missing or shorter than 64 characters');
  return s;
}

/** Staff session length, clamped to 15 min – 24 h (default 12 h). */
export const staffJwtTtlSeconds = (): number => {
  const raw = Number(process.env.STAFF_JWT_TTL_SECONDS || 43_200);
  return Math.max(900, Math.min(Number.isFinite(raw) ? raw : 43_200, 86_400));
};

/** How long a transfer rings before Ailana falls back to a callback (shared with freeswitch-esl). */
export const ringWindowMs = (): number => {
  const raw = Number(process.env.MLO_AGENT_ANSWER_TIMEOUT_SECONDS || 15);
  return (Number.isFinite(raw) && raw > 0 ? raw : 15) * 1000;
};
