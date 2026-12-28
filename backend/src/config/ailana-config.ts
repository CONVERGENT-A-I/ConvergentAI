function envInt(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

export const ailanaConfig = {
  realtimeModel: process.env.REALTIME_MODEL ?? 'gpt-realtime-mini',
  realtimeVoice: process.env.REALTIME_VOICE ?? 'coral',
  summarizationModel: process.env.SUMMARIZATION_MODEL ?? 'gpt-4o-mini',
  textModel: process.env.TEXT_MODEL ?? 'gpt-4o-mini',
  promptVersion: process.env.PROMPT_VERSION ?? 'mvp-1',
  expressiveMode: process.env.EXPRESSIVE_MODE !== 'false', // Enabled by default unless explicitly disabled

  /**
   * Section 0 (generic intent & fact capture). ON unless SECTION_0_ENABLED=false
   * (default changed Dec 29, 2026 at the user's request).
   * Off = today's demo build exactly. See Section0_GenericImplementationPlan.md §6.15.
   * Getter so tests can toggle the env var at runtime.
   */
  get section0Enabled() { return process.env.SECTION_0_ENABLED?.trim().toLowerCase() !== 'false'; },

  /**
   * Stage 6 (human transfer: ZIP confirmation, wait-time segments, post-call). ON unless
   * STAGE_6_ENABLED=false (default changed Dec 27, 2026 at the user's request).
   * Off = the earlier transfer behaviour exactly. See backend/src/stage6/.
   */
  get stage6Enabled() { return process.env.STAGE_6_ENABLED?.trim().toLowerCase() !== 'false'; },

  /**
   * End-of-turn timing (ms) for the LiveKit turn detector. minDelay is used when the model
   * thinks the borrower has finished; maxDelay is the longest it waits when the model thinks
   * they are mid-sentence (e.g. pausing while reading a number). LiveKit's documented defaults
   * with the turn detector are 300 / 2500. The old 500 ms ceiling cut borrowers off mid-sentence.
   */
  get turnMinDelayMs() { return Math.max(0, envInt('TURN_MIN_DELAY_MS', 300)); },
  get turnMaxDelayMs() { return Math.max(this.turnMinDelayMs, envInt('TURN_MAX_DELAY_MS', 2500)); },

  /** Compaction triggers — tuned for latency, not just 32k limit */
  compactEveryNTurns: envInt('AILANA_COMPACT_EVERY_N_TURNS', 6),
  compactEveryMs: envInt('AILANA_COMPACT_EVERY_MS', 3 * 60 * 1000),
  keepRecentTurns: envInt('AILANA_KEEP_RECENT_TURNS', 8),
  rotateSessionMs: envInt('AILANA_ROTATE_SESSION_MS', 10 * 60 * 1000),
  rotateEveryNTurns: envInt('AILANA_ROTATE_EVERY_N_TURNS', 20),

  /** Force compact when Realtime reports input tokens above this (latency-safe threshold) */
  forceCompactInputTokens: envInt('AILANA_FORCE_COMPACT_INPUT_TOKENS', 4000),

  vadMinSilenceMs: envInt('AILANA_VAD_MIN_SILENCE_MS', 400),
  vadEndpointMinDelayMs: envInt('AILANA_VAD_ENDPOINT_MIN_DELAY_MS', 350),
  vadInterruptMinDurationMs: envInt('AILANA_VAD_INTERRUPT_MIN_DURATION_MS', 500),
  vadInterruptMinWords: envInt('AILANA_VAD_INTERRUPT_MIN_WORDS', 1),

  get groqApiKey() { return process.env.GROQ_API_KEY ?? ''; },
  get openaiApiKey() { return process.env.OPENAI_API_KEY ?? ''; },
  get cartesiaKey() { return process.env.CARTESIA_KEY ?? ''; },
  get cartesiaVoiceId() { return process.env.AILANA_VOICE_ID ?? 'db6b0ed5-d5d3-463d-ae85-518a07d3c2b4'; },
  cartesiaModel: process.env.CARTESIA_MODEL ?? 'cartesia/sonic-3.5',
  get elevenlabsApiKey() { return process.env.ELEVENLABS_API_KEY ?? ''; },
  get elevenlabsVoiceId() { return process.env.ELEVENLABS_VOICE_ID ?? 'EST9Ui6982FZPSi7gCHi'; },
  get lemonsliceApiKey() { return process.env.LEMONSLICE_API_KEY ?? ''; },
  get lemonsliceAgentId() { return process.env.LEMONSLICE_AGENT_ID ?? ''; },
  get cerebrasApiKey() { return process.env.CEREBRAS_API_KEY ?? ''; },
  // Optional dedicated key for the background extractor (separate Cerebras account = zero queue contention).
  // Falls back to the main key if not set \u2014 still benefits from separate GPU cluster via different model.
  get cerebrasExtractorApiKey() { return process.env.CEREBRAS_EXTRACTOR_API_KEY ?? process.env.CEREBRAS_API_KEY ?? ''; },
  cerebrasBaseUrl: 'https://api.cerebras.ai/v1',
  cerebrasReasoningEffort: process.env.CEREBRAS_REASONING_EFFORT ?? 'low',

  /** Affordability Panel Calculation & Rate Configuration */
  representativeRate: parseFloat(process.env.REPRESENTATIVE_RATE ?? '0.06875'),
  representativeRateType: process.env.REPRESENTATIVE_RATE_TYPE ?? '30-year fixed conventional',
  incomeBandThreshold: parseFloat(process.env.INCOME_BAND_THRESHOLD ?? '0.28'),
  dtiBandThreshold: parseFloat(process.env.DTI_BAND_THRESHOLD ?? '0.45'),
  dtiHardCeiling: parseFloat(process.env.DTI_HARD_CEILING ?? '0.50'),
  propertyTaxRate: parseFloat(process.env.PROPERTY_TAX_RATE ?? '0.0084'),
  homeownersInsFlat: parseFloat(process.env.HOMEOWNERS_INS_FLAT ?? '130'),
  homeownersInsRate: parseFloat(process.env.HOMEOWNERS_INS_RATE ?? '0.005'),
  fhaMipRate: parseFloat(process.env.FHA_MIP_RATE ?? '0.0055'),
  usdaAnnualFeeRate: parseFloat(process.env.USDA_ANNUAL_FEE_RATE ?? '0.0035'),
};

export function getDynamicGroqApiKey(): string {
  const raw = process.env.GROQ_API_KEY ?? '';
  const keys = raw.split(',').map(k => k.trim()).filter(Boolean);
  if (keys.length === 0) return '';
  const randomIndex = Math.floor(Math.random() * keys.length);
  const selectedKey = keys[randomIndex] ?? '';
  console.log(`[config]: Selected rotated Groq API key ending in: ...${selectedKey.slice(-4)}`);
  return selectedKey;
}

