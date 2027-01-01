import { llm, type voice } from "@livekit/agents";
import { ailanaConfig } from "../config/ailana-config.js";
import {
  getForceCompactTokenThreshold,
  logContextBudget,
} from "./context-budget.js";
import type { LatencyTracker } from "../metrics/latency-tracker.js";
import type { BorrowerProfile } from "../prompts/layer3-context.js";
import {
  buildSessionPrompt,
  buildStaticInstructions,
  buildDynamicContext,
} from "../prompts/ailana-system.js";
import {
  extractProfileField,
  classifyConfirmation,
  classifyAuthorization,
  extractMultipleFields,
  type FieldToExtract,
} from "./llm-extractor.js";
import { applyContactUpdates } from "../utils/profile-sync.js";
import { isQuestionOrCorrection } from "../utils/agent-helpers.js";
import { STUCK_FIELD_OFFER_NOTE, transferOfferApplies } from "./reask.js";
import { SOFT_PULL_DISCLOSURE_SCRIPT, hasVerifiedAccount } from "../stage25/panel-flow.js";
import {
  acceptVolunteeredMobile,
  appendPhoneFragment,
  extractEmailFromText,
  extractSpokenPhoneDigits,
  isCompleteMobile,
} from "../lib/contact-input.js";
import { applicationService } from "../services/application-service.js";
import { conversationService } from "../services/conversation-service.js";
import { isDatabaseEnabled } from "../services/database.js";
import { callCrsSoftPull } from "../services/crs-service.js";
import { lookupZipData } from "../utils/zip-lookup.js";
import { normalizeSpokenZip } from "../lib/mlo-transfer-intent.js";
import { statedZipIn } from "../stage6/transfer-zip.js";
import { logAffordabilityEvent } from "../utils/affordability-audit.js";
import { FactLedger, type SerializedLedger } from "../section0/fact-ledger.js";
import type { FactKey, GoalClass } from "../section0/fact-schema.js";
import {
  extractUniversal,
  type UniversalExtraction,
} from "../section0/universal-extractor.js";
import { ingestExtraction } from "../section0/ingest.js";
import {
  routeSection0,
  initialSection0State,
  trackSwitchFor,
  type Section0Decision,
  type Section0State,
  type Track,
} from "../section0/router.js";
import {
  downPaymentFromPercent,
  syncLedgerToProfile,
  type SyncedMap,
} from "../section0/ledger-sync.js";
import {
  formatKnownFacts,
  jobTenureQuestion,
  nextQuickCheckFor,
  nextSituationalFollowup,
  section0TaskText,
} from "../section0/turn-context.js";
import { flowPositionToSave, isPostCallField } from "../stage6/post-call.js";
import { applySafetyNet } from "../section0/safety-net.js";
import { checkStateSaid } from "../section0/local-place.js";
import {
  complianceNotes,
  lenderStates,
  lenderStateNames,
  type ComplianceNote,
} from "../section0/compliance-notes.js";

type HandoffMode =
  | "confirm_asked"
  | "confirm_answer"
  | "callback"
  | "transferred"
  | "booked";

/** Section 0 memory as one JSON value: sent to the frontend (statedFacts) and saved in applications.section0_state. */
export interface Section0Snapshot {
  ledger: SerializedLedger;
  state: Section0State;
  session?: {
    notesShown: string[];
    quickChecksAsked: string[];
    trackSwitches: number;
  };
}

export type TurnLogEntry = {
  role: "user" | "assistant";
  text: string;
  timestamp: number;
};

interface SessionContextManagerSnapshot {
  profile: BorrowerProfile;
  activeStage: string;
  currentPendingField: string | null;
  fieldAttempts: Record<string, number>;
}

function isLikelyQuestion(text: string): boolean {
  const t = text.toLowerCase().trim();
  if (t.includes("?")) return true;
  if (
    /^(what|why|how|where|who|which|can|could|would|should|is|does|will|do i|did|are|was|were)\b/.test(
      t,
    )
  )
    return true;
  const keywords = [
    "explain",
    "detail",
    "meaning",
    "difference",
    "tell me",
    "what does",
    "what is",
    "i thought",
    "i was wondering",
    "i assumed",
    "had to",
    "thought it would",
    "wait",
    "hold on",
    "just to clarify",
    "confused",
    "not sure",
    "well i",
  ];
  return keywords.some((k) => t.includes(k));
}

/**
 * Initialize a new BorrowerProfile with all zero-state defaults.
 * CRITICAL (David Patten): Q9_confirmed MUST default to false.
 */
export function initBorrowerProfile(): BorrowerProfile {
  return {
    // ── Existing fields ──────────────────────────────────────────────────────
    transaction_type: null,
    mortgage_goal: null,

    // ── Section 0 routing state ──────────────────────────────────────────────
    Q9_confirmed: false,              // CRITICAL: must be false — if true, Section 0 never runs
    Q9_MULTI_delivered: false,
    q9_multi_delivered_text: null,
    secondary_intent: null,
    trid_gate_fired: false,
    trid_gate_required: false,
    equity_disambig_delivered: false,
    fallback_routing_delivered: false,
    holdout_routed: false,
    holdout_formulation_delivered: false,
    holdout_contact_captured: false,

    // ── Section 0 front-loading extraction ───────────────────────────────────
    signals_found: [],
    pre_stated_income: null,
    pre_stated_savings: null,
    pre_stated_location: null,
    pre_stated_property_type: null,
    Q42_partial: false,
    context_current_rate: null,
    veteran_flagged: false,
    Q13_answered: false,
    Q35_answered: false,
    Q38_answered: false,
    Q43_answered: false,
  };
}

/**
 * T4 — Mandatory TRID compliance formulation (verbatim from Section 0 specification).
 */
export const Q9_TRID_GATE_FORMULATION =
  "I want to make sure we handle your information correctly — for security and compliance purposes, I'm not able to collect that specific information through this channel at this point in our conversation. We'll have a secure way to gather it when we get to that step. For now, let's focus on getting your overall picture together.";

/**
 * T3 — Extract opening signals from the borrower's first message.
 * Pure string pattern matching — no LLM calls, no API calls (<10ms).
 * Populates signals_found[] and front-loading fields on the profile.
 * 
 * CRITICAL: This function NEVER sets transaction_type.
 * transaction_type is set only after Q9 confirmation (Phase 3).
 * 
 * @param input - The borrower's message (typically redactedInput)
 * @param profile - The BorrowerProfile to populate
 * @param rawInput - Optional unredacted input for TRID SSN/address check
 */
export function extractOpeningSignals(input: string, profile: BorrowerProfile, rawInput?: string): void {
  const _perfStart = performance.now();
  const originalInput = rawInput || input;
  const text = input.toLowerCase();
  const signals: string[] = [];

  // ── TRID GATE CHECK (runs first, before anything else) ───────────────
  // Check for SSN — use original input since SSN is already redacted
  const ssnPattern = /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/;
  const addrPattern = /\b\d+\s+[a-z]+\s+(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|ct|court|pl|place|cir|circle)\b/i;
  if (ssnPattern.test(originalInput) || addrPattern.test(originalInput)) {
    profile.trid_gate_required = true;
    console.log('[section0]: 🛡️ TRID gate triggered — SSN or property address detected in opening message. Value NOT stored.');
    // Do NOT extract or store the SSN/address value — continue with other signals
  }

  // ── TRANSACTION TYPE ────────────────────────────────────────────────
  if (/buy|purchas|first home|new home|find a home/i.test(text)) {
    signals.push('TT-PUR');
  }
  if (/refinanc|refi|lower my rate|lower my payment|cash.?out/i.test(text)) {
    signals.push('TT-REF');
  }
  if (/heloc|equity line|home equity line|line of credit/i.test(text)) {
    signals.push('TT-HEL');
  } else if (/home equity loan|lump sum|equity loan/i.test(text)) {
    signals.push('TT-HEQ');
  } else if (/equity/i.test(text)) {
    signals.push('TT-HEL-AMBIG');
  }
  if (/build|construction|construct/i.test(text)) {
    signals.push('TT-CON');   // holdout — routes to MLO
  }
  if (/reverse mortgage|hecm/i.test(text)) {
    signals.push('TT-HECM');  // holdout — routes to MLO
  }

  // ── VETERAN / MILITARY ──────────────────────────────────────────────
  if (/veteran|military|army|navy|marines|air force|coast guard|active duty|served|service member/i.test(text)) {
    profile.veteran_flagged = true;
    profile.Q43_answered = true;   // skip Q43 in Stage 2 purchase track
    profile.military_rural = profile.military_rural === 'rural' ? 'both' : 'military';
    profile.military_rural_confirmed = true;
    signals.push('veteran');
  }

  // ── CO-BORROWER ─────────────────────────────────────────────────────
  if (/my wife|my husband|my spouse|my partner|we are|we're|together|both of us|the two of us/i.test(text)) {
    profile.co_borrower = 'yes';
    profile.co_borrower_confirmed = true;
    profile.Q13_answered = true;   // skip Q13 in Stage 1
    signals.push('co_borrower');
  }

  // ── INCOME ──────────────────────────────────────────────────────────
  const incomeMatch =
    input.match(/\$?([\d,]+)\s*k?\s*(?:dollars?)?\s*(a year|annually|per year|yearly|income|salary)/i) ||
    input.match(/\b(?:make|making|earn|earning|income of|salary of)\s+\$?([\d,]+)\s*k?(?:\s*dollars?)?(?:\s*(?:a year|annually|per year|yearly))?/i);
  if (incomeMatch && incomeMatch[1]) {
    const raw = incomeMatch[1].replace(/,/g, '');
    const idx = incomeMatch.index ?? 0;
    const matchSlice = input.slice(idx, idx + incomeMatch[0].length + 2).toLowerCase();
    const hasK = matchSlice.includes('k');
    const parsed = parseInt(raw, 10);
    if (!isNaN(parsed)) {
      profile.pre_stated_income = parsed * (hasK ? 1000 : 1);
      profile.gross_annual_income = profile.pre_stated_income;
      profile.gross_annual_income_confirmed = true;
      profile.Q35_answered = true;
      signals.push('income');
    }
  }

  // ── SAVINGS / DOWN PAYMENT ──────────────────────────────────────────
  const savingsMatch = input.match(/\$?([\d,]+)\s*k?\s*(?:dollars?)?\s*(saved|in savings|for.*down|available|down payment)/i);
  if (savingsMatch && savingsMatch[1]) {
    const raw = savingsMatch[1].replace(/,/g, '');
    const idx = savingsMatch.index ?? 0;
    const matchSlice = input.slice(idx, idx + savingsMatch[0].length + 2).toLowerCase();
    const hasK = matchSlice.includes('k');
    const parsed = parseInt(raw, 10);
    if (!isNaN(parsed)) {
      profile.pre_stated_savings = parsed * (hasK ? 1000 : 1);
      profile.down_payment = profile.pre_stated_savings;
      profile.down_payment_confirmed = true;
      profile.Q38_answered = true;
      signals.push('savings');
    }
  }

  // ── PROPERTY TYPE ───────────────────────────────────────────────────
  const ptypes = ['condo', 'townhome', 'townhouse', 'single-family', 'single family', 'multi-family', 'multi family', 'duplex', 'triplex'];
  for (const pt of ptypes) {
    if (text.includes(pt)) {
      const normPt = pt.includes('single') ? 'single_family' : pt.includes('condo') ? 'condo' : pt.includes('town') ? 'townhome' : pt.includes('multi') ? 'multi_family' : pt;
      profile.pre_stated_property_type = normPt;
      profile.property_type = normPt as any;
      profile.property_type_confirmed = true;
      profile.Q42_partial = true;
      signals.push('property_type');
      break;
    }
  }

  // ── LOCATION (city/state — NOT property address) ────────────────────
  const locMatch = input.match(/\bin\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  if (locMatch && locMatch[1] && !addrPattern.test(originalInput)) {
    profile.pre_stated_location = locMatch[1];
    profile.zip_code = locMatch[1];
    profile.Q42_partial = true;
    signals.push('location');
  }

  // ── VOLUNTEERED RATE (refi context only — NEVER echoed back) ────────
  const rateMatch = text.match(/(\d+\.?\d*)\s*%/);
  if (rateMatch && rateMatch[1] && signals.includes('TT-REF')) {
    const parsedRate = parseFloat(rateMatch[1]);
    if (!isNaN(parsedRate)) {
      profile.context_current_rate = parsedRate;
    }
    // NOT added to signals_found — LLM must never reference this
  }

  profile.signals_found = signals;

  const elapsed = (performance.now() - _perfStart).toFixed(1);
  console.log(`[section0]: 📡 extractOpeningSignals completed in ${elapsed}ms | signals_found: [${signals.join(', ')}]`);
  if (profile.trid_gate_required) {
    console.log(`[section0]: 🛡️ TRID gate required — will fire before Q9 routing`);
  }
}

/**
 * T5 — Q9-MULTI Template Texts (v8.7 verbatim from Layer0Doc.md Section 7.7)
 */
export const Q9_MULTI_TEMPLATES: Record<string, string> = {
  TEMPLATE_A:
    "Thank you for that — sounds like you're looking to purchase a home, and I've noted your military service. That opens up some excellent loan options we'll want to explore together, including VA financing. To make sure I have the full picture before we dive in: will you be applying on your own, or will you have someone applying with you?",

  TEMPLATE_B:
    "Great — so you and your [spouse/partner] are looking to purchase a home together, and I've noted your military service. That's a strong combination and opens up VA financing options we'll definitely want to look at. To get started on the right track: do you have a target purchase price range in mind, or would you rather use our affordability tool to work that out together?",

  TEMPLATE_C:
    "It sounds like you and your [spouse/partner] are looking to purchase a home together — that's exciting. To make sure I'm building the right picture for both of you: what's your general timeline? Are you hoping to close within the next few months, or are you earlier in the planning stage?",

  TEMPLATE_D:
    "Perfect — so you're looking to purchase a home, and I've noted that you have [pre_stated_savings] available and an income of around [pre_stated_income] annually. That gives us a great starting point. To build your full picture: will anyone else be applying with you on this loan?",

  TEMPLATE_E:
    "Got it — you're looking to explore refinancing your home in [pre_stated_location]. Let's take a look at your options. To point us in the right direction: are you primarily looking to lower your rate or payment, or were you thinking about taking some cash out?",

  TEMPLATE_F:
    "Thank you for sharing all of that — that gives me a great head start. So [name], you and your [spouse/partner] are looking to purchase a home. I've noted your military service, your income of around [income], and the [savings] you have available. That's a solid foundation. Just a couple of things I still need to build your complete picture: what type of home are you looking for — single-family, condo, townhome? And do you have a target price range in mind?",

  TEMPLATE_GENERAL:
    "Thank you — I've picked up a few things from what you shared: [natural language summary of extracted signals]. Let me make sure I have everything I need to give you the most accurate picture. [Transition to first uncaptured question].",
};

/**
 * T5 — Selects matching Q9-MULTI template from signals_found (Section 7.7)
 * F: Purchase + Veteran + Co-borrower + Financials (income or savings)
 * B: Purchase + Veteran + Co-borrower
 * A: Purchase + Veteran
 * C: Purchase + Co-borrower (no veteran)
 * D: Purchase + Financials (income or savings)
 * E: Refinance + Location
 * GENERAL: Any other multi-signal combination
 */
export function selectQ9MultiTemplate(signals: string[]): string {
  const s = new Set(signals);

  // Template F — full front-load (veteran + co-borrower + financials)
  if (s.has('TT-PUR') && s.has('veteran') && s.has('co_borrower') && (s.has('income') || s.has('savings'))) {
    return 'TEMPLATE_F';
  }
  // Template B — purchase + veteran + co-borrower
  if (s.has('TT-PUR') && s.has('veteran') && s.has('co_borrower')) {
    return 'TEMPLATE_B';
  }
  // Template A — purchase + veteran (no co-borrower)
  if (s.has('TT-PUR') && s.has('veteran')) {
    return 'TEMPLATE_A';
  }
  // Template C — purchase + co-borrower (no veteran)
  if (s.has('TT-PUR') && s.has('co_borrower')) {
    return 'TEMPLATE_C';
  }
  // Template D — purchase + income or savings
  if (s.has('TT-PUR') && (s.has('income') || s.has('savings'))) {
    return 'TEMPLATE_D';
  }
  // Template E — refinance + location
  if (s.has('TT-REF') && s.has('location')) {
    return 'TEMPLATE_E';
  }
  // GENERAL — any other multi-signal combination
  return 'TEMPLATE_GENERAL';
}

/**
 * T5 — Renders template text with populated profile fields.
 */
export function renderQ9MultiTemplate(templateKey: string, profile: BorrowerProfile): string {
  const base: string = Q9_MULTI_TEMPLATES[templateKey] || Q9_MULTI_TEMPLATES.TEMPLATE_GENERAL || '';
  const incomeStr = profile.pre_stated_income ? `$${profile.pre_stated_income.toLocaleString()}` : '';
  const savingsStr = profile.pre_stated_savings ? `$${profile.pre_stated_savings.toLocaleString()}` : '';
  const locationStr = profile.pre_stated_location || '';
  const nameStr = profile.borrower_name || '';
  const coBorrowerRel = 'spouse/partner';

  return base
    .replace(/\[pre_stated_income\]/g, incomeStr)
    .replace(/\[income\]/g, incomeStr)
    .replace(/\[pre_stated_savings\]/g, savingsStr)
    .replace(/\[savings\]/g, savingsStr)
    .replace(/\[pre_stated_location\]/g, locationStr)
    .replace(/\[name\]/g, nameStr)
    .replace(/\[spouse\/partner\]/g, coBorrowerRel);
}

/**
 * T6 — Q9 Standard Open Routing Formulation (Layer0Doc.md Section 7.2)
 * Delivered when extraction captured 0 signals on the first turn.
 */
export const Q9_STANDARD_FORMULATION =
  "To make sure I take you in the right direction — are you looking to purchase a home, refinance an existing mortgage, or access the equity you've already built in your home?";

export type Q9RouteDecision = 'TT-PUR' | 'TT-REF' | 'TT-HEL' | 'TT-HEQ' | 'TT-HEL-AMBIG' | 'TT-CON' | 'TT-HECM' | 'MIXED' | 'UNCLEAR';

/**
 * T6, T9 & T10 — Parses LLM routing tags or borrower direct response for Q9 routing.
 */
export function parseQ9RoutingDecision(output: string): Q9RouteDecision {
  // 1. LLM routing tags (from stage0-routing.ts)
  if (/ROUTE:\s*MIXED\b/i.test(output)) {
    return 'MIXED';
  }
  if (/ROUTE:\s*TT-CON\b/i.test(output)) {
    return 'TT-CON';
  }
  if (/ROUTE:\s*TT-HECM\b/i.test(output)) {
    return 'TT-HECM';
  }
  if (/ROUTE:\s*TT-PUR\b/i.test(output)) {
    return 'TT-PUR';
  }
  if (/ROUTE:\s*TT-REF\b/i.test(output)) {
    return 'TT-REF';
  }
  if (/ROUTE:\s*TT-HEL-AMBIG\b/i.test(output)) {
    return 'TT-HEL-AMBIG';
  }
  if (/ROUTE:\s*TT-HEL\b/i.test(output)) {
    return 'TT-HEL';
  }
  if (/ROUTE:\s*TT-HEQ\b/i.test(output)) {
    return 'TT-HEQ';
  }
  if (/ROUTE:\s*UNCLEAR\b/i.test(output)) {
    return 'UNCLEAR';
  }

  // 2. Direct user utterance matching
  const text = output.toLowerCase();

  // Holdout indicators (Construction & Reverse Mortgage)
  if (/build|construction|construct/i.test(text)) {
    return 'TT-CON';
  }
  if (/reverse mortgage|hecm/i.test(text)) {
    return 'TT-HECM';
  }

  // Mixed intent check: borrower mentions two distinct transaction types simultaneously
  const hasPur = /buy|purchas|first home|new home|new place|move into (?:a\s+)?new/i.test(text);
  const hasRef = /refinanc|refi|lower (?:my|the|a)?\s*(?:rate|payment)|change (?:the\s+)?terms|cash.?out/i.test(text);
  const hasHel = /heloc|line of credit|home equity line/i.test(text);
  const hasHeq = /home equity loan|fixed equity|lump sum/i.test(text);
  const hasEquityAmbig = (/equity/i.test(text) || /borrow against/i.test(text)) && !hasHel && !hasHeq;

  const ttCount = [hasPur, hasRef, (hasHel || hasHeq || hasEquityAmbig)].filter(Boolean).length;
  if (ttCount >= 2) {
    return 'MIXED';
  }

  if (hasHel) {
    return 'TT-HEL';
  }
  if (hasHeq) {
    return 'TT-HEQ';
  }
  if (hasEquityAmbig) {
    return 'TT-HEL-AMBIG';
  }
  if (hasPur) {
    return 'TT-PUR';
  }
  if (hasRef) {
    return 'TT-REF';
  }

  return 'UNCLEAR';
}

/**
 * T6 — Applies confirmed Q9 routing decision to the BorrowerProfile.
 * Only explicit confirmations set transaction_type and Q9_confirmed = true.
 */
export function applyQ9RoutingDecision(decision: Q9RouteDecision, profile: BorrowerProfile): void {
  if (decision === 'TT-PUR') {
    profile.transaction_type = 'TT-PUR';
    profile.mortgage_goal = 'purchase';
    profile.mortgage_goal_confirmed = true;
    profile.Q9_confirmed = true;
  } else if (decision === 'TT-REF') {
    profile.transaction_type = 'TT-REF';
    profile.mortgage_goal = 'refinance';
    profile.mortgage_goal_confirmed = true;
    profile.Q9_confirmed = true;
  } else if (decision === 'TT-HEL') {
    profile.transaction_type = 'TT-HEL';
    profile.mortgage_goal = 'heloc';
    profile.mortgage_goal_confirmed = true;
    profile.Q9_confirmed = true;
  } else if (decision === 'TT-HEQ') {
    profile.transaction_type = 'TT-HEQ';
    profile.mortgage_goal = 'heloc';
    profile.mortgage_goal_confirmed = true;
    profile.Q9_confirmed = true;
  }
  // TT-HEL-AMBIG, MIXED, and UNCLEAR leave Q9_confirmed = false and transaction_type untouched
}

/**
 * T9 — Mixed Intent Formulation (Layer0Doc.md Section 7.6 / Task 9 verbatim)
 * Delivered when borrower expresses two distinct transaction type intents simultaneously.
 */
export const MIXED_INTENT_FORMULATION =
  "It sounds like you have two things on your mind — [goal 1] and [goal 2]. Those are both worth exploring, and they're actually connected. Let's tackle them one at a time so we give each the attention it deserves. Which would you like to start with?";

/**
 * T9 — Maps transaction type signal to natural language goal description for mixed intent formulation.
 */
export function formatMixedIntentGoal(signal: string): string {
  switch (signal) {
    case 'TT-PUR':
      return 'purchasing a new home';
    case 'TT-REF':
      return 'refinancing your current mortgage';
    case 'TT-HEL':
      return 'a Home Equity Line of Credit (HELOC)';
    case 'TT-HEQ':
      return 'a home equity loan';
    case 'TT-HEL-AMBIG':
      return 'accessing your home equity';
    case 'TT-CON':
      return 'building a home';
    case 'TT-HECM':
      return 'a reverse mortgage';
    default:
      return signal;
  }
}

/**
 * T9 — Renders mixed intent formulation with populated goal names.
 */
export function renderMixedIntentFormulation(goal1: string, goal2: string): string {
  const g1 = formatMixedIntentGoal(goal1);
  const g2 = formatMixedIntentGoal(goal2);
  return MIXED_INTENT_FORMULATION
    .replace('[goal 1]', g1)
    .replace('[goal 2]', g2);
}

/**
 * T9 — Extracts PRIMARY or SECONDARY tag from LLM routing output.
 */
export function extractRouteTag(output: string, tag: 'PRIMARY' | 'SECONDARY'): string | null {
  const regex = new RegExp(`${tag}:\\s*([A-Za-z0-9_-]+)`, 'i');
  const match = output.match(regex);
  return match && match[1] ? match[1].trim() : null;
}

/**
 * T9 — Normalizes transaction type string to valid BorrowerProfile transaction_type value.
 */
export function normalizeTransactionType(
  tt: string
): 'TT-PUR' | 'TT-REF' | 'TT-HEL' | 'TT-HEQ' | 'TT-CON' | 'TT-HECM' | null {
  const upper = tt.toUpperCase().trim();
  if (upper === 'TT-PUR' || upper === 'PURCHASE' || upper === 'BUY') return 'TT-PUR';
  if (upper === 'TT-REF' || upper === 'REFINANCE' || upper === 'REFI') return 'TT-REF';
  if (upper === 'TT-HEL' || upper === 'HELOC') return 'TT-HEL';
  if (upper === 'TT-HEQ' || upper === 'HEQ' || upper === 'HOME EQUITY LOAN') return 'TT-HEQ';
  if (upper === 'TT-CON' || upper === 'CONSTRUCTION' || upper === 'BUILD') return 'TT-CON';
  if (upper === 'TT-HECM' || upper === 'REVERSE MORTGAGE' || upper === 'HECM') return 'TT-HECM';
  return null;
}

/**
 * T9 — Parses borrower choice resolving mixed intent into primary and secondary goals.
 */
export function parseMixedIntentChoice(
  text: string,
  candidateSignals: string[]
): { primary: 'TT-PUR' | 'TT-REF' | 'TT-HEL' | 'TT-HEQ' | 'TT-CON' | 'TT-HECM'; secondary: string } | null {
  // 1. Explicit PRIMARY and SECONDARY tags from LLM
  const primaryTag = extractRouteTag(text, 'PRIMARY');
  const secondaryTag = extractRouteTag(text, 'SECONDARY');
  if (primaryTag) {
    const normPrimary = normalizeTransactionType(primaryTag);
    if (normPrimary) {
      const normSecondary = secondaryTag
        ? (normalizeTransactionType(secondaryTag) || secondaryTag)
        : candidateSignals.find(s => s !== normPrimary) || '';
      return { primary: normPrimary, secondary: normSecondary };
    }
  }

  // 2. Explicit ROUTE tag
  if (/ROUTE:\s*TT-PUR\b/i.test(text)) {
    const secondary = candidateSignals.find(s => s !== 'TT-PUR') || 'TT-REF';
    return { primary: 'TT-PUR', secondary };
  }
  if (/ROUTE:\s*TT-REF\b/i.test(text)) {
    const secondary = candidateSignals.find(s => s !== 'TT-REF') || 'TT-PUR';
    return { primary: 'TT-REF', secondary };
  }
  if (/ROUTE:\s*TT-HEL\b/i.test(text)) {
    const secondary = candidateSignals.find(s => s !== 'TT-HEL') || 'TT-PUR';
    return { primary: 'TT-HEL', secondary };
  }
  if (/ROUTE:\s*TT-HEQ\b/i.test(text)) {
    const secondary = candidateSignals.find(s => s !== 'TT-HEQ') || 'TT-PUR';
    return { primary: 'TT-HEQ', secondary };
  }

  const lower = text.toLowerCase();

  // 3. Intent by keyword / utterance (explicit goal mention takes precedence)
  const hasPur = /buy|purchas|first home|new home/i.test(lower);
  const hasRef = /refinanc|refi|lower my rate|lower my payment/i.test(lower);
  const hasHel = /heloc|line of credit/i.test(lower);
  const hasHeq = /home equity loan|fixed lump sum|lump sum/i.test(lower);

  if (hasPur && !hasRef && !hasHel && !hasHeq) {
    const secondary = candidateSignals.find(s => s !== 'TT-PUR') || 'TT-REF';
    return { primary: 'TT-PUR', secondary };
  }
  if (hasRef && !hasPur && !hasHel && !hasHeq) {
    const secondary = candidateSignals.find(s => s !== 'TT-REF') || 'TT-PUR';
    return { primary: 'TT-REF', secondary };
  }
  if (hasHel && !hasPur && !hasRef && !hasHeq) {
    const secondary = candidateSignals.find(s => s !== 'TT-HEL') || 'TT-PUR';
    return { primary: 'TT-HEL', secondary };
  }
  if (hasHeq && !hasPur && !hasRef && !hasHel) {
    const secondary = candidateSignals.find(s => s !== 'TT-HEQ') || 'TT-PUR';
    return { primary: 'TT-HEQ', secondary };
  }

  // 4. Positional choice ("the first one", "the second one", "first option")
  if (/\b(?:the\s+)?first(?:\s+one|\s+option)?\b/i.test(lower) && candidateSignals.length >= 2) {
    const firstSig = candidateSignals[0] || 'TT-PUR';
    const secondSig = candidateSignals[1] || 'TT-REF';
    const primary = normalizeTransactionType(firstSig) || ('TT-PUR' as const);
    return { primary, secondary: secondSig };
  }
  if (/\b(?:the\s+)?second(?:\s+one|\s+option)?\b/i.test(lower) && candidateSignals.length >= 2) {
    const firstSig = candidateSignals[0] || 'TT-PUR';
    const secondSig = candidateSignals[1] || 'TT-REF';
    const primary = normalizeTransactionType(secondSig) || ('TT-REF' as const);
    return { primary, secondary: firstSig };
  }

  return null;
}

/**
 * T9 — Applies mixed intent choice to BorrowerProfile.
 * Sets profile.transaction_type to primary chosen goal,
 * stores unchosen goal in profile.secondary_intent,
 * and confirms Q9 (Q9_confirmed = true).
 * The unchosen track is NEVER activated simultaneously.
 */
export function applyMixedIntentChoice(
  primary: 'TT-PUR' | 'TT-REF' | 'TT-HEL' | 'TT-HEQ' | 'TT-CON' | 'TT-HECM',
  secondary: string,
  profile: BorrowerProfile
): void {
  profile.transaction_type = primary;
  if (primary === 'TT-PUR') {
    profile.mortgage_goal = 'purchase';
  } else if (primary === 'TT-REF') {
    profile.mortgage_goal = 'refinance';
  } else if (primary === 'TT-HEL' || primary === 'TT-HEQ') {
    profile.mortgage_goal = 'heloc';
  }
  profile.mortgage_goal_confirmed = true;
  profile.secondary_intent = secondary;
  profile.Q9_confirmed = true;
}

/**
 * T10 — Holdout Transaction Type Signals (Layer0Doc.md Section 7.8)
 */
export const HOLDOUT_SIGNALS = ['TT-CON', 'TT-HECM'] as const;

/**
 * T10 — Construction Loan Holdout Formulation (Layer0Doc.md Section 7.8 / Task 10 verbatim)
 */
export const TT_CON_HOLDOUT_FORMULATION =
  "Construction loans involve some specific requirements that I want to make sure we handle correctly with a licensed loan officer. Let me connect you with one of our specialists who can walk you through the construction financing process in detail. Can I get your best contact information?";

/**
 * T10 — Reverse Mortgage (HECM) Holdout Formulation (Layer0Doc.md Section 7.8 / Task 10 verbatim)
 */
export const TT_HECM_HOLDOUT_FORMULATION =
  "Reverse mortgages have some unique features that are best explained by a licensed loan officer. Let me connect you with a specialist who works with these programs every day. Can I get your best contact information?";

/**
 * T10 — Returns the holdout formulation for a given signal or list of signals.
 */
export function getHoldoutFormulation(signals: string[]): { signal: 'TT-CON' | 'TT-HECM'; text: string } | null {
  if (signals.includes('TT-CON')) {
    return { signal: 'TT-CON', text: TT_CON_HOLDOUT_FORMULATION };
  }
  if (signals.includes('TT-HECM')) {
    return { signal: 'TT-HECM', text: TT_HECM_HOLDOUT_FORMULATION };
  }
  return null;
}

/**
 * T10 — Applies holdout routing to BorrowerProfile.
 * Sets holdout_routed = true.
 * CRITICAL: NEVER sets transaction_type.
 * CRITICAL: NEVER sets Q9_confirmed (must remain false to block Stage 1).
 */
export function applyHoldoutRouting(profile: BorrowerProfile): void {
  profile.holdout_routed = true;
  // profile.transaction_type remains null
  // profile.Q9_confirmed strictly remains false
  console.log('[section0]: 🚧 Holdout routing applied (holdout_routed=true). Stage 1 blocked.');
}

/**
 * T10 — Extracts contact information (email, phone, name) when borrower responds to holdout formulation.
 */
export function extractHoldoutContactInfo(text: string, profile: BorrowerProfile): boolean {
  let captured = false;

  // Email extraction via strict contact-input validator
  const extractedEmail = extractEmailFromText(text);
  if (extractedEmail) {
    profile.contact_email = extractedEmail;
    (profile as any)._emailVoiceDeclined = false;
    captured = true;
    console.log(`[section0]: 📞 Holdout contact email captured: ${profile.contact_email}`);
  }

  // Phone regex (support both formatted like 555-123-4567 and unformatted like 5550159)
  const phoneMatch = text.match(/(?:phone|cell|mobile|number|call me at)?\s*(?:is\s*)?(\+?1?[-.\s]?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|\b\d{7,10}\b)/i);
  if (phoneMatch && phoneMatch[1]) {
    profile.contact_mobile = phoneMatch[1].replace(/[^\d+]/g, '');
    (profile as any)._mobileVoiceDeclined = false;
    captured = true;
    console.log(`[section0]: 📞 Holdout contact mobile captured: ${profile.contact_mobile}`);
  }

  // Name extraction if preceded by "my name is", "I'm", "David", etc.
  const nameMatch = text.match(/\b(?:my name is|i'm|i am|this is)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/i);
  if (nameMatch && nameMatch[1]) {
    profile.borrower_name = nameMatch[1];
    profile.borrower_name_confirmed = true;
    captured = true;
    console.log(`[section0]: 👤 Holdout borrower name captured: ${profile.borrower_name}`);
  }

  if (captured || text.length > 5) {
    profile.holdout_contact_captured = true;
  }

  return captured;
}

/**
 * T7 — Equity Disambiguation Formulation (Layer0Doc.md Section 7.4)
 * Delivered when borrower expresses equity access intent without specifying HELOC or Home Equity Loan.
 */
export const EQUITY_DISAMBIG_FORMULATION =
  "Great — accessing your home equity is a smart move. Before we dive in, one quick question: are you thinking of a Home Equity Line of Credit — sometimes called a HELOC — where you draw funds as needed over time? Or a home equity loan, which gives you a fixed lump sum at a fixed rate all at once? If you're not sure which fits your situation better, I can explain the difference and help you decide.";

/**
 * T7 — HQ18 Educational Comparison Formulation (Layer0Doc.md Section 7.4 / Task 7)
 * Delivered when borrower is unsure between HELOC and Home Equity Loan.
 */
export const HQ18_COMPARISON_FORMULATION =
  "The key difference is structure and rate. A HELOC is a revolving line — you draw what you need during the draw period, pay interest only on what you use, and can borrow again as you pay it down. The rate is typically variable. A home equity loan gives you a fixed lump sum all at once, with a fixed interest rate and fixed monthly payments from day one — no draw period, no flexibility, but complete payment predictability. If you need flexibility over time or are not sure of the exact amount you need, a HELOC is often the better fit. If you know exactly what you need and want a predictable payment, a home equity loan may suit you better. Your licensed loan officer can compare both side by side for your situation.";

/**
 * T8 — Fallback Routing Question Formulation (Layer0Doc.md Section 7.5)
 * Delivered when borrower's response to Q9 or equity disambiguation remains ambiguous.
 */
export const FALLBACK_ROUTING_FORMULATION =
  "No problem at all — let's figure it out together. Are you looking to purchase a new home, refinance an existing mortgage, or access the equity you've already built?";

export type EquityDisambigChoice = 'TT-HEL' | 'TT-HEQ' | 'UNSURE' | 'UNCLEAR';

/**
 * T7 — Parses borrower's response to the equity disambiguation question.
 */
export function parseEquityDisambiguationChoice(text: string): EquityDisambigChoice {
  const lower = text.toLowerCase();

  // Explicit LLM tags
  if (/ROUTE:\s*TT-HEL\b/i.test(text)) return 'TT-HEL';
  if (/ROUTE:\s*TT-HEQ\b/i.test(text)) return 'TT-HEQ';
  if (/ROUTE:\s*UNSURE\b/i.test(text)) return 'UNSURE';

  // Unsure / educational comparison requested
  if (/not sure|unsure|don't know|difference|explain|help me decide|which is better/i.test(lower)) {
    return 'UNSURE';
  }

  // HELOC indicators
  if (/heloc|line of credit|revolving|draw funds|draw as needed|credit line|flexible/i.test(lower)) {
    return 'TT-HEL';
  }

  // Home Equity Loan indicators
  if (/home equity loan|fixed lump sum|lump sum|fixed rate|fixed loan|fixed payment|\bloan\b/i.test(lower)) {
    return 'TT-HEQ';
  }

  return 'UNCLEAR';
}

export class SessionContextManager {
  private turnLog: TurnLogEntry[] = [];
  private turnCount = 0;
  private lastCompactAt = Date.now();
  private lastRotationAt = Date.now();
  private conversationSummary: string | null = null;
  private compacting = false;
  /** Last input token count reported by Realtime API (includes audio + text). */
  private lastInputTokens = 0;

  // State / Session variables
  private profile: BorrowerProfile = initBorrowerProfile();
  private activeStage: string = "1";
  private currentPendingField: string | null = "mortgage_goal";
  private lastProcessedInput: string | null = null;
  private lowConfidence = false;
  private fieldAttempts: Record<string, number> = {};
  /** This user turn answered the loan officer offer made after two unanswered replies. */
  private transferOfferAnsweredThisTurn = false;
  /** Field to skip at the end of this user turn if extraction did not fill it. */
  private declineIfUnanswered: string | null = null;
  /**
   * The latest user turn's text, on the live manager for spoken turns too (they are processed on a
   * clone, so lastProcessedInput is not updated here). Only read for this turn's reply shape.
   */
  private currentUserText: string | null = null;
  /** The copy a spoken turn runs on (triggerBackgroundExtraction). */
  private isBackgroundCopy = false;
  private recentAssistantQuestions: string[] = [];
  private softPullExplanationCount = 0;

  // Section 0 (SECTION_0_ENABLED): memory + routing state
  private ledger = new FactLedger();
  private ledgerSynced: SyncedMap = {};
  private section0State: Section0State = initialSection0State();
  private section0Decision: Section0Decision | null = null;
  private followupsAsked: string[] = [];
  private activeFollowup: { id: string; ask: string } | null = null;
  private trackSwitchNotice: string | null = null; // one turn: acknowledge a goal change (S0-18)
  private trackSwitches = 0;
  private channel: "voice" | "text" = "voice";
  private notesShown: string[] = []; // compliance notes already given (each once per session)
  private pendingNotes: ComplianceNote[] = []; // compliance notes for the reply being generated
  // What the last prompt actually contained: only these count as said when Ailana replies. A note or quick
  // check that arrives after the prompt was built (voice turns reply before the background extraction ends)
  // stays pending for the next reply instead of being dropped.
  private promptedNoteIds: string[] = [];
  private lastSection0Text = ""; // the borrower's latest message (redacted), for the local-place check
  private placeChecked = new Set<string>();
  private promptedQuickCheck: string | null = null;
  private handoff: {
    mode: HandoffMode;
    turn: number;
    afterUnavailable: boolean;
  } | null = null;
  private mloAvailable: () => boolean = () => true;
  private safetyHit: { ssn: boolean; address: boolean } | null = null; // this turn only
  private quickChecksAsked: string[] = []; // pending clarifications already asked (each once)

  // Parallel asynchronous extraction state
  private nextExtractionTurn = 1;
  private lastAppliedTurn = 0;
  private pendingExtractions = new Map<
    number,
    {
      promise: Promise<void>;
      status: "pending" | "completed" | "timeout";
      snapshot: SessionContextManagerSnapshot;
      clonedManager?: SessionContextManager;
      durationMs?: number;
    }
  >();

  public onStateReconciled?: (manager: SessionContextManager) => void;

  // AUS submission tracking for audit logging
  private ausSubmissionTimestamp: number | null = null;

  // Database persistence (optional - only if DATABASE_URL is set)
  private applicationId: string | null = null;
  private sessionId: string | null = null;
  private roomName: string | null = null; // Store room name for fallback application lookup
  private lastSyncAt = Date.now();
  private readonly syncIntervalMs = 5000; // Sync every 5 seconds
  private readonly dbEnabled: boolean;
  // True only when applicationId came from a real DB lookup (a UUID).
  // Fallback IDs (session_*, room names) must never be used as FK values in DB inserts.
  private _applicationIdIsReal = false;

  constructor(
    private readonly summarizationLlm: llm.LLM,
    private readonly metrics: LatencyTracker,
  ) {
    this.dbEnabled = isDatabaseEnabled();
    if (ailanaConfig.section0Enabled) {
      // Section 0 owns the opening; Stage 1 starts once a track is set.
      this.activeStage = "0";
      this.currentPendingField = "section0";
      console.log(
        '[section0] ENABLED — session starts in Section 0 (stage "0")',
      );
    }
    if (this.dbEnabled) {
      console.log("[context-manager] Database persistence ENABLED");
    } else {
      console.log(
        "[context-manager] Database persistence DISABLED (no DATABASE_URL found)",
      );
    }
  }

  clone(): SessionContextManager {
    const cloned = new SessionContextManager(
      this.summarizationLlm,
      this.metrics,
    );
    cloned.profile = JSON.parse(JSON.stringify(this.profile));
    cloned.activeStage = this.activeStage;
    cloned.currentPendingField = this.currentPendingField;
    cloned.lastProcessedInput = this.lastProcessedInput;
    cloned.lowConfidence = this.lowConfidence;
    cloned.fieldAttempts = JSON.parse(JSON.stringify(this.fieldAttempts));
    cloned.turnLog = [...this.turnLog];
    cloned.turnCount = this.turnCount;
    cloned.lastCompactAt = this.lastCompactAt;
    cloned.lastRotationAt = this.lastRotationAt;
    cloned.conversationSummary = this.conversationSummary;
    cloned.lastInputTokens = this.lastInputTokens;
    cloned.ledger = this.ledger.clone();
    cloned.ledgerSynced = { ...this.ledgerSynced };
    cloned.section0State = JSON.parse(JSON.stringify(this.section0State));
    cloned.section0Decision = this.section0Decision;
    cloned.followupsAsked = [...this.followupsAsked];
    cloned.activeFollowup = this.activeFollowup;
    cloned.trackSwitchNotice = this.trackSwitchNotice;
    cloned.trackSwitches = this.trackSwitches;
    cloned.channel = this.channel;
    cloned.notesShown = [...this.notesShown];
    cloned.pendingNotes = [...this.pendingNotes];
    cloned.handoff = this.handoff ? { ...this.handoff } : null;
    cloned.safetyHit = this.safetyHit;
    cloned.quickChecksAsked = [...this.quickChecksAsked];
    cloned.mloAvailable = this.mloAvailable;
    cloned.isBackgroundCopy = true;
    return cloned;
  }

  getCurrentTurnCount(): number {
    return this.nextExtractionTurn - 1;
  }

  getPendingExtractionCount(): number {
    let count = 0;
    for (const extraction of this.pendingExtractions.values()) {
      if (extraction.status === "pending") {
        count++;
      }
    }
    return count;
  }

  // ============================================================================
  // DATABASE PERSISTENCE (Optional - only if DATABASE_URL is set)
  // ============================================================================

  /**
   * Set the application ID for database persistence
   */
  setApplicationId(id: string): void {
    this.applicationId = id;
    this._applicationIdIsReal = true;
    console.log(`[context-manager] Application ID set: ${id}`);
  }

  /**
   * Get the current application ID
   */
  getApplicationId(): string | null {
    return this.applicationId;
  }

  /**
   * Set the session ID for audit logging
   */
  setSessionId(id: string): void {
    this.sessionId = id;
    this.roomName = id; // Also store as roomName for fallback lookups
    console.log(`[context-manager] Session ID set: ${id}`);
  }

  /**
   * Ensure applicationId is available (lazy lookup if needed)
   */
  private async ensureApplicationId(): Promise<string | null> {
    // If we already have it, return it
    if (this.applicationId) {
      return this.applicationId;
    }

    // Try to look it up from database using roomName
    if (this.dbEnabled && this.roomName) {
      try {
        console.log(
          `[context-manager] applicationId not set, attempting lookup by roomName: ${this.roomName}`,
        );
        const application = await applicationService.findApplicationByRoomName(
          this.roomName,
        );
        if (application) {
          this.applicationId = application.id;
          this._applicationIdIsReal = true;
          console.log(
            `[context-manager] ✅ Found applicationId via roomName lookup: ${this.applicationId}`,
          );
          return this.applicationId;
        }
      } catch (error) {
        console.error(
          "[context-manager] Failed to lookup applicationId by roomName:",
          error,
        );
      }
    }

    const fallbackId =
      this.sessionId || this.roomName || `session_${Date.now()}`;
    console.log(
      `[context-manager] ℹ️ Using session/room fallback as applicationId: ${fallbackId}`,
    );
    this.applicationId = fallbackId;
    if (!this.sessionId) this.sessionId = fallbackId;
    return this.applicationId;

    console.warn(
      "[context-manager] ⚠️ applicationId not available and lookup failed",
    );
    return null;
  }

  /**
   * Get the current session ID
   */
  getSessionId(): string | null {
    return this.sessionId;
  }

  /**
   * Initialize context from database (resume existing application)
   */
  async initializeFromDatabase(
    applicationId: string,
    skipAffordabilityState: boolean = false,
  ): Promise<void> {
    if (!this.dbEnabled || !applicationId) {
      console.log(
        "[context-manager] Skipping database initialization (database not enabled)",
      );
      return;
    }

    try {
      this.applicationId = applicationId;
      this._applicationIdIsReal = true;
      console.log(
        `[context-manager] Loading application ${applicationId} from database...`,
      );
      if (skipAffordabilityState) {
        console.log(
          "[context-manager] 🔄 TESTING MODE: Will skip restoring affordability submission state",
        );
      }

      const app =
        await applicationService.getApplicationWithStages(applicationId);
      if (!app) {
        console.log(
          "[context-manager] No existing data found in database, starting fresh",
        );
        return;
      }

      // Restore Stage 1
      if (app.stage1) {
        this.profile.borrower_name = app.stage1.borrowerName ?? null;
        this.profile.borrower_name_confirmed = app.stage1.borrowerNameConfirmed;
        this.profile.mortgage_goal = app.stage1.mortgageGoal ?? null;
        this.profile.mortgage_goal_confirmed = app.stage1.mortgageGoalConfirmed;
        this.profile.occupancy = (app.stage1.occupancy as any) ?? null;
        this.profile.occupancy_confirmed = app.stage1.occupancyConfirmed;
        this.profile.existing_relationship =
          (app.stage1.existingRelationship as any) ?? null;
        this.profile.existing_relationship_confirmed =
          app.stage1.existingRelationshipConfirmed;
        this.profile.timeline = app.stage1.timeline ?? null;
        this.profile.timeline_confirmed = app.stage1.timelineConfirmed;
        this.profile.co_borrower = (app.stage1.coBorrower as any) ?? null;
        this.profile.co_borrower_confirmed = app.stage1.coBorrowerConfirmed;
      }

      // Restore Stage 2
      if (app.stage2) {
        this.profile.gross_annual_income =
          app.stage2.grossAnnualIncome?.toNumber() ?? null;
        this.profile.gross_annual_income_confirmed =
          app.stage2.grossAnnualIncomeConfirmed;
        this.profile.monthly_debt = app.stage2.monthlyDebt?.toNumber() ?? null;
        this.profile.monthly_debt_confirmed = app.stage2.monthlyDebtConfirmed;
        this.profile.credit_range = app.stage2.creditRange ?? null;
        this.profile.credit_range_confirmed = app.stage2.creditRangeConfirmed;
        this.profile.down_payment = app.stage2.downPayment?.toNumber() ?? null;
        this.profile.down_payment_confirmed = app.stage2.downPaymentConfirmed;
        this.profile.target_price = app.stage2.targetPrice?.toNumber() ?? null;
        this.profile.target_price_confirmed = app.stage2.targetPriceConfirmed;
        this.profile.rent_own = (app.stage2.rentOwn as any) ?? null;
        this.profile.rent_own_confirmed = app.stage2.rentOwnConfirmed;
        if (this.profile.rent_own === 'own_selling') this.profile.rent_own_sell_intent_confirmed = true;
        this.profile.realtor_status = (app.stage2.realtorStatus as any) ?? null;
        this.profile.realtor_status_confirmed =
          app.stage2.realtorStatusConfirmed;
        this.profile.refinance_type = (app.stage2.refinanceType as any) ?? null;
        this.profile.refinance_type_confirmed =
          app.stage2.refinanceTypeConfirmed;
        this.profile.property_type = (app.stage2.propertyType as any) ?? null;
        this.profile.property_type_confirmed = app.stage2.propertyTypeConfirmed;
        this.profile.military_rural = (app.stage2.militaryRural as any) ?? null;
        this.profile.military_rural_confirmed =
          app.stage2.militaryRuralConfirmed;
        this.profile.job_tenure_type = app.stage2.jobTenureType ?? null;
        this.profile.job_tenure_type_confirmed =
          app.stage2.jobTenureTypeConfirmed;
        this.profile.pending_confirm_field =
          app.stage2.pendingConfirmField ?? null;
        this.profile.pending_confirm_value =
          app.stage2.pendingConfirmValue ?? null;
        this.profile.bridge_to_say = (app.stage2.bridgeToSay as any) ?? null;
        // Refinance fields
        this.profile.property_value =
          app.stage2.propertyValue?.toNumber() ?? null;
        (this.profile as any).property_value_confirmed =
          app.stage2.propertyValueConfirmed;
        this.profile.first_mortgage_balance =
          app.stage2.firstMortgageBalance?.toNumber() ?? null;
        (this.profile as any).first_mortgage_balance_confirmed =
          app.stage2.firstMortgageBalanceConfirmed;
        this.profile.current_mortgage_rate =
          app.stage2.currentMortgageRate?.toNumber() ?? null;
        (this.profile as any).current_mortgage_rate_confirmed =
          app.stage2.currentMortgageRateConfirmed;
        this.profile.current_mortgage_payment =
          app.stage2.currentMortgagePayment?.toNumber() ?? null;
        (this.profile as any).current_mortgage_payment_confirmed =
          app.stage2.currentMortgagePaymentConfirmed;
        this.profile.current_mortgage_type =
          (app.stage2.currentMortgageType as any) ?? null;
        this.profile.remaining_term_years =
          app.stage2.remainingTermYears ?? null;
        (this.profile as any).remaining_term_years_confirmed =
          app.stage2.remainingTermYearsConfirmed;
        this.profile.closing_costs_preference =
          (app.stage2.closingCostsPreference as any) ?? null;
        (this.profile as any).closing_costs_preference_confirmed =
          app.stage2.closingCostsPreferenceConfirmed;
        this.profile.cash_out_amount =
          app.stage2.cashOutAmount?.toNumber() ?? null;
        (this.profile as any).cash_out_amount_confirmed =
          app.stage2.cashOutAmountConfirmed;
        this.profile.cash_out_use = app.stage2.cashOutUse ?? null;
        this.profile.refinance_subtrack =
          (app.stage2.refinanceSubtrack as any) ?? null;
        this.profile.va_subsequent_use = app.stage2.vaSubsequentUse ?? null;
        this.profile.prior_refinance =
          (app.stage2.priorRefinance as any) ?? null;
        this.profile.prior_refinance_confirmed =
          app.stage2.priorRefinanceConfirmed;
        this.profile.stay_duration_years = app.stage2.stayDurationYears ?? null;
        this.profile.stay_duration_years_confirmed =
          app.stage2.stayDurationYearsConfirmed;
        // HELOC fields
        this.profile.heloc_line_amount =
          app.stage2.helocLineAmount?.toNumber() ?? null;
        (this.profile as any).heloc_line_amount_confirmed =
          app.stage2.helocLineAmountConfirmed;
        this.profile.heloc_draw_use = app.stage2.helocDrawUse ?? null;
        this.profile.heloc_prior = (app.stage2.helocPrior as any) ?? null;
        this.profile.heloc_prior_confirmed = app.stage2.helocPriorConfirmed;
        this.profile.heloc_timeline = app.stage2.helocTimeline ?? null;
        this.profile.heloc_timeline_confirmed =
          app.stage2.helocTimelineConfirmed;
        (this.profile as any).heloc_risk_acknowledged =
          app.stage2.helocRiskAcknowledged;
        this.profile.heloc_rate_comfort =
          (app.stage2.helocRateComfort as any) ?? null;
        this.profile.heloc_rate_comfort_confirmed =
          app.stage2.helocRateComfortConfirmed;
        (this.profile as any).heloc_draw_period_understood =
          app.stage2.helocDrawPeriodUnderstood;
        (this.profile as any).heloc_repayment_period_understood =
          app.stage2.helocRepaymentPeriodUnderstood;

        // ── Stage 2.5 Affordability Panel Fields ──
        // Skip restoring submission state in testing mode (each call should start fresh)
        if (!skipAffordabilityState) {
          this.profile.affordability_panel_rendered =
            app.stage2.affordabilityPanelRendered;
          this.profile.affordability_mode =
            (app.stage2.affordabilityMode as any) ?? null;
          this.profile.affordability_purchase_price =
            app.stage2.affordabilityPurchasePrice?.toNumber() ?? null;
          this.profile.affordability_down_payment =
            app.stage2.affordabilityDownPayment?.toNumber() ?? null;
          this.profile.affordability_income_band =
            (app.stage2.affordabilityIncomeBand as any) ?? null;
          this.profile.affordability_dti_band =
            (app.stage2.affordabilityDtiBand as any) ?? null;
          this.profile.affordability_submitted =
            app.stage2.affordabilitySubmitted;
          this.profile.affordability_aus_status =
            (app.stage2.affordabilityAusStatus as any) ?? null;
          this.profile.affordability_prequel_letter_sent =
            app.stage2.affordabilityPrequelLetterSent;
        } else {
          console.log(
            "[context-manager] 🔄 Skipping affordability state restoration (testing mode - fresh start)",
          );
          // Leave all affordability fields as null/false for fresh start
        }
      }

      // Restore Stage 3 (unified)
      if (app.stage3) {
        this.profile.eligible_products = app.stage3
          .eligibleProducts as string[];
        this.profile.program_comparison_interest =
          (app.stage3.programComparisonInterest as any) ?? null;
        this.profile.program_comparison_interest_confirmed =
          app.stage3.programComparisonInterestConfirmed;
        this.profile.financial_priority =
          (app.stage3.financialPriority as any) ?? null;
        this.profile.financial_priority_confirmed =
          app.stage3.financialPriorityConfirmed;
        this.profile.home_horizon = (app.stage3.homeHorizon as any) ?? null;
        this.profile.home_horizon_confirmed = app.stage3.homeHorizonConfirmed;
        this.profile.legal_name = app.stage3.legalName ?? null;
        this.profile.legal_name_confirmed = app.stage3.legalNameConfirmed;
        this.profile.physical_address = app.stage3.physicalAddress ?? null;
        this.profile.physical_address_confirmed =
          app.stage3.physicalAddressConfirmed;
        this.profile.soft_pull_consent =
          (app.stage3.softPullConsent as any) ?? null;
        this.profile.employer = app.stage3.employer ?? null;
        this.profile.prefilled_fields_confirmed = app.stage3
          .prefilledFieldsConfirmed as any;
        // OTP & Session Login fields
        this.profile.session_login_complete = app.stage3.sessionLoginComplete;
        this.profile.contact_on_file = app.stage3.contactOnFile;
        this.profile.contact_name = app.stage3.contactName ?? null;
        (this.profile as any).contact_name_confirmed =
          app.stage3.contactNameConfirmed;
        this.profile.contact_email = app.stage3.contactEmail ?? null;
        this.profile.contact_mobile = app.stage3.contactMobile ?? null;
        this.profile.otp_verified = app.stage3.otpVerified;
        // CRS data
        (this.profile as any).crs_open_accounts =
          app.stage3.crsOpenAccounts ?? null;
        (this.profile as any).crs_late_payments =
          app.stage3.crsLatePayments ?? null;
        // Stage 3B fields
        this.profile.marital_status = (app.stage3.maritalStatus as any) ?? null;
        this.profile.marital_status_confirmed =
          app.stage3.maritalStatusConfirmed;
        this.profile.dependents = app.stage3.dependents ?? null;
        this.profile.dependents_confirmed = app.stage3.dependentsConfirmed;
        this.profile.employment_position =
          app.stage3.employmentPosition ?? null;
        this.profile.employment_years =
          app.stage3.employmentYears?.toNumber() ?? null;
        this.profile.self_employed = app.stage3.selfEmployed ?? null;
        this.profile.employment_confirmed = app.stage3.employmentConfirmed;
        this.profile.checking_savings_balance =
          app.stage3.checkingSavingsBalance?.toNumber() ?? null;
        this.profile.checking_savings_confirmed =
          app.stage3.checkingSavingsConfirmed;
        this.profile.declarations_bankruptcy =
          app.stage3.declarationsBankruptcy ?? null;
        this.profile.declarations_foreclosure =
          app.stage3.declarationsForeclosure ?? null;
        this.profile.declarations_confirmed = app.stage3.declarationsConfirmed;
        this.profile.ready_to_submit = app.stage3.readyToSubmit;
      }

      // Restore Stage 4
      if (app.stage4) {
        this.profile.aus_status = (app.stage4.ausStatus as any) || undefined;
        this.profile.aus_confirmed = app.stage4.ausConfirmed;
        this.profile.checklist_discussed = app.stage4.checklistDiscussed;
      }

      // Restore current stage and field attempts
      this.activeStage = app.currentStage;
      this.fieldAttempts = (app.fieldAttempts as Record<string, number>) || {};

      console.log(
        `[context-manager] ✅ Successfully restored application from database (stage: ${this.activeStage})`,
      );
    } catch (error) {
      console.error(
        "[context-manager] ❌ Failed to load from database:",
        error,
      );
      console.log("[context-manager] Continuing with fresh state...");
    }
  }

  /**
   * Sync current state to database (called periodically)
   */
  async syncToDatabase(): Promise<void> {
    if (!this.dbEnabled || !this.applicationId || !this._applicationIdIsReal) {
      return; // Silently skip if database not enabled or ID is a fallback placeholder
    }

    // Throttle syncs to avoid overwhelming database
    if (Date.now() - this.lastSyncAt < this.syncIntervalMs) {
      return;
    }

    try {
      // Strip any __pending__ sentinel values injected by injectFallbackForPendingField()
      // so they are never persisted to the database.
      const profileForSync: Record<string, any> = {};
      for (const [k, v] of Object.entries(this.profile)) {
        if (v !== "__pending__") {
          profileForSync[k] = v;
        }
      }
      await applicationService.syncAllStages(
        this.applicationId,
        profileForSync as any,
        this.activeStage,
      );
      this.lastSyncAt = Date.now();
      console.log(
        `[db-sync] ✅ Application ${this.applicationId} synced to database`,
      );
    } catch (error) {
      console.error("[db-sync] ❌ Failed to sync to database:", error);
      // Don't throw - continue operating even if sync fails
    }
  }

  /**
   * Save a conversation turn to database (public method for voice turns)
   */
  async saveVoiceConversationTurn(
    role: "user" | "assistant",
    text: string,
  ): Promise<void> {
    await this.saveConversationTurn(role, text);
  }

  /**
   * Save a conversation turn to database
   */
  private async saveConversationTurn(
    role: "user" | "assistant",
    text: string,
  ): Promise<void> {
    if (!this.dbEnabled || !this.applicationId || !this._applicationIdIsReal) {
      return; // Silently skip if database not enabled or ID is a fallback placeholder
    }

    try {
      await conversationService.saveTurn(
        this.applicationId,
        role.toUpperCase() as "USER" | "ASSISTANT",
        text,
        this.turnCount,
        {
          lowConfidence: this.lowConfidence,
        },
      );
    } catch (error) {
      console.error("[db-sync] ❌ Failed to save conversation turn:", error);
      // Don't throw - continue operating even if save fails
    }
  }

  // ============================================================================
  // END DATABASE PERSISTENCE
  // ============================================================================

  triggerBackgroundExtraction(text: string): number {
    const turnNumber = this.nextExtractionTurn++;
    this.currentUserText = (text ?? "").trim() || null;
    const snapshot: SessionContextManagerSnapshot = {
      profile: JSON.parse(JSON.stringify(this.profile)),
      activeStage: this.activeStage,
      currentPendingField: this.currentPendingField,
      fieldAttempts: JSON.parse(JSON.stringify(this.fieldAttempts)),
    };

    const clonedManager = this.clone();

    const promise = (async () => {
      const t0 = performance.now();
      try {
        // No artificial delay needed: the extractor uses CEREBRAS_EXTRACTOR_API_KEY
        // (a separate request pool), so there is zero contention with the main LLM.
        // Removing the 50ms pause means the real extracted value replaces __pending__
        // as early as possible (~200-350ms after user turn ends).
        await clonedManager.onUserTurn(text);
        const duration = performance.now() - t0;

        const pending = this.pendingExtractions.get(turnNumber);
        if (pending) {
          pending.status = "completed";
          pending.durationMs = duration;
        }
        console.log(
          `[reconcile] Turn ${turnNumber} extraction finished in ${duration.toFixed(1)}ms.`,
        );
        this.applyCompletedExtractions();
      } catch (err) {
        console.error(`[reconcile] Turn ${turnNumber} extraction failed:`, err);
        const pending = this.pendingExtractions.get(turnNumber);
        if (pending) {
          pending.status = "completed";
        }
        this.applyCompletedExtractions();
      }
    })();

    this.pendingExtractions.set(turnNumber, {
      promise,
      status: "pending",
      snapshot,
      clonedManager,
    });

    return turnNumber;
  }

  async waitForExtraction(
    turnNumber: number,
    maxWaitMs: number,
    opts: { keepLateResult?: boolean } = {},
  ): Promise<boolean> {
    const pending = this.pendingExtractions.get(turnNumber);
    if (!pending) return true;
    if (pending.status !== "pending") return true;

    if (maxWaitMs <= 0) {
      console.log(
        `[checkpoint] Circuit breaker active (0ms wait) for turn ${turnNumber}. Proceeding immediately.`,
      );
      pending.status = "timeout";
      return false;
    }

    let timeoutId: any;
    const timeoutPromise = new Promise<boolean>((resolve) => {
      timeoutId = setTimeout(() => {
        console.warn(
          `[checkpoint] Turn ${turnNumber} extraction timed out after ${maxWaitMs}ms.`,
        );
        // Section 0 waits keep the late result (it is merged when it arrives); facts are never thrown away.
        if (!opts.keepLateResult) pending.status = "timeout";
        resolve(false);
      }, maxWaitMs);
    });

    const completionPromise = pending.promise.then(() => {
      clearTimeout(timeoutId);
      return true;
    });

    return Promise.race([completionPromise, timeoutPromise]);
  }

  private applyCompletedExtractions(): void {
    while (this.pendingExtractions.has(this.lastAppliedTurn + 1)) {
      const turnNum = this.lastAppliedTurn + 1;
      const extraction = this.pendingExtractions.get(turnNum)!;

      if (extraction.status === "pending") {
        break;
      }

      if (extraction.status === "completed" && extraction.clonedManager) {
        console.log(
          `[reconcile] Merging Turn ${turnNum} background extraction results into state.`,
        );
        this.reconcileState(extraction.snapshot, extraction.clonedManager);
      } else {
        console.log(
          `[reconcile] Turn ${turnNum} was timed out/skipped. Proceeding without matching results.`,
        );
      }

      // ── Sentinel cleanup ──────────────────────────────────────────────────
      // After reconcile, sweep for any __pending__ values the extractor didn't
      // replace (e.g. returned null, bad JSON, or threw). Clear them back to
      // null so the field is treated as unanswered — Ailana will re-ask on the
      // next turn rather than being stuck with a permanent placeholder.
      let sentinelsCleared = 0;
      for (const key of Object.keys(this.profile) as Array<
        keyof BorrowerProfile
      >) {
        if ((this.profile as any)[key] === "__pending__") {
          (this.profile as any)[key] = null;
          sentinelsCleared++;
          console.warn(
            `[reconcile] ⚠️  Field "${key}" had unresolved __pending__ sentinel after extraction — cleared to null. Extractor returned no value.`,
          );
        }
      }
      if (sentinelsCleared === 0) {
        console.log(
          `[reconcile] Turn ${turnNum} sentinel check: all __pending__ values resolved ✅`,
        );
      }

      this.lastAppliedTurn = turnNum;
      this.pendingExtractions.delete(turnNum);

      if (this.onStateReconciled) {
        this.onStateReconciled(this);
      }
    }
  }

  private reconcileState(
    snapshot: SessionContextManagerSnapshot,
    clone: SessionContextManager,
  ): void {
    const delta = this.getProfileDelta(snapshot.profile, clone.profile);

    // Log each field that changed so we can trace __pending__ → real value replacements
    for (const [key, newVal] of Object.entries(delta)) {
      const liveVal = (this.profile as any)[key];
      if (liveVal === "__pending__") {
        console.log(
          `[reconcile] ✅ Field "${key}" resolved: __pending__ → "${newVal}" (extraction succeeded)`,
        );
      } else {
        console.log(
          `[reconcile] Field "${key}" updated: "${liveVal ?? "null"}" → "${newVal}"`,
        );
      }
    }

    Object.assign(this.profile, delta);

    if (clone.activeStage !== snapshot.activeStage) {
      console.log(
        `[reconcile] Transitioning activeStage: ${this.activeStage} -> ${clone.activeStage}`,
      );
      this.activeStage = clone.activeStage;
    }
    if (clone.currentPendingField !== snapshot.currentPendingField) {
      console.log(
        `[reconcile] Transitioning currentPendingField: ${this.currentPendingField} -> ${clone.currentPendingField}`,
      );
      this.currentPendingField = clone.currentPendingField;
    }

    for (const [field, attempts] of Object.entries(clone.fieldAttempts)) {
      this.fieldAttempts[field] = attempts;
    }

    // Section 0: merge the background turn's memory and routing state.
    if (ailanaConfig.section0Enabled) {
      this.ledger.mergeFrom(clone.ledger);
      // A track switch in the background turn clears old-track sync marks — take the clone's map as is.
      for (const n of clone.pendingNotes)
        if (
          !this.pendingNotes.some((m) => m.id === n.id) &&
          !this.notesShown.includes(n.id)
        )
          this.pendingNotes.push(n);
      for (const k of clone.quickChecksAsked)
        if (!this.quickChecksAsked.includes(k)) this.quickChecksAsked.push(k);
      // A finished action (transferred / booked) recorded live always wins over the background copy.
      if (
        !(
          this.handoff &&
          (this.handoff.mode === "transferred" ||
            this.handoff.mode === "booked")
        )
      )
        this.handoff = clone.handoff;
      if (clone.trackSwitches > this.trackSwitches) {
        this.ledgerSynced = { ...clone.ledgerSynced };
        this.trackSwitches = clone.trackSwitches;
        this.trackSwitchNotice = clone.trackSwitchNotice;
      } else {
        Object.assign(this.ledgerSynced, clone.ledgerSynced);
      }
      this.section0State = clone.section0State;
      this.section0Decision = clone.section0Decision;
      this.activeFollowup = clone.activeFollowup;
      for (const id of clone.followupsAsked)
        if (!this.followupsAsked.includes(id)) this.followupsAsked.push(id);
    }
  }

  private getProfileDelta(
    original: BorrowerProfile,
    updated: BorrowerProfile,
  ): Partial<BorrowerProfile> {
    const delta: Partial<BorrowerProfile> = {};
    for (const key of Object.keys(updated) as Array<keyof BorrowerProfile>) {
      if (JSON.stringify(original[key]) !== JSON.stringify(updated[key])) {
        (delta as any)[key] = updated[key];
      }
    }
    return delta;
  }

  getProfile(): BorrowerProfile {
    this.profile.current_pending_field = this.currentPendingField;
    return this.profile;
  }

  getBorrowerProfile(): BorrowerProfile {
    return this.getProfile();
  }

  getActiveStage(): string {
    return this.activeStage;
  }

  setActiveStage(stage: string): void {
    this.activeStage = stage as any;
  }

  hydrateFromSnapshot(stage: string, profile: any): void {
    this.activeStage = stage as any;
    if (profile?.statedFacts)
      this.restoreSection0Snapshot(profile.statedFacts, "frontend snapshot");
    if (profile) {
      const { statedFacts: _ignored, ...rest } = profile;
      profile = rest;
      this.profile = { ...this.profile, ...profile };

      // Re-establish confirmation flags for any populated fields
      if (this.profile.mortgage_goal)
        this.profile.mortgage_goal_confirmed = true;
      if (this.profile.occupancy) this.profile.occupancy_confirmed = true;
      if (this.profile.existing_relationship)
        this.profile.existing_relationship_confirmed = true;
      if (this.profile.timeline) this.profile.timeline_confirmed = true;
      if (this.profile.co_borrower) this.profile.co_borrower_confirmed = true;
      if (this.profile.gross_annual_income)
        this.profile.gross_annual_income_confirmed = true;
      if (this.profile.monthly_debt !== undefined)
        this.profile.monthly_debt_confirmed = true;
      if (this.profile.credit_range) this.profile.credit_range_confirmed = true;
      if (this.profile.property_value)
        this.profile.property_value_confirmed = true;
      if (this.profile.first_mortgage_balance !== undefined)
        this.profile.first_mortgage_balance_confirmed = true;
      if (this.profile.refinance_type)
        this.profile.refinance_type_confirmed = true;
      if (this.profile.target_price) this.profile.target_price_confirmed = true;
      if (this.profile.down_payment !== undefined)
        this.profile.down_payment_confirmed = true;
      if (this.profile.rent_own) {
        this.profile.rent_own_confirmed = true;
        if (this.profile.rent_own === 'own_selling') this.profile.rent_own_sell_intent_confirmed = true;
      }
      if (this.profile.realtor_status)
        this.profile.realtor_status_confirmed = true;
      if (this.profile.property_type)
        this.profile.property_type_confirmed = true;
      if (this.profile.job_tenure_type)
        this.profile.job_tenure_type_confirmed = true;
    }

    if (profile?.current_pending_field) {
      this.currentPendingField = profile.current_pending_field;
    } else {
      this.advanceWorkflow();
    }
  }

  getPendingField(): string | null {
    return this.currentPendingField;
  }

  getSoftPullExplanationCount(): number {
    return this.softPullExplanationCount;
  }

  getFieldAttemptCount(field: string): number {
    return this.fieldAttempts[field] || 0;
  }

  setCurrentPendingField(field: string | null): void {
    this.currentPendingField = field;
    this.profile.current_pending_field = field;
  }

  /**
   * Stage 6: a loan officer transfer is starting — remember where the application is, so Ailana
   * resumes there after the call. Call BEFORE the transfer moves the session to Stage 5.
   * Keeps an earlier saved position when the session is already past the application.
   */
  rememberFlowPosition(): void {
    if (!ailanaConfig.stage6Enabled) return;
    const pos = flowPositionToSave(this.activeStage, this.currentPendingField, !!this.profile.affordability_submitted);
    if (!pos) return;
    (this.profile as any).resume_stage = pos.stage;
    (this.profile as any).resume_field = pos.field;
    console.log(`[stage6]: saved the application position before the transfer stage=${pos.stage} field=${pos.field}`);
  }

  /** Stage 6: a ZIP the borrower states outright ("my zip is actually 37403") replaces an earlier one. */
  noteStatedZip(text: string): void {
    if (!ailanaConfig.stage6Enabled) return;
    // The soft-pull address check is about where they live, not the home they want.
    if (/^prefill_|address/.test(this.currentPendingField || "")) return;
    const t = this.profile.transaction_type;
    const g = this.profile.mortgage_goal;
    const isPurchase = !(t === "TT-REF" || t === "TT-HEL" || t === "TT-HEQ" || g === "refinance" || g === "heloc");
    const zip = statedZipIn(text, normalizeSpokenZip(text), isPurchase);
    if (!zip || zip === String(this.profile.zip_code || "")) return;
    console.log(`[stage6]: borrower stated ZIP ${zip} (was ${this.profile.zip_code || "none"})`);
    this.profile.zip_code = zip;
  }

  /** Stage 6: the saved application position (read once — cleared here), or null. */
  takeFlowPosition(): { stage: string; field: string } | null {
    const p = this.profile as any;
    const pos = flowPositionToSave(p.resume_stage, p.resume_field);
    delete p.resume_stage;
    delete p.resume_field;
    return pos;
  }

  /**
   * Returns true if the specified field (or current pending field) is a stage boundary
   * field whose completion triggers a workflow stage transition.
   */
  isStageBoundaryField(field?: string | null): boolean {
    const target = field ?? this.currentPendingField;
    if (!target) return false;

    // Deterministic fields MUST wait for extraction because they bypass the __pending__ fallback.
    // If they don't wait, the LLM starts at 0ms and re-asks the question instantly.
    if (this.isDeterministicField(target)) return true;

    const BOUNDARY_FIELDS = new Set([
      "mortgage_goal",
      "home_horizon",
      "job_tenure_type",
      "soft_pull_authorization",
      "assets_details",
      // Deterministic fields with async operations (like OTP modal / CRS API pull)
      "contact_name",
      "contact_email",
      "contact_mobile",
      "contact_confirm_display",
      "contact_confirm_correction",
      "otp_verification",
      "prefill_name_address",
      "prefill_employer",
      "prefill_accounts",
    ]);
    return BOUNDARY_FIELDS.has(target);
  }

  /**
   * Returns true if the field is handled deterministically in llmNode.
   * Deterministic fields bypass the __pending__ fallback entirely.
   */
  isDeterministicField(field?: string | null): boolean {
    const target = field ?? this.currentPendingField;
    if (!target) return false;
    const DETERMINISTIC_FIELDS = new Set([
      "stage2_closing_offer",
      "contact_full_name",
      "contact_email",
      "contact_mobile",
      "contact_confirm_display",
      "contact_confirm_correction",
      "otp_verification",
      "soft_pull_authorization",
      "prefill_name_address",
      "prefill_employer",
      "prefill_accounts",
      "prefill_credit_range",
      "declarations",
      "submit_confirmation",
      "military_rural",
      "affordability_panel_active",
      // Section 0: the reply must wait for extraction + routing (the next step depends on it)
      "section0",
      "section0_followup",
    ]);
    return DETERMINISTIC_FIELDS.has(target);
  }

  /**
   * Immediately stamps the active pending field with a sentinel or optimistic value so the
   * conversational LLM prompt reflects that an answer was received without
   * waiting for the background extractor to finish.
   *
   * The real extracted value is applied via applyCompletedExtractions() / reconcile once
   * the background turn resolves (~1.2s later, before the next user turn begins).
   */
  injectFallbackForPendingField(): void {
    const field = this.currentPendingField;
    if (!field) return;

    // Fields handled deterministically in llmNode — don't inject fallback,
    // they bypass the profile entirely.
    if (this.isDeterministicField(field)) return;

    // Only inject if the field is currently unset — don't overwrite a real value
    const currentValue = (this.profile as any)[field];
    if (
      currentValue !== undefined &&
      currentValue !== null &&
      currentValue !== ""
    )
      return;

    // ── Optimistic Boundary Transitions (0ms Fast-Path with Average/Default Values) ──
    const lastQuestion = this.getLastAssistantUtterance()?.toLowerCase() || "";
    const wasAskedCoBorrower =
      lastQuestion.includes("co-borrower") ||
      lastQuestion.includes("co borrower") ||
      lastQuestion.includes("applying on your own") ||
      lastQuestion.includes("joining you on the loan");

    if (field === "co_borrower" && wasAskedCoBorrower) {
      this.profile.co_borrower = "no"; // Default fallback value
      this.profile.co_borrower_confirmed = true;
      (this.profile as any)._optimistic_co_borrower = true;
      this.activeStage = "2";
      this.currentPendingField = "gross_annual_income";
      this.profile.bridge_to_say = "stage1_to_stage2";
      if (this.profile.timeline && !this.profile.heloc_timeline) {
        this.profile.heloc_timeline = this.profile.timeline;
        this.profile.heloc_timeline_confirmed = true;
      }
      if (ailanaConfig.section0Enabled) {
        // No-repeat rule: start Stage 2 at the first field that is actually missing.
        this.advanceWorkflow();
      }
      console.log(
        `[agent-hook][fallback] Optimistically advanced Stage 1 -> Stage 2 for field "co_borrower" (default="no"). LLM transitions immediately with bridge!`,
      );
      return;
    }

    if (field === "military_rural") {
      this.profile.military_rural = "neither"; // Default fallback value
      this.profile.military_rural_confirmed = true;
      this.currentPendingField = "job_tenure_type";
      console.log(
        `[agent-hook][fallback] Optimistically advanced field "military_rural" -> "job_tenure_type" (default="neither").`,
      );
      return;
    }

    if (field === "prior_refinance") {
      this.profile.prior_refinance = "no"; // Default fallback value
      this.profile.prior_refinance_confirmed = true;
      this.currentPendingField = "stay_duration_years";
      console.log(
        `[agent-hook][fallback] Optimistically advanced field "prior_refinance" -> "stay_duration_years" (default="no").`,
      );
      return;
    }

    if (field === "stay_duration_years") {
      this.profile.stay_duration_years = "5 years"; // Default fallback value
      this.profile.stay_duration_years_confirmed = true;
      this.currentPendingField = "job_tenure_type";
      console.log(
        `[agent-hook][fallback] Optimistically advanced field "stay_duration_years" -> "job_tenure_type" (default="5 years").`,
      );
      return;
    }

    if (field === "heloc_prior") {
      this.profile.heloc_prior = "no"; // Default fallback value
      this.profile.heloc_prior_confirmed = true;
      if (
        this.profile.heloc_timeline_confirmed ||
        this.profile.heloc_timeline ||
        this.profile.timeline
      ) {
        if (this.profile.timeline && !this.profile.heloc_timeline) {
          this.profile.heloc_timeline = this.profile.timeline;
          this.profile.heloc_timeline_confirmed = true;
        }
        this.currentPendingField = "job_tenure_type";
        console.log(
          `[agent-hook][fallback] Optimistically advanced field "heloc_prior" -> "job_tenure_type" (timeline already known).`,
        );
      } else {
        this.currentPendingField = "heloc_timeline";
        console.log(
          `[agent-hook][fallback] Optimistically advanced field "heloc_prior" -> "heloc_timeline" (default="no").`,
        );
      }
      return;
    }

    if (field === "heloc_timeline") {
      this.profile.heloc_timeline = "as soon as possible"; // Default fallback value
      this.profile.heloc_timeline_confirmed = true;
      this.currentPendingField = "job_tenure_type";
      console.log(
        `[agent-hook][fallback] Optimistically advanced field "heloc_timeline" -> "job_tenure_type" (default="as soon as possible").`,
      );
      return;
    }

    if (field === "job_tenure_type") {
      this.profile.job_tenure_type = "salaried"; // Default fallback value
      this.profile.job_tenure_type_confirmed = true;
      this.currentPendingField = this.closingOfferOrFollowup();
      console.log(
        `[agent-hook][fallback] Optimistically advanced field "job_tenure_type" -> "stage2_closing_offer" (default="salaried").`,
      );
      return;
    }

    (this.profile as any)[field] = "__pending__";
    console.log(
      `[agent-hook][fallback] Injected sentinel "__pending__" for field "${field}" — LLM proceeds immediately, extractor will overwrite.`,
    );
  }

  async onUserTurn(text: string): Promise<void> {
    console.log(
      `[audit-debug] 🔵 onUserTurn START | applicationId: ${this.applicationId}, sessionId: ${this.sessionId}, roomName: ${this.roomName}, stage: ${this.activeStage}, field: ${this.currentPendingField}`,
    );

    const _perfOnUserTurnStart = performance.now();
    let trimmed = text.trim();

    // Save pre-redaction text for Section 0 TRID gate detection (T4)
    const preRedactionText = trimmed;

    // Redact SSNs from user input to comply with TRID logging requirements
    if (ailanaConfig.section0Enabled) {
      // Section 0 safety net: SSN (incl. spoken / cut-off digits) AND street addresses.
      const sn = applySafetyNet(trimmed);
      trimmed = sn.text;
      this.safetyHit =
        sn.ssn || sn.address ? { ssn: sn.ssn, address: sn.address } : null;
    } else {
      trimmed = trimmed.replace(
        /\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g,
        "[REDACTED_SSN]",
      );
    }

    // Pre-clean STT currency artifacts for credit score if currentPendingField is credit_range or if user input contains e.g. "$710000" / "710000"
    if (
      this.currentPendingField === "credit_range" ||
      (!this.profile.credit_range_confirmed && this.activeStage === "2")
    ) {
      trimmed = trimmed.replace(
        /\$?(\d{3})(?:000|,000|\.00)\b/g,
        (match, p1) => {
          const score = parseInt(p1, 10);
          if (score >= 300 && score <= 850) {
            console.log(
              `[context-manager]: Pre-cleaned STT credit score artifact in input: "${match}" -> "${p1}"`,
            );
            return p1;
          }
          return match;
        },
      );
    }

    if (!trimmed || trimmed.startsWith("SYSTEM_")) return;
    if (this.lowConfidence) {
      console.log(
        "[context-manager]: Low confidence detected. Skipping data extraction for this turn.",
      );
      return;
    }
    if (trimmed === this.lastProcessedInput) {
      console.log(
        `[context-manager]: Input "${trimmed}" already processed. Skipping duplicate onUserTurn.`,
      );
      return;
    }
    this.lastProcessedInput = trimmed;
    this.currentUserText = trimmed;
    this.noteStatedZip(trimmed);
    this.turnLog.push({ role: "user", text: trimmed, timestamp: Date.now() });
    this.turnCount += 1;

    // The loan officer offer (two unanswered replies) is answered by this reply — it closes now.
    // Not counted as another try; if the field is still unanswered afterwards, it is skipped.
    // A question about it (e.g. "what would the loan officer do?") keeps it open for the next reply.
    const offerField = (this.profile as any)._transferOfferFor ?? null;
    const offerQuestion = !!offerField && isLikelyQuestion(trimmed);
    this.transferOfferAnsweredThisTurn = !!offerField && !offerQuestion && offerField === this.currentPendingField;
    if (offerField && !offerQuestion) (this.profile as any)._transferOfferFor = null;
    this.declineIfUnanswered = this.transferOfferAnsweredThisTurn ? offerField : null;

    if (ailanaConfig.section0Enabled) {
      // Section 0: one universal extraction per turn, started in parallel with the stage logic.
      this.lastSection0Text = trimmed;
      const uniPromise = extractUniversal({
        text: trimmed,
        lastAssistant: this.getLastAssistantUtterance(),
        track: this.profile.transaction_type ?? null,
        knownKeys: this.ledger.known().map((e) => e.key),
      });
      if (this.activeStage === "0") {
        await this.runSection0Turn(uniPromise);
        await this.saveConversationTurn("user", trimmed);
        await this.syncToDatabase();
        return;
      }
      await this.runStageTurn(trimmed, _perfOnUserTurnStart);
      await this.applyUniversalExtraction(uniPromise);
      this.settleUnansweredField();
      return;
    }

    // Flag off: the demo build's opening routing (signals, TRID gate, Q9 / Q9-MULTI /
    // mixed intent / holdouts). Restored after the Nov 12 merge (e35c9d3) dropped it
    // while keeping the "Stage 1 extraction needs Q9_confirmed" gate, so the goal
    // could never be captured and every caller fell into the purchase questions.
    if (await this.runFlagOffOpeningRouting(trimmed, preRedactionText, _perfOnUserTurnStart)) return;

    await this.runStageTurn(trimmed, _perfOnUserTurnStart);
    this.settleUnansweredField();
  }

  /** Flag-off opening routing (Layer 0). Returns true when this turn is fully handled. */
  private async runFlagOffOpeningRouting(
    trimmed: string,
    preRedactionText: string,
    _perfOnUserTurnStart: number,
  ): Promise<boolean> {
    if (this.profile.holdout_routed && this.activeStage === "5") {
      console.log("[section0]: 🚧 Holdout handoff complete in Stage 5 — saving turn.");
      await this.saveConversationTurn("user", trimmed);
      await this.syncToDatabase();
      return true;
    }

    // First user turn in Stage 1: pure-regex signal scan + TRID gate + Q9-MULTI / mixed / holdout.
    if (this.activeStage === "1" && this.turnCount === 1 && !this.profile.Q9_confirmed) {
      const _tSection0 = performance.now();
      this.extractOpeningSignals(preRedactionText, trimmed);
      this.applyTridGate();

      const holdout = getHoldoutFormulation(this.profile.signals_found || []);
      if (holdout && !this.profile.holdout_routed) {
        this.applyHoldoutRouting();
        console.log(`[section0]: 🚧 Holdout signal ${holdout.signal} detected on opening turn — routed to MLO. Stage 1 blocked.`);
      } else {
        const ttSignals = (this.profile.signals_found || []).filter((s) => s.startsWith("TT-"));
        if (ttSignals.length >= 2) {
          console.log(`[section0]: 🔀 Mixed intent detected on opening turn: [${ttSignals.join(", ")}]. Awaiting borrower choice.`);
        } else {
          if ((this.profile.signals_found?.length ?? 0) >= 2 && !this.profile.Q9_MULTI_delivered) {
            this.evaluateQ9Multi();
          }
          if (this.profile.signals_found?.includes("TT-HEL-AMBIG") && !this.profile.equity_disambig_delivered) {
            this.profile.equity_disambig_delivered = true;
            console.log("[section0]: ⚖️ Equity disambiguation delivered on opening turn (signals_found includes TT-HEL-AMBIG).");
          }
        }
      }
      console.log(`[perf] context-manager Section 0 extraction + TRID gate + Q9-MULTI/mixed/holdout: ${(performance.now() - _tSection0).toFixed(1)}ms`);
      if (this.profile.holdout_routed || !this.profile.Q9_confirmed) {
        await this.saveConversationTurn("user", trimmed);
        await this.syncToDatabase();
        return true;
      }
      return false;
    }

    // Turn 2+ in Stage 1 before the goal is confirmed: resolve Q9 / disambiguation / mixed / holdout.
    if (this.activeStage === "1" && !this.profile.Q9_confirmed) {
      if (this.profile.holdout_routed) {
        console.log("[section0]: 🚧 Holdout active — maintaining Stage 1 block. Extracting holdout contact info.");
        extractHoldoutContactInfo(trimmed, this.profile);
      } else {
        this.evaluateQ9Routing(trimmed);
        if (this.profile.holdout_routed) {
          console.log(`[perf] context-manager onUserTurn TOTAL (holdout routed on turn 2+): ${(performance.now() - _perfOnUserTurnStart).toFixed(1)}ms`);
        }
      }
      await this.saveConversationTurn("user", trimmed);
      await this.syncToDatabase();
      return true;
    }
    return false;
  }

  /** The existing per-stage turn logic (unchanged). */
  private async runStageTurn(
    trimmed: string,
    _perfOnUserTurnStart: number,
  ): Promise<void> {
    // Handle Stage 2 pending confirmations local loop directly on this turn
    if (
      this.activeStage === "2" &&
      this.profile.pending_confirm_field &&
      this.profile.pending_confirm_value != null
    ) {
      const _t = performance.now();
      await this.handleStage2Confirmation(trimmed);
      console.log(
        `[perf] context-manager handleStage2Confirmation: ${(performance.now() - _t).toFixed(1)}ms`,
      );
      console.log(
        `[perf] context-manager onUserTurn TOTAL: ${(performance.now() - _perfOnUserTurnStart).toFixed(1)}ms`,
      );
      return;
    }

    // 1. Handle global pending confirmations first (excluding Stage 2 which has local loop logic)
    const _tGlobalConfirm = performance.now();
    const handled = await this.handleGlobalConfirmation(trimmed);
    console.log(
      `[perf] context-manager handleGlobalConfirmation: ${(performance.now() - _tGlobalConfirm).toFixed(1)}ms (handled=${handled})`,
    );
    if (handled) {
      console.log(
        `[perf] context-manager onUserTurn TOTAL: ${(performance.now() - _perfOnUserTurnStart).toFixed(1)}ms`,
      );
      return;
    }

    // 2. Check if the user is correcting an already confirmed field
    const _tGlobalCorrect = performance.now();
    const corrected = await this.checkForGlobalCorrections(trimmed);
    console.log(
      `[perf] context-manager checkForGlobalCorrections: ${(performance.now() - _tGlobalCorrect).toFixed(1)}ms (corrected=${corrected})`,
    );
    if (corrected) {
      console.log(
        `[perf] context-manager onUserTurn TOTAL: ${(performance.now() - _perfOnUserTurnStart).toFixed(1)}ms`,
      );
      return;
    }

    // 3. Track attempts for the current pending field
    if (this.currentPendingField) {
      const userIsAsking = isLikelyQuestion(trimmed);
      const creditCheckRunning =
        this.currentPendingField === "soft_pull_authorization" &&
        this.profile.soft_pull_consent === "accepted";

      if (creditCheckRunning) {
        console.log(
          `[context-manager]: spoke during the credit check — not counted as a try (consent is already given).`,
        );
      } else if (userIsAsking) {
        console.log(
          `[context-manager]: Q&A turn detected for "${this.currentPendingField}" — not counting against attempt limit.`,
        );
      } else if (this.transferOfferAnsweredThisTurn) {
        console.log(
          `[context-manager]: reply to the loan officer offer for "${this.currentPendingField}" — not counted as another try.`,
        );
      } else {
        const attempts =
          (this.fieldAttempts[this.currentPendingField] || 0) + 1;
        this.fieldAttempts[this.currentPendingField] = attempts;
        console.log(
          `[context-manager] Attempt count for "${this.currentPendingField}" is ${attempts}`,
        );
        // Where the loan officer offer applies, it comes after the second unanswered reply and
        // its answer settles the field; the try limit is then only a backstop.
        const maxAttempts = transferOfferApplies(this.activeStage, this.currentPendingField) ? 4 : 3;
        if (
          attempts >= maxAttempts &&
          this.currentPendingField !== "contact_email" &&
          this.currentPendingField !== "contact_mobile"
        ) {
          // Skipped after this reply's extraction (settleUnansweredField), never before it —
          // an answer given on this try is kept.
          console.log(
            `[context-manager] Max attempts reached for "${this.currentPendingField}". Skipping it unless this reply answers it.`,
          );
          this.declineIfUnanswered = this.currentPendingField;
        }
      }
    }

    if (
      !this.currentPendingField &&
      !["3", "3A", "3B"].includes(this.activeStage.toUpperCase())
    ) {
      console.log(
        `[perf] context-manager onUserTurn TOTAL (no pending field): ${(performance.now() - _perfOnUserTurnStart).toFixed(1)}ms`,
      );
      return;
    }

    // 4. Run extraction for the current stage — exactly ONE call per turn.
    // extractMultipleFields already captures all fields in a single request;
    // looping only causes multiple sequential extraction calls when several fields
    // are answered at once.
    const _tExtract = performance.now();
    console.log(
      `[audit-debug] 🚀 Starting extraction | stage: ${this.activeStage}, field: ${this.currentPendingField}`,
    );

    if (this.activeStage === "1") {
      if (!this.profile.Q9_confirmed) {
        console.log(
          "[section0]: 🚧 Stage 1 extraction blocked because Q9_confirmed is false.",
        );
        return;
      }
      await this.runStage1Extraction(trimmed);
    } else if (this.activeStage === "2") {
      await this.runStage2Extraction(trimmed);
    } else if (this.activeStage === "2.5") {
      await this.runStage25Extraction(trimmed);
    } else if (this.activeStage === "3") {
      await this.runStage3Extraction(trimmed);
    } else if (this.activeStage === "3A") {
      await this.runStage3AExtraction(trimmed);
    } else if (this.activeStage === "3B") {
      await this.runStage3BExtraction(trimmed);
    } else if (this.activeStage === "4") {
      await this.runStage4Extraction(trimmed);
    } else if (this.activeStage === "5") {
      await this.runStage5Extraction(trimmed);
    }
    console.log(
      `[perf] context-manager stage${this.activeStage} extraction: ${(performance.now() - _tExtract).toFixed(1)}ms`,
    );
    console.log(
      `[perf] context-manager onUserTurn TOTAL: ${(performance.now() - _perfOnUserTurnStart).toFixed(1)}ms`,
    );

    // ── DATABASE PERSISTENCE ────────────────────────────────────────────────
    // Save user turn to database and sync profile state
    await this.saveConversationTurn("user", trimmed);
    await this.syncToDatabase();
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Section 0 (SECTION_0_ENABLED) — memory, routing, no-repeat sync
  // ──────────────────────────────────────────────────────────────────────────

  /** Stage "0": extract → ledger → router (code decides) → maybe set the track. */
  private async runSection0Turn(
    uniPromise: Promise<UniversalExtraction>,
  ): Promise<void> {
    const ex = await uniPromise;
    ingestExtraction(ex, this.ledger, this.turnCount, this.activeStage);

    const out = routeSection0({
      goal: this.ledger.value<GoalClass>("goal.primary") ?? ex.goal,
      secondaryGoal:
        this.ledger.value<GoalClass>("goal.secondary") ?? ex.secondaryGoal,
      refiKeepFirst: this.ledger.value<boolean>("refi.keep_first") ?? null,
      equityFixed:
        this.ledger.value<boolean>("equity.fixed_preference") ?? null,
      intent: ex.intent,
      state: this.section0State,
      factsShared: ex.facts.length > 0,
      paidOff: this.ledger.value<boolean>("equity.paid_off") ?? null,
      hardship:
        (this.ledger.value<number>("situation.delinquent_months") ?? 0) > 0, // behind on payments (a fact); the general hardship flag only adds the compliance note
      inheritedHome: this.ledger.value<boolean>("situation.inherited_home") === true,
    });
    this.section0State = out.state;
    this.section0Decision = out.decision;
    console.log(
      `[section0] decision=${out.decision.kind}${"track" in out.decision ? ":" + out.decision.track : ""}${"which" in out.decision ? ":" + out.decision.which : ""} intent=${ex.intent} goal=${this.ledger.value("goal.primary") ?? "-"}`,
    );

    if (out.decision.kind === "set_track") {
      this.setSection0Track(out.decision.track, out.decision.refinanceType);
    } else {
      // Facts still go into the profile so nothing is re-asked once the track starts.
      this.syncLedger();
    }
    this.updateHandoff(ex);
    await this.checkUnstatedState();
    this.queueComplianceNotes(ex);
  }

  /**
   * Memory only, no decisions: a turn that another feature owns (the spoken loan-officer transfer
   * interceptor, or conversational scheduling) still lands in the Fact Ledger, so nothing the borrower
   * says is lost. It never routes, never starts a Section 0 handoff, and never queues notes or quick checks.
   */
  async rememberOnly(text: string): Promise<void> {
    if (!ailanaConfig.section0Enabled) return;
    const safe = applySafetyNet((text ?? "").trim()).text;
    if (!safe) return;
    try {
      const ex = await extractUniversal({
        text: safe,
        lastAssistant: this.getLastAssistantUtterance(),
        track: this.profile.transaction_type ?? null,
        knownKeys: this.ledger.known().map((e) => e.key),
      });
      const r = ingestExtraction(
        ex,
        this.ledger,
        this.turnCount,
        this.activeStage,
      );
      if (r.changed.length) {
        const written = this.syncLedger();
        if (written.length && this.activeStage !== "0") this.advanceWorkflow();
        console.log(
          `[section0] memory-only turn (owned by another feature) — stored: ${r.changed.join(", ")}`,
        );
      }
    } catch (err) {
      console.warn("[section0] memory-only extraction failed:", err);
    }
  }

  /**
   * A city named without its state (e.g. "Cleveland"): when the extractor's state is outside the lender's
   * states, no ZIP was given and the borrower is not relocating, check whether they actually named the
   * state. If not, the state is a guess → one quick check ("Cleveland, Tennessee, or Cleveland, Ohio?")
   * before any out-of-area note. Never a guess (CLAUDE.md). Checked once per place.
   */
  private async checkUnstatedState(): Promise<void> {
    if (!ailanaConfig.section0Enabled) return;
    const entry = this.ledger.get("location.area");
    const v = entry?.value as
      | { city?: string; state?: string | null; zip?: string | null }
      | undefined;
    if (
      !entry ||
      entry.status === "needs_clarification" ||
      !v?.city ||
      !v.state ||
      v.zip
    )
      return;
    if (this.ledger.value("situation.relocation") !== undefined) return; // moving away: the destination stands
    if (lenderStates().includes(String(v.state).toUpperCase())) return;
    const key = `${v.city}|${v.state}`.toLowerCase();
    if (this.placeChecked.has(key)) return;
    this.placeChecked.add(key);
    const said = await checkStateSaid(this.lastSection0Text, v.city);
    if (said !== false) return; // they named it (or the check could not run): keep it
    this.ledger.upsert(
      {
        key: "location.area",
        value: { ...v, state: null, guessed_state: v.state },
        raw: entry.raw,
        status: "needs_clarification",
        clarify: "state",
      },
      this.turnCount,
      this.activeStage,
    );
    this.syncLedger();
    console.log(
      `[section0] ${v.city}: state not said (guess ${v.state}, outside ${lenderStates().join("/")}) → one quick check, no out-of-area note yet`,
    );
  }

  /** Track chosen by the router: hand off to the existing Stage 1 / Stage 2 flow. */
  private setSection0Track(
    track: "TT-PUR" | "TT-REF" | "TT-HEL" | "TT-HEQ",
    refinanceType?: "cash_out" | "rate_term",
  ): void {
    const goal =
      track === "TT-PUR"
        ? "purchase"
        : track === "TT-REF"
          ? "refinance"
          : "heloc";
    this.profile.transaction_type = track;
    this.profile.mortgage_goal = goal;
    this.profile.mortgage_goal_confirmed = true;
    this.profile.Q9_confirmed = true;
    if (refinanceType) {
      this.profile.refinance_type = refinanceType;
      this.profile.refinance_type_confirmed = true;
    }
    const secondary = this.ledger.value<string>("goal.secondary");
    if (secondary) (this.profile as any).secondary_intent = secondary;
    (this.profile as any).section0_complete = true;
    this.activeStage = "1";
    this.currentPendingField = null;
    this.syncLedger();
    this.advanceWorkflow();
    console.log(
      `[section0] ✅ track set: ${track}${refinanceType ? " (" + refinanceType + ")" : ""} → stage ${this.activeStage}, next: ${this.currentPendingField}`,
    );
  }

  /** Stages ≥ 1: fold this turn's universal extraction into the ledger and skip anything now known. */
  private async applyUniversalExtraction(
    uniPromise: Promise<UniversalExtraction>,
  ): Promise<void> {
    const ex = await uniPromise;
    const r = ingestExtraction(
      ex,
      this.ledger,
      this.turnCount,
      this.activeStage,
    );
    const switched = this.maybeSwitchTrack(ex, r.changed);
    const written = this.syncLedger();
    // A follow-up is asked once: answered or not ("not sure"), the flow moves on.
    if (
      switched ||
      r.changed.length ||
      written.length ||
      this.currentPendingField === "section0_followup"
    ) {
      const before = this.currentPendingField;
      this.advanceWorkflow();
      if (before !== this.currentPendingField) {
        console.log(
          `[next-question] ledger filled known facts → next: ${this.currentPendingField} (was ${before})`,
        );
      }
    }
    this.updateHandoff(ex);
    await this.checkUnstatedState();
    this.queueComplianceNotes(ex);
  }

  /**
   * S0-27/28 — loan officer transfer and callback, decided by code from the extractor's intent:
   *   transfer request → (loan officer available) ask once to confirm → next turn: if they said yes,
   *   the model calls `transfer_to_loan_officer`; (unavailable) → offer a call back.
   *   callback request / accepted → collect day, time, time zone → `schedule_callback`, once.
   * "Never mind" before the transfer cancels it. Each action happens at most once.
   */
  private updateHandoff(ex: UniversalExtraction): void {
    const prev = this.handoff;
    const set = (mode: HandoffMode, afterUnavailable = false) => {
      this.handoff = { mode, turn: this.turnCount, afterUnavailable };
      console.log(
        `[section0] handoff → ${mode}${afterUnavailable ? " (no loan officer available)" : ""}`,
      );
    };
    if (ex.intent === "cancels_transfer") {
      if (
        prev &&
        (prev.mode === "confirm_asked" || prev.mode === "confirm_answer")
      ) {
        this.handoff = null;
        console.log("[section0] handoff cancelled — resuming");
      }
      return;
    }
    if (prev?.mode === "transferred") return;
    if (prev?.mode === "confirm_asked") {
      // Prevent stalling: if the user has been in confirm_asked for 4+ turns without
      // confirming, they are probably not going to transfer — reset to normal flow.
      if (this.turnCount - prev.turn >= 4) {
        this.handoff = null;
        console.log("[section0] confirm_asked max-turn guard hit — resetting handoff");
        return;
      }
      // Only advance to confirm_answer on affirmative intent.
      // Questions, concerns, declines, and off-topic replies stay in confirm_asked
      // so the LLM can address them before attempting the transfer.
      const nonAffirmativeIntents = new Set([
        "asks_question",
        "declines_to_answer",
        "concern_or_worry",
        "off_topic",
      ]);
      if (!nonAffirmativeIntents.has(ex.intent)) {
        set("confirm_answer");
      }
      return;
    }
    if (prev?.mode === "callback") {
      if (ex.intent === "declines_to_answer" && prev.afterUnavailable) {
        this.handoff = null;
        return;
      }
      if (this.turnCount - prev.turn > 6) {
        this.handoff = null;
        return;
      } // never stall in callback mode
      return;
    }
    if (prev?.mode === "confirm_answer") this.handoff = null; // a turn passed without a transfer → back to normal
    if (ex.intent === "requests_callback" && prev?.mode !== "booked") {
      set("callback");
      return;
    }
    if (ex.intent === "requests_transfer_now") {
      if (this.mloAvailable()) set("confirm_asked");
      else set("callback", true);
    }
  }

  /** Whether the loan officer line is open (simulation: scenario userdata; production: assumed until D1). */
  setMloAvailability(fn: () => boolean): void {
    this.mloAvailable = fn;
  }

  /** The pending clarification to ask now (stages ≥ 1), or null. Each is asked once — never a loop. */
  private nextQuickCheck(): { key: string; label: string; ask: string } | null {
    if (!ailanaConfig.section0Enabled || this.isHandoffActive()) return null;
    return nextQuickCheckFor(this.ledger, this.quickChecksAsked);
  }

  /** A quick check is due this reply — scripted fast paths must not skip it. */
  hasQuickCheckDue(): boolean {
    return this.activeStage !== "0" && this.nextQuickCheck() !== null;
  }

  /** A compliance note that asks the borrower something takes the turn (the next question waits one turn). */
  private noteTaskText(): string | null {
    const n = this.pendingNotes.find((x) => x.takesTurn);
    return n
      ? `CURRENT TASK:\n${n.text} Ask only this — the other questions can wait until next turn.`
      : null;
  }

  /** A compliance note is waiting for this reply — scripted fast paths must not skip it. */
  hasPendingComplianceNotes(): boolean {
    return this.pendingNotes.length > 0;
  }

  /** A transfer or callback is being arranged → the model must be free to call the handoff tools. */
  isHandoffActive(): boolean {
    const m = this.handoff?.mode;
    // 'transferred' is an end state: the model replies (no scripted intake question) and no quick checks run.
    return (
      m === "confirm_asked" ||
      m === "confirm_answer" ||
      m === "callback" ||
      m === "transferred"
    );
  }

  getHandoffMode(): HandoffMode | null {
    return this.handoff?.mode ?? null;
  }

  /** Called by the handoff tools after the action really happened. */
  onHandoffResult(result: "transferred" | "booked" | "noted"): void {
    if (result === "noted") {
      // Nothing was booked (calendar unavailable): the request was passed on — close the handoff, never call it booked.
      console.log("[section0] handoff done: call back request noted (not booked)");
      this.handoff = null;
      return;
    }
    this.handoff = {
      mode: result,
      turn: this.turnCount,
      afterUnavailable: false,
    };
    console.log(`[section0] handoff done: ${result}`);
  }

  /** The borrower left the call-back flow (e.g. declined in the calendar scheduling flow) → resume normally. */
  clearHandoff(): void {
    if (this.handoff) console.log(`[section0] handoff cleared (was ${this.handoff.mode})`);
    this.handoff = null;
  }

  private handoffTaskText(): string | null {
    const h = this.handoff;
    if (!h) return null;
    if (h.mode === "confirm_asked") {
      return "CURRENT TASK (loan officer request):\nThey asked for a licensed loan officer. Do NOT ask any qualifying questions. Ask once, briefly, whether they would like you to connect them with a licensed loan officer now. Do NOT call any tool yet.";
    }
    if (h.mode === "confirm_answer") {
      return "CURRENT TASK (loan officer transfer — CONFIRMED):\nThe customer already confirmed the transfer in a previous turn. Call transfer_to_loan_officer NOW immediately — do NOT ask again, do NOT add any phrase like \"just to be sure\" or \"are you certain\", do NOT seek additional confirmation. Just call the tool once with a brief summary from KNOWN FACTS, then say you are connecting them and end your reply. If their current message somehow says \"no\" or \"never mind\", say that is fine and continue; otherwise call the tool.";
    }
    if (h.mode === "callback") {
      const lead = h.afterUnavailable
        ? "No licensed loan officer is available right now. Say so plainly and offer to set up a call back. If they want one: "
        : "They want a call back from a licensed loan officer. ";
      return `CURRENT TASK (call back):\n${lead}get the day, an exact time (if they give a range like "after 3", ask which time) and their time zone — ask only for what they have not said yet, one at a time. As soon as you have all three, call the schedule_callback tool once FIRST — only after it returns, read the booking back (day, time, time zone) and end your reply there, with no other question. Do not confirm anything before the tool has run. Do NOT ask qualifying questions, do NOT offer or attempt a transfer, and never say it is booked unless the tool was called.`;
    }
    if (h.mode === "transferred") {
      return "CURRENT TASK (loan officer transfer):\nYou have already started connecting them with a licensed loan officer — do not call the tool again. Do NOT ask qualifying questions or restart intake. Say briefly that they are being connected; answer only if they ask something.";
    }
    if (h.mode === "booked") {
      return 'CURRENT TASK (callback booked — close gracefully):\nThe call back has been booked. Ask if there is anything else you can help with. If they say no or indicate they are done, deliver the closing: "It was great speaking with you today! To prepare for your call, you may want to have your recent pay stubs, W-2s, and bank statements handy. You can close this window whenever you are ready — everything from our conversation has been saved. Take care!" Do NOT offer to schedule another callback or transfer. If they have a follow-up question, answer it helpfully, then offer the closing again.';
    }
    return null;
  }

  /** S0-23: compliance responses chosen by code from the extractor's flags and the ledger (each once). */
  private queueComplianceNotes(ex: UniversalExtraction): void {
    const t = this.profile.transaction_type;
    const continueWith =
      t === "TT-PUR"
        ? "let's pick up with your home purchase"
        : t === "TT-REF"
          ? "let's pick up with your refinance"
          : t === "TT-HEL" || t === "TT-HEQ"
            ? "let's pick up with your home equity options"
            : "let's get started";
    const notes = complianceNotes({
      flags: ex.flags,
      ledger: this.ledger,
      channel: this.channel,
      continueWith,
      licensedStates: lenderStates(),
      safetyHit: this.safetyHit,
      turn: this.turnCount,
      intent: ex.intent,
      shown: [...this.notesShown, ...this.pendingNotes.map((n) => n.id)],
    });
    if (notes.length) {
      this.pendingNotes.push(...notes);
      console.log(
        `[section0] compliance notes this turn: ${notes.map((n) => n.id).join(", ")}`,
      );
    }
  }

  /** Voice or text channel — decides e.g. whether the privacy link is read out (never in voice). */
  setChannel(channel: "voice" | "text"): void {
    this.channel = channel;
  }

  private syncLedger(): string[] {
    return syncLedgerToProfile(this.ledger, this.profile, this.ledgerSynced);
  }

  /**
   * S0-18 — the borrower changes their goal after the track is set ("actually I already
   * own and want to refinance"). Code switches the track before the Stage 2 closing
   * offer; every shared fact (name, income, debts, credit, co-borrower, location …)
   * stays. Profile fields that only belong to the old track are cleared; the ledger
   * keeps what was said, so switching back restores them.
   */
  private maybeSwitchTrack(
    ex: UniversalExtraction,
    changed: FactKey[],
  ): boolean {
    if (this.activeStage !== "1" && this.activeStage !== "2") return false;
    if (this.currentPendingField === "stage2_closing_offer") return false;
    if (
      !changed.some(
        (k) =>
          k === "goal.primary" ||
          k === "refi.keep_first" ||
          k === "equity.fixed_preference",
      )
    )
      return false;
    const current = (this.profile.transaction_type as Track | null) ?? null;
    const sw = trackSwitchFor({
      goal: this.ledger.value<GoalClass>("goal.primary") ?? null,
      intent: ex.intent,
      refiKeepFirst: this.ledger.value<boolean>("refi.keep_first") ?? null,
      equityFixed:
        this.ledger.value<boolean>("equity.fixed_preference") ?? null,
      currentTrack: current,
      currentRefinanceType:
        (this.profile.refinance_type as "cash_out" | "rate_term" | null) ??
        null,
    });
    if (!sw) return false;

    // Leaving a track: clear its own fields from the profile (the sync marks stay, so they
    // aren't written straight back). Entering a track: drop its sync marks so the ledger
    // refills whatever the borrower already said for it.
    const p = this.profile as any;
    const OWN: Partial<Record<Track, { fields: string[]; syncIds: string[] }>> =
      {
        "TT-PUR": {
          fields: [
            "target_price",
            "down_payment",
            "realtor_status",
            "rent_own",
            "rent_own_sell_intent",
          ],
          syncIds: [
            "purchase.price",
            "purchase.down_payment|funds.total|purchase.zero_down_goal",
            "housing.current",
          ],
        },
        "TT-REF": {
          fields: ["refinance_type"],
          syncIds: ["goal.refi_purpose"],
        },
      };
    const leaving = current ? OWN[current] : undefined;
    if (leaving && (sw.track !== current || sw.refinanceType)) {
      for (const f of leaving.fields) {
        p[f] = null;
        if (`${f}_confirmed` in p) p[`${f}_confirmed`] = false;
      }
    }
    const entering = sw.track !== current ? OWN[sw.track] : undefined;
    if (entering)
      for (const id of entering.syncIds) delete this.ledgerSynced[id];

    const goal =
      sw.track === "TT-PUR"
        ? "purchase"
        : sw.track === "TT-REF"
          ? "refinance"
          : "heloc";
    this.profile.transaction_type = sw.track;
    this.profile.mortgage_goal = goal;
    this.profile.mortgage_goal_confirmed = true;
    if (sw.refinanceType) {
      this.profile.refinance_type = sw.refinanceType;
      this.profile.refinance_type_confirmed = true;
    }
    this.currentPendingField = null;
    this.trackSwitches++;
    this.trackSwitchNotice =
      goal === "heloc"
        ? sw.track === "TT-HEQ"
          ? "home equity loan"
          : "home equity line of credit"
        : goal;
    console.log(
      `[section0] 🔀 track switched: ${current} → ${sw.track}${sw.refinanceType ? " (" + sw.refinanceType + ")" : ""} — shared facts kept`,
    );
    return true;
  }

  /**
   * End of Stage 2: the closing offer — unless a stated situation still needs one
   * follow-up (e.g. expected rent on a home they're keeping). Each follow-up is asked
   * at most once. Flag off → always the closing offer (demo behaviour).
   */
  private closingOfferOrFollowup(): string {
    if (ailanaConfig.section0Enabled) {
      const fu = nextSituationalFollowup(this.ledger, this.followupsAsked);
      if (fu) {
        if (this.activeFollowup?.id !== fu.id)
          console.log(
            `[next-question] situational follow-up before the closing offer: ${fu.id}`,
          );
        this.activeFollowup = fu;
        return "section0_followup";
      }
    }
    this.activeFollowup = null;
    return "stage2_closing_offer";
  }

  /**
   * Section 0: situational follow-ups (e.g. the rent on a home they're keeping, work before a job that
   * hasn't started, when a bankruptcy was discharged) are asked early in Stage 2 — right after the track's
   * first questions — each at most once (onAgentTurn marks it asked once Ailana has said it).
   */
  private takeStage2Followup(): boolean {
    if (!ailanaConfig.section0Enabled) return false;
    const fu = nextSituationalFollowup(this.ledger, this.followupsAsked);
    if (!fu) {
      this.activeFollowup = null;
      return false;
    }
    if (this.activeFollowup?.id !== fu.id)
      console.log(`[next-question] situational follow-up: ${fu.id}`);
    this.activeFollowup = fu;
    this.currentPendingField = "section0_followup";
    return true;
  }

  /**
   * Voice fast path guard: the job-tenure answer would normally trigger the closing
   * offer script at 0 ms. If a follow-up is still needed, switch to it instead.
   */
  takeFollowupBeforeClosingOffer(): boolean {
    if (!ailanaConfig.section0Enabled || this.activeStage !== "2") return false;
    const fu = nextSituationalFollowup(this.ledger, this.followupsAsked);
    if (!fu) return false;
    this.activeFollowup = fu;
    this.currentPendingField = "section0_followup";
    console.log(
      `[next-question] follow-up "${fu.id}" asked before the closing offer (fast path held back)`,
    );
    return true;
  }

  /** The job-tenure question built from what is already known (Section 0). */
  getJobTenureQuestion(): string {
    return jobTenureQuestion(this.ledger, this.profile.co_borrower === "yes");
  }

  /** The intent question was asked by code right after the channel card tap (S0-25): it counts as asked once. */
  markIntentAsked(): void {
    if (!ailanaConfig.section0Enabled || this.section0State.intentAsked) return;
    this.section0State = {
      ...this.section0State,
      intentAsked: true,
      clarifyAsked: [...this.section0State.clarifyAsked, "three_options"],
      unclearCount: 1,
    };
  }

  /** Serializable Section 0 state — sent to the frontend with every stage update and restored on reconnect. */
  getSection0Snapshot(): Section0Snapshot | null {
    if (!ailanaConfig.section0Enabled) return null;
    return {
      ledger: this.ledger.serialize(),
      state: this.section0State,
      // Once-per-session bookkeeping, so a resumed conversation never repeats a note or a quick check.
      session: {
        notesShown: [...this.notesShown],
        quickChecksAsked: [...this.quickChecksAsked],
        trackSwitches: this.trackSwitches,
      },
    };
  }

  /**
   * Restore Section 0 memory from a snapshot (the frontend copy on reconnect, or the database
   * `section0_state` column on resume). Safe with null / malformed input and with older snapshots
   * that have no `session` part. Does nothing with the flag off.
   */
  restoreSection0Snapshot(snap: unknown, source = "snapshot"): void {
    if (!ailanaConfig.section0Enabled || !snap || typeof snap !== "object")
      return;
    const s = snap as Partial<Section0Snapshot>;
    this.ledger = FactLedger.hydrate(s.ledger);
    if (s.state && typeof s.state === "object")
      this.section0State = { ...initialSection0State(), ...s.state };
    if (s.session && typeof s.session === "object") {
      if (Array.isArray(s.session.notesShown))
        this.notesShown = s.session.notesShown.filter(
          (x) => typeof x === "string",
        );
      if (Array.isArray(s.session.quickChecksAsked))
        this.quickChecksAsked = s.session.quickChecksAsked.filter(
          (x) => typeof x === "string",
        );
      if (typeof s.session.trackSwitches === "number")
        this.trackSwitches = s.session.trackSwitches;
    }
    this.ledgerSynced = {};
    console.log(
      `[section0] ♻️ restored Fact Ledger from ${source} (${this.ledger.size()} facts)`,
    );
  }

  getFactLedger(): FactLedger {
    return this.ledger;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Stage 2.5 (Affordability Panel) Extraction
  // ──────────────────────────────────────────────────────────────────────────
  private async runStage25Extraction(text: string): Promise<void> {
    console.log(
      `[audit-debug] 🔍 runStage25Extraction called | stage: ${this.activeStage}, field: ${this.currentPendingField}, userText: "${text}"`,
    );

    const lastQuestion = this.getLastAssistantUtterance();
    let field = this.currentPendingField;

    // If AUS findings were delivered, advance to Stage 5 escalation preference
    if (field === "fd1_delivery" || field === "fd2_delivery") {
      this.activeStage = "5";
      this.currentPendingField = "escalation_preference";
      field = "escalation_preference";
      await this.runStage5Extraction(text);
      return;
    }

    if (
      /\b(connect(\s+me)?\s+(?:to\s+)?(?:a\s+|the\s+)?loan\s*officer|transfer(\s+me)?\s+(?:to\s+)?(?:a\s+|the\s+)?loan\s*officer|speak\s+(?:to|with)\s+(?:a\s+|the\s+)?loan\s*officer|call\s+(?:a\s+|the\s+)?loan\s*officer|connect\s+me\s+right\s+now)\b/i.test(
        text,
      )
    ) {
      this.activeStage = "5";
      this.currentPendingField = "escalation_preference";
      this.profile.escalation_preference = "live_transfer";
      (this.profile as any).escalation_preference_confirmed = true;
      return;
    }

    if (field === "affordability_panel_active") {
      console.log(
        `[audit-debug] 🎯 Extracting affordability_action from user text...`,
      );

      const res = await extractProfileField(
        text,
        lastQuestion,
        "affordability_action",
        "the specific action the user is explicitly requesting in relation to the affordability panel",
        "string",
        'IMPORTANT: Only extract "submit" if the borrower explicitly says one of: "submit", "submit for review", "submit it", "run the review", "run the credit check", or "ready to submit". ' +
          'Do NOT extract "submit" for general affirmations like "yes", "sure", "okay", "sounds good", "proceed", "continue", "move on", "let\'s go", "next steps" — these should return null. ' +
          'Extract "update_profile" ONLY if borrower explicitly says they want to correct or change a specific data point (e.g. "my income is actually", "let me update that", "I want to change my"). Do NOT extract update_profile for employment descriptions, job information, tenure, or general statements about work. ' +
          'Extract "upgrade" if borrower asks to upgrade to verified mode or run a soft credit review. ' +
          'Extract "delete_data" if borrower asks to delete their information or stop using data. ' +
          'Extract "drop_off" if borrower explicitly says they want to stop, pause, exit, or think about it. Return null for everything else including general conversation, job/employment answers, and statements about work.',
      );

      console.log(`[audit-debug] 📊 Extraction result: ${JSON.stringify(res)}`);

      if (res.value === "submit") {
        // ── Submit detected - trigger AUS submission (audit logging happens in applyAusResult) ───
        console.log(
          `[audit-debug] ✅ SUBMIT DETECTED via voice! Applying AUS result...`,
        );

        // ── Now handle the submission based on mode ──────────────────────────
        if (
          this.profile.affordability_mode === "stated" ||
          !this.profile.otp_verified
        ) {
          // Voice submit in stated mode -> triggers upgrade flow
          this.activeStage = "3A";
          this.currentPendingField = "contact_full_name";
          this.profile.affordability_submitted = false;
          this.profile.aus_status = null;
          this.profile.affordability_aus_status = null;
          console.log(
            "[context-manager]: Voice submit in stated mode -> triggering upgrade (Stage 3A contact_full_name).",
          );
        } else {
          // Voice submit in verified mode -> instantly apply result and bypass redundant confirmation
          this.ausSubmissionTimestamp = Date.now();
          await this.applyAusResult("approve_eligible");
          (this.profile as any).submit_review_requested = true;
          console.log(
            "[context-manager]: Voice submit requested in verified mode -> instantly applied AUS result and advancing workflow.",
          );
          this.advanceWorkflow();
        }
      } else if (res.value === "upgrade") {
        // Trigger upgrade to verified mode — set pending to OTP gate
        this.activeStage = "3A";
        this.currentPendingField = "contact_full_name";
        this.profile.affordability_submitted = false;
        this.profile.aus_status = null;
        this.profile.affordability_aus_status = null;
        console.log(
          "[context-manager]: Affordability panel upgrade to verified mode requested via voice. Going to OTP gate (contact_full_name).",
        );
      } else if (res.value === "update_profile") {
        this.currentPendingField = "affordability_profile_correction";
      } else if (res.value === "delete_data") {
        this.currentPendingField = "affordability_data_deletion";
      } else if (res.value === "drop_off") {
        this.currentPendingField = "affordability_drop_off";
      }
      // null or unknown: stay on affordability_panel_active, let Ailana continue exploring with user
      return;
    }

    // affordability_submit_confirmation logic has been removed to allow instant submission.
    if (
      field === "affordability_profile_correction" ||
      field === "affordability_income_correction"
    ) {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "gross_annual_income",
        "borrower gross annual household income or other profile updates",
        "number",
        "Extract the updated gross annual income figure mentioned by the user if present. Return number or null.",
      );
      if (res.value && typeof res.value === "number") {
        this.profile.gross_annual_income = res.value;
        this.profile.gross_annual_income_confirmed = true;
        console.log(
          `[context-manager]: Corrected income in Stage 2.5 to $${res.value}`,
        );
      }
      (this.profile as any).affordability_profile_correction = "processed";
      (this.profile as any).affordability_income_correction = "processed";
      this.currentPendingField = "affordability_panel_active";
      return;
    }

    if (field === "affordability_data_deletion") {
      const res = await classifyConfirmation(
        text,
        lastQuestion,
        "confirm_deletion",
        "Would you like me to start that process for you now?",
      );
      if (res === "yes") {
        this.activeStage = "5";
        this.currentPendingField = null;
        console.log(
          "[context-manager]: Borrower confirmed data deletion request. Escalating/stopping flow.",
        );
      } else {
        this.currentPendingField = "affordability_panel_active";
      }
      return;
    }

    if (field === "affordability_drop_off") {
      const res = await classifyConfirmation(
        text,
        lastQuestion,
        "summary_offer",
        "Would that summary be helpful?",
      );
      if (res === "yes") {
        this.currentPendingField = "affordability_drop_off_delivery_method";
      } else {
        this.currentPendingField = null;
        this.activeStage = "5";
      }
      return;
    }

    if (field === "affordability_drop_off_delivery_method") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "delivery_method",
        "delivery method preference for summary (email or mobile/SMS)",
        "string",
        'Extract "email" if user prefers email, or "sms" if user prefers text/mobile. Return string or null.',
      );
      this.profile.affordability_prequel_letter_sent = true;
      console.log(
        `[context-manager]: Borrower requested scenario summary on drop-off via ${res.value || "email"}.`,
      );
      this.currentPendingField = null;
      this.activeStage = "5";
      return;
    }
  }

  public async applyAusResult(
    result: "approve_eligible" | "refer",
  ): Promise<void> {
    if (result === "approve_eligible" && process.env.LIVEAGENT_INTEGRATION_ENABLED === "true") {
      // LiveAgent R1 (LA-605): tell the officer who'd own the follow-up. Fire-and-forget.
      const profile = { ...this.profile };
      const applicationId = this.getApplicationId();
      const roomName = this.roomName;
      void import("../liveagent/prequal-hooks.js")
        .then((m) => m.onPrequalCompleted({ profile, applicationId, roomName }))
        .catch(() => undefined);
    }
    this.profile.affordability_aus_status = result;
    this.profile.aus_status =
      result === "approve_eligible" ? "approve" : result;
    this.profile.affordability_submitted = true;
    if (!(this.profile as any).pendingStage5Transition) {
      this.profile.affordability_panel_rendered = false;
      (this.profile as any).affordability_panel_closed = true;
    }
    this.activeStage = "2.5";
    this.currentPendingField =
      result === "approve_eligible" ? "fd1_delivery" : "fd2_delivery";
    console.log(
      `[context-manager]: Applied AUS result: ${result} -> pending field set to ${this.currentPendingField}`,
    );

    // ── AUDIT LOGGING: Submit Clicked (runs for BOTH UI and voice submissions) ───
    const appId = await this.ensureApplicationId();

    if (appId && this.sessionId) {
      const loanAmount =
        (this.profile.affordability_purchase_price ?? 0) -
        (this.profile.affordability_down_payment ?? 0);
      const ltv = this.profile.affordability_purchase_price
        ? loanAmount / this.profile.affordability_purchase_price
        : 0;

      console.log(
        `[audit-debug] Logging submit_clicked event | appId: ${appId}, sessionId: ${this.sessionId}, mode: ${this.profile.affordability_mode}`,
      );

      const submitEvent: any = {
        eventType: "submit_clicked",
        applicationId: appId,
        sessionId: this.sessionId,
        loanAmountAtSubmission: loanAmount,
        ltvAtSubmission: ltv,
      };

      if (this.profile.contact_name || this.profile.borrower_name) {
        submitEvent.borrowerName =
          this.profile.contact_name ?? this.profile.borrower_name;
      }
      if (this.profile.mortgage_goal)
        submitEvent.transactionType = this.profile.mortgage_goal;
      if (this.profile.affordability_purchase_price != null)
        submitEvent.purchasePriceAtSubmission =
          this.profile.affordability_purchase_price;
      if (this.profile.affordability_down_payment != null)
        submitEvent.downPaymentAtSubmission =
          this.profile.affordability_down_payment;
      if (this.profile.affordability_mode)
        submitEvent.affordabilityMode = this.profile.affordability_mode;

      logAffordabilityEvent(submitEvent).catch((err) =>
        console.error("[context-manager] Failed to log submit event:", err),
      );
    } else {
      console.error(
        `[audit-debug] CANNOT LOG submit_clicked: Missing applicationId (${appId}) or sessionId (${this.sessionId})!`,
      );
    }

    // ── AUDIT LOGGING: AUS Result Received ────────────────────────────────
    const timeToResult = this.ausSubmissionTimestamp
      ? Date.now() - this.ausSubmissionTimestamp
      : undefined;

    if (appId && this.sessionId) {
      const ausEvent: any = {
        eventType: "aus_result_received",
        applicationId: appId,
        sessionId: this.sessionId,
        findingType:
          result === "approve_eligible" ? "Approve/Eligible" : "Refer",
      };

      if (timeToResult != null) ausEvent.timeToResultMs = timeToResult;
      if (this.profile.affordability_mode)
        ausEvent.affordabilityMode = this.profile.affordability_mode;
      if (this.profile.affordability_purchase_price != null)
        ausEvent.purchasePriceAtSubmission =
          this.profile.affordability_purchase_price;
      if (this.profile.affordability_down_payment != null)
        ausEvent.downPaymentAtSubmission =
          this.profile.affordability_down_payment;
      if (this.profile.affordability_income_band)
        ausEvent.resultingIncomeBand = this.profile.affordability_income_band;
      if (this.profile.affordability_dti_band)
        ausEvent.resultingDtiBand = this.profile.affordability_dti_band;

      logAffordabilityEvent(ausEvent).catch((err) =>
        console.error("[context-manager] Failed to log AUS result event:", err),
      );
    }
  }

  /**
   * Starts the verified path from the panel and returns what Ailana says: `fullSetupScript` when the
   * account still has to be set up, or the soft-pull disclosure when only the soft pull is left.
   */
  public startVerifiedUpgrade(fullSetupScript: string): string {
    this.triggerUpgradeToVerifiedMode();
    if (this.currentPendingField !== "soft_pull_authorization") return fullSetupScript;
    this.profile.soft_pull_disclosure_delivered = true;
    (this.profile as any).soft_pull_disclosure_delivered_at = Date.now();
    return SOFT_PULL_DISCLOSURE_SCRIPT;
  }

  public triggerUpgradeToVerifiedMode(): void {
    this.activeStage = "3A";
    this.currentPendingField = "contact_full_name";
    this.profile.transition_pitch_delivered = true;
    this.profile.affordability_submitted = false;
    this.profile.aus_status = null;
    this.profile.affordability_aus_status = null;

    // Account already set up (the borrower declined only the soft pull): keep the contact details and
    // the verified code — only the soft pull and its read-backs start again.
    if (hasVerifiedAccount(this.profile)) {
      this.currentPendingField = "soft_pull_authorization";
      (this.profile as any)._upgradeOfferOpen = false;
      this.profile.soft_pull_consent = "pending";
      this.profile.soft_pull_disclosure_delivered = false;
      (this.profile as any).soft_pull_disclosure_delivered_at = 0;
      this.fieldAttempts["soft_pull_authorization"] = 0;
      this.profile.prefilled_fields_confirmed = {};
      (this.profile as any).prefill_name_address_delivered = false;
      (this.profile as any).prefill_employer_delivered = false;
      (this.profile as any).prefill_accounts_delivered = false;
      (this.profile as any).prefill_credit_range_delivered = false;
      (this.profile as any).affordability_panel_intro_delivered = false;
      console.log(
        "[context-manager]: Upgrade to verified mode with the account already set up — straight to the soft pull (contact details and code kept).",
      );
      return;
    }

    // Reset contact details, OTP, consent, and prefill state so 7-step auth sequence runs cleanly in order
    this.profile.contact_name = null;
    this.profile.contact_name_confirmed = false;
    (this.profile as any).contact_first_name = null;
    (this.profile as any).contact_last_name = null;
    this.profile.contact_email = null;
    (this.profile as any).contact_email_confirmed = false;
    (this.profile as any)._emailVoiceDeclined = false;
    this.profile.contact_mobile = null;
    (this.profile as any).contact_mobile_confirmed = false;
    (this.profile as any)._mobileVoiceDeclined = false;
    (this.profile as any)._mobileBuffer = null;
    (this.profile as any)._recollectingSingleContactField = false;
    (this.profile as any).contact_info_confirmed = false;
    (this.profile as any).contact_confirm_needs_correction = false;
    (this.profile as any)._contactCorrectionAcknowledged = false;
    (this.profile as any)._contactCorrectionFields = null;
    (this.profile as any)._upgradeOfferOpen = false;
    this.fieldAttempts['contact_full_name'] = 0;
    this.fieldAttempts['contact_name'] = 0;
    this.fieldAttempts['contact_email'] = 0;
    this.fieldAttempts['contact_mobile'] = 0;
    this.profile.otp_verified = false;
    (this.profile as any)._otpReadyToShow = false;
    (this.profile as any)._otpInstructionDelivered = false;
    this.profile.soft_pull_consent = null;
    this.profile.soft_pull_disclosure_delivered = false;
    (this.profile as any).soft_pull_disclosure_delivered_at = 0;
    this.profile.prefilled_fields_confirmed = {};
    (this.profile as any).prefill_name_address_delivered = false;
    (this.profile as any).prefill_employer_delivered = false;
    (this.profile as any).prefill_accounts_delivered = false;
    (this.profile as any).prefill_credit_range_delivered = false;
    (this.profile as any).affordability_panel_intro_delivered = false;

    console.log(
      "[context-manager]: Explicit upgrade to verified mode triggered! Active stage set to 3A, pending field set to contact_full_name.",
    );
  }

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢
  private async runStage3Extraction(text: string): Promise<void> {
    const lastQuestion = this.getLastAssistantUtterance();
    const field = this.currentPendingField;

    if (field === "product_fit_walkthrough") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "ready_to_proceed",
        "whether the user is ready to move forward or has no more questions",
        "string",
        'If the user indicates they want to proceed, have no questions, say "yes", "makes sense", "let\'s go", "sure", or similar, extract value as "yes". If they ask a mortgage/product related question, extract value as "question". If not sure, return null.',
      );

      if (res.value === "yes") {
        this.advanceWorkflow();
      }
      return;
    }

    if (field === "stage3_closing_offer") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "stage3_closing_offer",
        "whether the user wants to proceed with the eligibility review now",
        "string",
        'Extract "yes", "no", or "explain". If they say yes, sure, okay, let\'s do it, return "yes". If they say no, not yet, prefer not to, return "no". If they ask what it involves, return "explain". If not sure, return null.',
      );

      if (res.value === "yes") {
        // Route through v8.7 OTP gate
        this.activeStage = "3A";
        this.currentPendingField = "contact_full_name";
        console.log(
          "[context-manager]: stage3_closing_offer accepted! Transitioning to STAGE 3A OTP gate (contact_full_name)!",
        );
      } else if (res.value === "no") {
        this.currentPendingField = "advisor_connection_offer";
        console.log(
          "[context-manager]: stage3_closing_offer declined. Transitioning to advisor_connection_offer.",
        );
      } else if (res.value === "explain") {
        console.log(
          "[context-manager]: stage3_closing_offer explanation requested.",
        );
      }
      return;
    }

    if (field === "advisor_connection_offer") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "advisor_connection_offer",
        "whether they want to be connected with a human mortgage advisor",
        "string",
        'Extract "yes" or "no". If they want to speak to a person, advisor, officer, human, return "yes". If not, return "no". If not found, return null.',
      );
      if (res.value === "yes") {
        this.activeStage = "5";
        this.currentPendingField = null;
        console.log(
          "[context-manager]: Ã¢Å“â€¦ Connected to human advisor! Transitioning to STAGE 5 Escalation.",
        );
      } else if (res.value === "no") {
        console.log("[context-manager]: Advisor connection declined.");
      }
      return;
    }

    // Process refinement questions in batch
    const fieldsToExtract: FieldToExtract[] = [];
    if (!this.profile.program_comparison_interest_confirmed) {
      fieldsToExtract.push({
        name: "program_comparison_interest",
        description:
          "whether the user wants to walk through a comparison of the loan programs",
        expectedType: "string",
        additionalInstructions:
          'Extract "yes" or "no". If they want a comparison, return "yes". If not, return "no". If not found, return null.',
      });
    }
    if (!this.profile.financial_priority_confirmed) {
      fieldsToExtract.push({
        name: "financial_priority",
        description:
          "whether the user prioritizes lower monthly payments or a faster payoff with less interest",
        expectedType: "string",
        additionalInstructions:
          'Extract "low_payment", "faster_payoff", or "balanced". If they prefer keeping payment low, return "low_payment". If they prefer paying off fast/saving interest, return "faster_payoff". If both or balanced, return "balanced". If not found, return null.',
      });
    }
    if (!this.profile.home_horizon_confirmed) {
      fieldsToExtract.push({
        name: "home_horizon",
        description:
          "whether this is a long-term home or a short-term starting point",
        expectedType: "string",
        additionalInstructions:
          'Extract "long_term" or "short_term". If they plan to stay long term, return "long_term". If they plan to move or sell soon, return "short_term". If not found, return null.',
      });
    }

    if (fieldsToExtract.length === 0) {
      this.advanceWorkflow();
      return;
    }

    const extractionResults = await extractMultipleFields(
      text,
      lastQuestion,
      fieldsToExtract,
    );
    let anyUpdates = false;

    if (
      extractionResults.program_comparison_interest &&
      (extractionResults.program_comparison_interest.value === "yes" ||
        extractionResults.program_comparison_interest.value === "no")
    ) {
      this.profile.program_comparison_interest =
        extractionResults.program_comparison_interest.value;
      this.profile.program_comparison_interest_confirmed = true;
      anyUpdates = true;
    }
    if (
      extractionResults.financial_priority &&
      (extractionResults.financial_priority.value === "low_payment" ||
        extractionResults.financial_priority.value === "faster_payoff" ||
        extractionResults.financial_priority.value === "balanced")
    ) {
      this.profile.financial_priority =
        extractionResults.financial_priority.value;
      this.profile.financial_priority_confirmed = true;
      anyUpdates = true;
    }
    if (
      extractionResults.home_horizon &&
      (extractionResults.home_horizon.value === "long_term" ||
        extractionResults.home_horizon.value === "short_term")
    ) {
      this.profile.home_horizon = extractionResults.home_horizon.value;
      this.profile.home_horizon_confirmed = true;
      anyUpdates = true;
    }

    if (anyUpdates) {
      this.advanceWorkflow();
    }
  }

  public handleOtpSubmission(code: string): void {
    if (this.currentPendingField !== "otp_verification") {
      console.warn(
        `[context-manager] Received OTP submission but current field is ${this.currentPendingField}. Ignoring.`,
      );
      return;
    }

    const expectedCode = (this.profile as any)._pendingOtp ?? "123456";
    if (code === expectedCode) {
      console.log("[context-manager] ✅ OTP verified via modal submission!");
      this.profile.otp_verified = true;
      this.advanceWorkflow();
      this.syncToDatabase().catch((err) =>
        console.error("[context-manager] DB sync failed on OTP submit:", err),
      );
    } else {
      console.log(
        `[context-manager] ❌ OTP modal verification failed. Expected ${expectedCode}, got ${code}`,
      );
    }
  }

  /**
   * Called when the frontend ContactConfirmCard receives a 'This looks correct' click.
   * Marks contact info as confirmed, generates mock OTP, and advances to otp_verification.
   */
  public handleContactInfoConfirmed(): boolean {
    if (
      this.currentPendingField !== "contact_confirm_display" &&
      this.currentPendingField !== "contact_confirm_correction"
    ) {
      console.warn(
        `[context-manager] Received contact_info_confirmed but current field is ${this.currentPendingField}. Ignoring.`,
      );
      return false;
    }
    if (!this.profile.contact_email || !this.profile.contact_mobile) {
      console.warn(
        `[context-manager] Cannot confirm contact info yet — missing ${!this.profile.contact_email ? "contact_email" : "contact_mobile"}.`,
      );
      return false;
    }

    // Mark confirmed and generate mock OTP
    (this.profile as any).contact_info_confirmed = true;
    (this.profile as any).contact_confirm_needs_correction = false;
    const mockOtp = "123456";
    (this.profile as any)._pendingOtp = mockOtp;
    console.log(
      `[OTP-Service]: Contact info confirmed by borrower. Generated mock OTP: ${mockOtp}`,
    );
    console.log(
      `[OTP-Service]: OTP sent to ${this.profile.contact_email} and ${this.profile.contact_mobile}`,
    );

    // Advance to otp_verification
    this.advanceWorkflow();
    this.syncToDatabase().catch((err) =>
      console.error(
        "[context-manager] DB sync failed on contact confirm:",
        err,
      ),
    );
    return true;
  }

  public routeNamedContactFieldCorrection(text: string): boolean {
    const lowerText = (text || "").toLowerCase().trim();
    const mentionsEmail = /\b(email|e-mail|mail)\b/i.test(lowerText);
    const mentionsMobile = /\b(phone|mobile|cell|number)\b/i.test(lowerText);
    const mentionsName = /\b(name|first|last)\b/i.test(lowerText);
    const matchedCount =
      (mentionsEmail ? 1 : 0) +
      (mentionsMobile ? 1 : 0) +
      (mentionsName ? 1 : 0);
    if (matchedCount === 0) return false;

    // Clear every mentioned field (handles single-field and multi-field corrections equally)
    if (mentionsEmail) {
      this.profile.contact_email = null;
      (this.profile as any).contact_email_confirmed = false;
      (this.profile as any)._emailVoiceDeclined = false;
      this.fieldAttempts["contact_email"] = 0;
    }
    if (mentionsMobile) {
      this.profile.contact_mobile = null;
      (this.profile as any).contact_mobile_confirmed = false;
      (this.profile as any)._mobileBuffer = null;
      (this.profile as any)._mobileVoiceDeclined = false;
      this.fieldAttempts["contact_mobile"] = 0;
    }
    if (mentionsName) {
      this.profile.contact_name = null;
      (this.profile as any).contact_name_confirmed = false;
      (this.profile as any).contact_first_name = null;
      (this.profile as any).contact_last_name = null;
      this.fieldAttempts["contact_full_name"] = 0;
      this.fieldAttempts["contact_name"] = 0;
    }
    (this.profile as any).contact_confirm_needs_correction = false;
    // The re-asks are worded as corrections of exactly these fields (not the account-setup opener),
    // in the order advanceWorkflow() visits them.
    (this.profile as any)._contactCorrectionFields = [
      ...(mentionsName ? ["name"] : []),
      ...(mentionsEmail ? ["email"] : []),
      ...(mentionsMobile ? ["mobile"] : []),
    ];
    // For multi-field corrections, advanceWorkflow() walks through all cleared fields naturally
    (this.profile as any)._recollectingSingleContactField = matchedCount === 1;
    this.advanceWorkflow();
    return true;
  }

  public isPureNamedContactFieldCorrection(
    text: string,
    requireCorrectionKeyword = false,
  ): boolean {
    const lower = (text || "").toLowerCase().trim();
    if (!lower) return false;
    if (
      /\b(i('ve| have)\s+(made|done|finished|completed|updated|corrected|fixed)|already\s+(made|done|fixed|corrected|updated|indicated|told)|changes?\s+(are\s+)?(done|made|good|complete)|everything\s+(is\s+)?(good|correct|fine|done|updated)|all\s+(good|correct|done|set|fixed)|looks?\s+good\s+now|i('m|\s+am)\s+done|corrections?\s+(are\s+)?(done|made|complete))\b/i.test(
        lower,
      )
    ) {
      return false;
    }
    if (
      requireCorrectionKeyword &&
      !/\b(no|not|wrong|change|update|actually|mistake|fix|incorrect)\b/i.test(
        lower,
      )
    ) {
      return false;
    }
    const mentionsEmail = /\b(email|e-mail|mail)\b/i.test(lower);
    const mentionsMobile = /\b(phone|mobile|cell|number)\b/i.test(lower);
    const mentionsName = /\b(name|first|last)\b/i.test(lower);
    const matchedCount =
      (mentionsEmail ? 1 : 0) +
      (mentionsMobile ? 1 : 0) +
      (mentionsName ? 1 : 0);
    if (matchedCount !== 1) return false;

    if (mentionsEmail) {
      const hasInlineEmail =
        Boolean(extractEmailFromText(text)) ||
        /\b(?:at|@)\s+[a-z0-9.-]+\s*(?:\.|dot)\s*[a-z]{2,}\b/i.test(lower);
      return !hasInlineEmail;
    }
    if (mentionsMobile) {
      const digits = extractSpokenPhoneDigits(text, true) || "";
      return digits.length === 0;
    }
    if (mentionsName) {
      return /^(?:no[\s,]*|actually[\s,]*)?(?:it'?s\s+|that'?s\s+)?(?:my\s+|the\s+)?(?:change\s+|update\s+|fix\s+)?(?:my\s+|the\s+)?(?:full\s+|first\s+|last\s+)?name(?:\s+(?:is\s+)?(?:wrong|incorrect|not\s+right|off|mistake))?[.!?]*$/i.test(
        lower,
      );
    }
    return false;
  }

  private sanitizeConfirmedContactMobile(
    rawMobile: unknown,
    emailVal: string | null,
  ): string | null {
    const digits = rawMobile ? String(rawMobile).replace(/\D/g, "") : "";
    if (!digits) return null;
    const emailDigits = (emailVal || "").replace(/\D/g, "");
    if (
      digits.length < 7 ||
      digits.length > 15 ||
      (emailDigits && emailDigits.includes(digits))
    ) {
      return null;
    }
    return digits;
  }

  private async runStage3AExtraction(text: string): Promise<void> {
    const lastQuestion = this.getLastAssistantUtterance();

    // ── v8.8 OTP Gate: Step 0 — collect contact_full_name ──
    if (
      this.currentPendingField === "contact_full_name" ||
      this.currentPendingField === "contact_name"
    ) {
      const results = await extractMultipleFields(text, lastQuestion, [
        {
          name: "contact_full_name",
          description:
            "The borrower's full name. If they spell their name out loud (e.g., 'John J O H N'), extract ONLY the actual name ('John'). Do not include the spelling artifacts.",
          expectedType: "string",
        },
      ]);

      if (results.contact_full_name?.value) {
        applyContactUpdates(this.profile, {
          fullName: results.contact_full_name.value,
        });
        if ((this.profile as any)._recollectingSingleContactField) {
          (this.profile as any)._contactCorrectionAcknowledged = true;
          (this.profile as any)._recollectingSingleContactField = false;
        }
        console.log(
          `[context-manager]: Captured contact full name: ${this.profile.contact_name}`,
        );
        this.advanceWorkflow();
      }
      return;
    }

    // ── OTP Gate: Step 1 — collect email (asked on its own turn) ──
    // We only ASK for the email here, but if the borrower volunteers a full mobile
    // number in the same utterance we still keep it so they are not asked again.
    if (this.currentPendingField === "contact_email") {
      const results = await extractMultipleFields(text, lastQuestion, [
        {
          name: "contact_email",
          description: "borrower's email address for secure login",
          expectedType: "string",
          additionalInstructions:
            'Critically extract the email address. ALWAYS fix phonetic speech-to-text formatting. Replace "at the rate", "at the rate of", or "at" with "@". Replace "dot" with ".". STRIP OUT ALL SPACES and convert to lowercase. If the user spells it out conversationally (e.g., "David l patton at gmail dot com"), convert it to standard format (davidlpatton@gmail.com). Do NOT return null if a conversational email is provided. Return null ONLY if no email is mentioned.',
        },
        {
          name: "contact_mobile",
          description:
            "borrower's mobile phone number, ONLY if they volunteered one separately from the email",
          expectedType: "string",
          additionalInstructions:
            'Only extract a phone/mobile number if the user explicitly stated one as their phone, cell, or mobile number. Digits that are part of the email address (e.g. "david123@gmail.com") are NOT a phone number. Strip all non-numeric characters. Return null if no separate phone number was mentioned.',
        },
      ]);

      let emailVal = results.contact_email?.value
        ? extractEmailFromText(String(results.contact_email.value))
        : null;
      if (!emailVal) {
        emailVal = extractEmailFromText(text);
        if (emailVal)
          console.log(
            `[context-manager]: Email captured via deterministic regex fallback: ${emailVal}`,
          );
      }
      if (emailVal) {
        applyContactUpdates(this.profile, { contact_email: emailVal });
        if ((this.profile as any)._recollectingSingleContactField) {
          (this.profile as any)._contactCorrectionAcknowledged = true;
          (this.profile as any)._recollectingSingleContactField = false;
        }
        console.log(
          `[context-manager]: Captured contact email: ${this.profile.contact_email}`,
        );
      }

      const volunteeredMobile = acceptVolunteeredMobile(
        results.contact_mobile?.value as string | null | undefined,
        emailVal || this.profile.contact_email,
      );
      if (volunteeredMobile) {
        applyContactUpdates(this.profile, { contact_mobile: volunteeredMobile });
        (this.profile as any)._mobileBuffer = null;
        console.log(
          `[context-manager]: Borrower volunteered mobile on email turn — captured: ${this.profile.contact_mobile}`,
        );
      } else if (results.contact_mobile?.value) {
        console.log(
          `[context-manager]: Ignored non-qualifying mobile value on email turn: ${results.contact_mobile.value}`,
        );
      }

      if (emailVal || volunteeredMobile) {
        // advanceWorkflow re-derives the next field: contact_mobile if still missing,
        // contact_confirm_display if both are known, or stays on contact_email if no email yet.
        this.advanceWorkflow();
      }
      if (
        !this.profile.contact_email &&
        this.getFieldAttemptCount("contact_email") >= 3
      ) {
        this.declineCurrentField();
      }
      return;
    }

    // ── OTP Gate: Step 2 — collect mobile (asked on its own turn) ──
    // Mobile-only extraction so a good email can never be overwritten here.
    // Supports numbers spoken in two pieces via a fragment buffer.
    if (this.currentPendingField === "contact_mobile") {
      const results = await extractMultipleFields(text, lastQuestion, [
        {
          name: "contact_mobile",
          description: "borrower's mobile phone number",
          expectedType: "string",
          additionalInstructions:
            'Critically extract ANY sequence of numbers the user provides as their phone or mobile number (e.g. "174862528", "555-123-4567", "5551234"). Handle phonetic spelling of numbers (e.g., "zero", "one", "dash"). Strip all non-numeric characters except for a leading "+" if provided. Do NOT return null even if the number has 7, 8, 9, 10, or 11 digits. If the user spoke a number for mobile, extract it as a string of digits. Return null ONLY if no phone number was mentioned at all.',
        },
      ]);

      let fragment = results.contact_mobile?.value
        ? String(results.contact_mobile.value).replace(/\D/g, "")
        : "";
      if (!fragment) {
        // Deterministic fallback only when the LLM returned nothing. Require 7+ digits so that
        // filler words ("to", "for", "oh") in ordinary sentences are never mistaken for a number.
        const spoken = extractSpokenPhoneDigits(text, true) || "";
        if (spoken.length >= 7) {
          fragment = spoken;
          console.log(
            `[context-manager]: Mobile captured via deterministic spoken-digit fallback: ${fragment}`,
          );
        }
      }
      const existingBuffer: string = (this.profile as any)._mobileBuffer || "";
      const isLastTry = this.getFieldAttemptCount("contact_mobile") >= 3;

      if (!fragment) {
        // Borrower answered the "remaining digits?" follow-up without new digits (e.g. "that's it").
        // Accept what we already have (legacy behaviour accepted 7+ digits) unless they asked a question.
        if (existingBuffer.length >= 7 && !isLikelyQuestion(text)) {
          (this.profile as any)._mobileBuffer = null;
          applyContactUpdates(this.profile, { contact_mobile: existingBuffer });
          if ((this.profile as any)._recollectingSingleContactField) {
            (this.profile as any)._contactCorrectionAcknowledged = true;
            (this.profile as any)._recollectingSingleContactField = false;
          }
          console.log(
            `[context-manager]: Accepted buffered mobile (no further digits given): ${this.profile.contact_mobile}`,
          );
          this.advanceWorkflow();
        } else if (isLastTry) {
          this.declineCurrentField();
        }
        return;
      }

      let finalMobile: string | null = null;

      if (isCompleteMobile(fragment)) {
        // A full number on its own always wins (also covers repeating the whole number).
        finalMobile = fragment;
      } else {
        const acc = appendPhoneFragment(existingBuffer, fragment);
        if (acc.complete) {
          finalMobile = acc.complete;
        } else if (!acc.overflow && acc.buffer.length >= 7 && (existingBuffer || isLastTry)) {
          // Second piece (or last try) still short: keep legacy behaviour (7+ digits accepted) so
          // the borrower is never stuck — the confirmation card lets them fix it on screen.
          finalMobile = acc.buffer;
        } else if (!existingBuffer && fragment.length < 3) {
          // 1–2 stray digits are not a meaningful start of a phone number — re-ask instead of buffering.
          console.log(`[context-manager]: Ignoring stray ${fragment.length}-digit mobile fragment.`);
          if (isLastTry) {
            this.declineCurrentField();
          }
          return;
        } else {
          (this.profile as any)._mobileBuffer = acc.buffer;
          console.log(`[context-manager]: Partial mobile buffered (${acc.buffer.length} digits) — waiting for remaining digits.`);
          if (acc.buffer.length > existingBuffer.length) {
            this.fieldAttempts['contact_mobile'] = Math.max(0, (this.fieldAttempts['contact_mobile'] || 1) - 1);
          } else if (isLastTry) {
            this.declineCurrentField();
          }
          return;
        }
      }

      (this.profile as any)._mobileBuffer = null;
      applyContactUpdates(this.profile, { contact_mobile: finalMobile });
      if ((this.profile as any)._recollectingSingleContactField) {
        (this.profile as any)._contactCorrectionAcknowledged = true;
        (this.profile as any)._recollectingSingleContactField = false;
      }
      console.log(`[context-manager]: Captured contact mobile: ${this.profile.contact_mobile}`);
      this.advanceWorkflow();
      return;
    }

    // ── v8.8 OTP Gate: Step 2.5 — contact_confirm_display (borrower confirms details on screen) ──
    if (this.currentPendingField === "contact_confirm_display") {
      if (
        this.isPureNamedContactFieldCorrection(text, true) &&
        this.routeNamedContactFieldCorrection(text)
      ) {
        console.log(
          "[context-manager]: 0ms deterministic single-field correction routed from contact_confirm_display.",
        );
        return;
      }
      const results = await extractMultipleFields(text, lastQuestion, [
        {
          name: "confirm_intent",
          description:
            "whether the borrower confirmed or rejected their contact info",
          expectedType: "string",
          additionalInstructions:
            'Return "confirmed" if yes, correct, looks good, confirm, that is right, or affirmative. Return "correction" if no, wrong, change, update, fix, mistake, or if they provide corrected contact details. Return null if unclear.',
        },
        {
          name: "contact_full_name",
          description: "corrected full name, if provided",
          expectedType: "string",
          additionalInstructions:
            "Only return a value if the user explicitly corrected their name. Return null otherwise.",
        },
        {
          name: "contact_email",
          description: "corrected email address, if provided",
          expectedType: "string",
          additionalInstructions:
            'Apply phonetic normalization: "at" → @, "dot" → . Strip spaces. Return null if no correction.',
        },
        {
          name: "contact_mobile",
          description: "corrected mobile number, if provided",
          expectedType: "string",
          additionalInstructions:
            "Strip non-numeric characters except a leading +. Return null if no correction.",
        },
      ]);

      let intent = results.confirm_intent?.value as string | null;
      let fullNameVal = results.contact_full_name?.value
        ? String(results.contact_full_name.value).trim()
        : null;
      let emailVal = results.contact_email?.value
        ? extractEmailFromText(String(results.contact_email.value))
        : null;
      let mobileVal = results.contact_mobile?.value
        ? String(results.contact_mobile.value).replace(/\D/g, "")
        : null;

      // Email Dominant-Intent Guard: Prevent name bleed during email corrections
      const lower = text.toLowerCase().trim();
      const isEmailCorrection =
        /\b(email|@|gmail|yahoo|hotmail)\b/.test(lower) &&
        !/\b(name|first|last)\b/.test(lower);
      if (isEmailCorrection) {
        console.log(
          "[context-manager]: Utterance primarily about email detected. Guarding against name extraction bleed.",
        );
        fullNameVal = null;
      }

      // Detect "on-screen corrections done" intent — user fixed things on screen and is ready to proceed
      const onScreenDonePattern =
        /\b(i('ve| have)\s+(made|done|finished|completed|updated|corrected|fixed)|already\s+(made|done|fixed|corrected|updated)|changes?\s+(are\s+)?(done|made|good|complete)|everything\s+(is\s+)?(good|correct|fine|done|updated)|all\s+(good|correct|done|set|fixed)|looks?\s+good\s+now|i('m|\s+am)\s+done|corrections?\s+(are\s+)?(done|made|complete)|already\s+(indicated|told\s+you|said))\b/i;
      const isOnScreenDone = onScreenDonePattern.test(lower);

      // Regex fallback for intent and inline corrections
      if (!intent) {
        if (isOnScreenDone) {
          intent = "confirmed";
          console.log(
            "[context-manager]: On-screen correction detected as complete — treating as confirmed.",
          );
        } else if (
          /\b(yes|yeah|yep|yup|looks?\s*(good|right|correct|fine)|that('s|\s+is)\s*(right|correct|accurate|good|fine|also\s+correct)|correct|matches|match|what\s+i\s+expect|good|fine|accurate|all\s+good|sounds\s+good|perfect|sure|confirm|confirmed|this\s+looks\s+correct|everything\s+looks\s+correct)\b/i.test(
            lower,
          ) &&
          !/\b(not?\s*(right|correct|accurate|good)|wrong|mistake|change|update|no\b(?!\s*,\s*(that|it)\s*(is|looks)\s*(also\s+)?(right|correct)))\b/i.test(
            lower,
          )
        ) {
          intent = "confirmed";
        } else if (
          /\b(no|not|wrong|change|update|actually|mistake|fix|incorrect)\b/i.test(
            lower,
          )
        ) {
          intent = "correction";
        }
      }

      if (!emailVal) {
        emailVal = extractEmailFromText(text);
      }
      mobileVal = this.sanitizeConfirmedContactMobile(mobileVal, emailVal);
      if (!mobileVal && !this.profile.contact_mobile && !emailVal) {
        const spoken = extractSpokenPhoneDigits(text, true) || "";
        if (isCompleteMobile(spoken)) {
          mobileVal = spoken;
        }
      }

      const anyInlineCorrection = Boolean(fullNameVal || emailVal || mobileVal);

      if (intent === "confirmed" && !anyInlineCorrection) {
        console.log(
          "[context-manager]: Contact info confirmed via voice — advancing to OTP dispatch.",
        );
        this.handleContactInfoConfirmed();
      } else if (intent === "correction" || anyInlineCorrection) {
        console.log(
          "[context-manager]: Contact info correction requested via voice.",
        );
        if (anyInlineCorrection) {
          applyContactUpdates(this.profile, {
            fullName: fullNameVal,
            contact_email: emailVal,
            contact_mobile: mobileVal,
          });
          (this.profile as any).contact_confirm_needs_correction = false;
          (this.profile as any)._contactCorrectionAcknowledged = true;
          this.advanceWorkflow();
        } else if (!this.routeNamedContactFieldCorrection(lower)) {
          (this.profile as any).contact_confirm_needs_correction = true;
          this.advanceWorkflow();
        }
      }
      return;
    }

    // ── v8.8 OTP Gate: Step 2.6 — contact_confirm_correction (borrower said "No" without details) ──
    if (this.currentPendingField === "contact_confirm_correction") {
      if (
        this.isPureNamedContactFieldCorrection(text, false) &&
        this.routeNamedContactFieldCorrection(text)
      ) {
        console.log(
          "[context-manager]: 0ms deterministic single-field correction routed from contact_confirm_correction.",
        );
        return;
      }
      const results = await extractMultipleFields(text, lastQuestion, [
        {
          name: "contact_full_name",
          description: "corrected full name, if the user mentioned one",
          expectedType: "string",
          additionalInstructions:
            "Extract ONLY if the user explicitly corrected their name in this utterance. Return null otherwise.",
        },
        {
          name: "contact_email",
          description: "corrected email address, if the user mentioned one",
          expectedType: "string",
          additionalInstructions:
            'Apply phonetic normalization: "at" → @, "dot" → . Strip spaces. Return null if no email correction was mentioned.',
        },
        {
          name: "contact_mobile",
          description: "corrected mobile number, if the user mentioned one",
          expectedType: "string",
          additionalInstructions:
            "Strip non-numeric characters except a leading +. Return null if no phone correction was mentioned.",
        },
      ]);

      let fullNameVal = results.contact_full_name?.value
        ? String(results.contact_full_name.value).trim()
        : null;
      let emailVal = results.contact_email?.value
        ? extractEmailFromText(String(results.contact_email.value))
        : null;
      let mobileVal = results.contact_mobile?.value
        ? String(results.contact_mobile.value).replace(/\D/g, "")
        : null;

      if (!emailVal) {
        emailVal = extractEmailFromText(text);
      }
      mobileVal = this.sanitizeConfirmedContactMobile(mobileVal, emailVal);

      // Email Dominant-Intent Guard: Prevent name bleed during email corrections
      const lower = text.toLowerCase().trim();
      const isEmailCorrection =
        /\b(email|@|gmail|yahoo|hotmail)\b/.test(lower) &&
        !/\b(name|first|last)\b/.test(lower);
      if (isEmailCorrection) {
        console.log(
          "[context-manager]: Utterance primarily about email detected. Guarding against name extraction bleed.",
        );
        fullNameVal = null;
      }

      // Detect "I already fixed everything on screen" — skip directly to OTP
      const correctionDonePattern =
        /\b(i('ve| have)\s+(made|done|finished|completed|updated|corrected|fixed)|already\s+(made|done|fixed|corrected|updated|indicated|told)|changes?\s+(are\s+)?(done|made|good|complete)|everything\s+(is\s+)?(good|correct|fine|done|updated)|all\s+(good|correct|done|set|fixed)|looks?\s+good\s+now|i('m|\s+am)\s+done|corrections?\s+(are\s+)?(done|made|complete))\b/i;
      const isCorrectionDoneOnScreen =
        correctionDonePattern.test(lower) &&
        !fullNameVal &&
        !emailVal &&
        !mobileVal;

      if (isCorrectionDoneOnScreen) {
        console.log(
          "[context-manager]: User indicates on-screen corrections are complete — skipping to OTP.",
        );
        (this.profile as any).contact_confirm_needs_correction = false;
        (this.profile as any)._contactCorrectionAcknowledged = true;
        if (!this.handleContactInfoConfirmed()) {
          this.advanceWorkflow();
        }
        return;
      }

      const anyInlineCorrection = Boolean(fullNameVal || emailVal || mobileVal);
      if (anyInlineCorrection) {
        applyContactUpdates(this.profile, {
          fullName: fullNameVal,
          contact_email: emailVal,
          contact_mobile: mobileVal,
        });
        (this.profile as any).contact_confirm_needs_correction = false;
        (this.profile as any)._contactCorrectionAcknowledged = true;
        this.advanceWorkflow();
      } else if (!this.routeNamedContactFieldCorrection(lower)) {
        (this.profile as any).contact_confirm_needs_correction = true;
        this.advanceWorkflow();
      }
      return;
    }

    // ── v8.7 OTP Gate: Step 3 — verify the OTP code ──
    if (this.currentPendingField === "otp_verification") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "otp_code",
        "the 6-digit one-time verification code the borrower read back",
        "string",
        'Extract the numeric OTP code the borrower mentioned (e.g. "123456"). Return string or null.',
      );

      const enteredCode =
        (res.value as string | null)?.replace(/\s+/g, "") ?? null;
      const expectedCode = (this.profile as any)._pendingOtp ?? "123456";

      // Fallback regex extraction if LLM extraction returned null or non-matching string
      let finalCode = enteredCode;
      if (!finalCode || finalCode !== expectedCode) {
        const rawDigitsMatch = text.replace(/\D/g, "");
        if (rawDigitsMatch.length === 6) {
          finalCode = rawDigitsMatch;
        } else {
          const digitsInText = text.match(/\b\d{6}\b/);
          if (digitsInText) {
            finalCode = digitsInText[0];
          }
        }
      }

      if (finalCode === expectedCode) {
        this.profile.otp_verified = true;
        this.profile.session_login_complete = true;
        this.profile.contact_on_file = true;
        console.log(
          "[OTP-Gate]: OTP verified successfully (Code: 123456). Secure login complete.",
        );
        this.advanceWorkflow();
      } else {
        console.log(
          `[OTP-Gate]: OTP mismatch. Entered: ${finalCode || text}, Expected: ${expectedCode}. Re-prompting.`,
        );
        // Stay on otp_verification — LLM will re-ask
      }
      return;
    }

    // ── legal_name (still used for prefill display during walkthrough) ──
    if (this.currentPendingField === "legal_name") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "legal_name",
        "borrower's full legal name",
        "string",
        'Extract the full legal name of the borrower (first and last name, e.g. "John Doe"). If not found, return null.',
      );
      if (res.value) {
        applyContactUpdates(this.profile, { fullName: res.value as string });
        this.profile.legal_name_confirmed = true;
        this.advanceWorkflow();
      }
      return;
    }

    if (this.currentPendingField === "physical_address") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "physical_address",
        "borrower's physical address",
        "string",
        "Extract the full physical address of the borrower including city, state, or zip code if mentioned. If not found, return null.",
      );
      if (res.value) {
        this.profile.physical_address = res.value as string;
        this.profile.physical_address_confirmed = true;
        this.advanceWorkflow();
      }
      return;
    }

    if (this.currentPendingField === "soft_pull_authorization") {
      // Spoken turns: the voice hook (agent.ts) decides and runs the credit check itself. The copy
      // must not order a second pull or move the step before the result is in.
      if (this.isBackgroundCopy) return;
      // If the disclosure has not yet been delivered or user just finished OTP, do not evaluate consent yet
      if (!this.profile.soft_pull_disclosure_delivered) {
        console.log(
          "[soft_pull_authorization] Disclosure not yet delivered or just delivered — waiting for borrower response.",
        );
        return;
      }

      // Explicitly dump trailing speech from the OTP step:
      // If the user's speech arrives within 4000ms of the disclosure being triggered,
      // it is physically impossible that they are responding to the disclosure (which takes ~15s to speak).
      const deliveredAt =
        (this.profile as any).soft_pull_disclosure_delivered_at || 0;
      if (Date.now() - deliveredAt < 4000) {
        console.log(
          `[soft_pull_authorization] Dumping user input ("${text}") because it arrived less than 4s after soft pull disclosure triggered. Likely a stray OTP confirmation.`,
        );
        return;
      }

      // Use classifyAuthorization: regex fast-path (0ms) + Cerebras fallback.
      // If user asks a question ("what does soft pull mean?", "will it hurt my score?"), returns 'needs_explanation'
      // and we simply let the main LLM answer it — the field stays on soft_pull_authorization.
      const decision = await classifyAuthorization(
        text,
        lastQuestion,
        this.softPullExplanationCount,
      );
      console.log(
        `[soft_pull_authorization] Authorization decision=${decision}`,
      );

      if (decision === "needs_explanation") {
        this.softPullExplanationCount++;
        // User is asking for more info — don't advance or re-ask, let the LLM answer naturally.
        console.log(
          `[soft_pull_authorization] User asked for explanation (count=${this.softPullExplanationCount}) — staying on field, LLM will answer.`,
        );
        return;
      }

      if (decision === "yes") {
        this.profile.soft_pull_consent = "accepted";
        this.profile.prefilled_fields_confirmed = {};

        // Make real CRS API call (awaited before advanceWorkflow)
        const crsResult = await callCrsSoftPull(this.profile);

        if (crsResult) {
          this.profile.credit_range = crsResult.creditRange;
          if (crsResult.creditScore) {
            this.profile.credit_score = crsResult.creditScore;
            this.profile.verified_credit_score = crsResult.creditScore;
          }
          (this.profile as any).crs_open_accounts = crsResult.openAccounts;
          (this.profile as any).crs_late_payments =
            crsResult.latePaymentsLast24Mo;
          // Always replace the employer coming from softpull with "Convergent AI"
          this.profile.employer = "Convergent AI";
          this.profile.legal_name =
            this.profile.contact_name ||
            this.profile.borrower_name ||
            crsResult.legalName ||
            "Valued Borrower";
          if (crsResult.physicalAddress)
            this.profile.physical_address = crsResult.physicalAddress;
          console.log(
            `[CRS]: Soft pull complete. Name: ${this.profile.legal_name}, Address: ${crsResult.physicalAddress}, Score: ${crsResult.creditScore}, Range: ${crsResult.creditRangeLabel}`,
          );
        } else {
          console.log("[CRS]: Soft pull failed — using mock fallback.");
        }

        this.advanceWorkflow();
      } else if (decision === "no") {
        this.profile.soft_pull_consent = "declined";
        this.advanceWorkflow();
      }
    } else if (
      this.currentPendingField === "prefill_name_address" ||
      this.currentPendingField === "prefill_employer" ||
      this.currentPendingField === "prefill_accounts" ||
      this.currentPendingField === "prefill_credit_range"
    ) {
      const step = this.currentPendingField;

      // 1. Build list of correction fields to extract in parallel
      const correctionFields: FieldToExtract[] = [];
      if (step === "prefill_employer") {
        correctionFields.push({
          name: "employer_correction",
          description: "corrected employer name",
          expectedType: "string",
          additionalInstructions:
            'Extract the corrected employer name mentioned by the user (e.g. "Hexler Tech"). If not found, return null.',
        });
      } else if (step === "prefill_name_address") {
        correctionFields.push(
          {
            name: "name_correction",
            description: "corrected borrower name",
            expectedType: "string",
            additionalInstructions:
              "Extract the corrected borrower full name. If not found, return null.",
          },
          {
            name: "address_correction",
            description: "corrected physical address",
            expectedType: "string",
            additionalInstructions:
              "Extract the corrected physical address. If not found, return null.",
          },
        );
      } else if (step === "prefill_credit_range") {
        correctionFields.push({
          name: "credit_correction",
          description: "corrected credit score or range",
          expectedType: "string",
          additionalInstructions:
            "Extract the corrected credit score or range. If not found, return null.",
        });
      } else if (step === "prefill_accounts") {
        correctionFields.push(
          {
            name: "open_accounts_correction",
            description: "corrected number of open accounts",
            expectedType: "number",
            additionalInstructions:
              'Extract the corrected number of open accounts mentioned by the user (e.g. 4 for "4 accounts"). Return an integer or null if not mentioned.',
          },
          {
            name: "late_payments_correction",
            description: "corrected number of late payments in past 24 months",
            expectedType: "number",
            additionalInstructions:
              'Extract the corrected number of late payments mentioned by the user (e.g. 0 for "no late payments", 1 for "1 late payment"). Return an integer or null if not mentioned.',
          },
        );
      }

      const [classifyRes, extractRes] = await Promise.all([
        classifyConfirmation(
          text,
          lastQuestion,
          step,
          "Does that sound right or is anything out of date?",
        ),
        correctionFields.length > 0
          ? extractMultipleFields(text, lastQuestion, correctionFields)
          : Promise.resolve(null),
      ]);
      let decision = classifyRes;
      let extractionResults: any = extractRes;

      let hasCorrection = false;
      if (extractionResults) {
        if (
          step === "prefill_employer" &&
          extractionResults.employer_correction?.value
        ) {
          this.profile.employer = extractionResults.employer_correction
            .value as string;
          console.log(
            `[context-manager]: Corrected employer to ${extractionResults.employer_correction.value}`,
          );
          hasCorrection = true;
        } else if (step === "prefill_name_address") {
          if (extractionResults.name_correction?.value) {
            applyContactUpdates(this.profile, {
              fullName: extractionResults.name_correction.value as string,
            });
            console.log(
              `[context-manager]: Corrected borrower name to ${this.profile.borrower_name}`,
            );
            hasCorrection = true;
          }
          if (extractionResults.address_correction?.value) {
            this.profile.physical_address = extractionResults.address_correction
              .value as string;
            console.log(
              `[context-manager]: Corrected physical address to ${extractionResults.address_correction.value}`,
            );
            hasCorrection = true;
          }
        } else if (
          step === "prefill_credit_range" &&
          extractionResults.credit_correction?.value
        ) {
          this.profile.credit_range = sanitizeCreditScore(
            extractionResults.credit_correction.value as string,
          );
          console.log(
            `[context-manager]: Corrected credit range to ${this.profile.credit_range}`,
          );
          hasCorrection = true;
        } else if (step === "prefill_accounts") {
          if (
            extractionResults.open_accounts_correction?.value !== undefined &&
            extractionResults.open_accounts_correction?.value !== null
          ) {
            const val = Number(
              extractionResults.open_accounts_correction.value,
            );
            if (!isNaN(val)) {
              (this.profile as any).crs_open_accounts = val;
              console.log(
                `[context-manager]: Corrected open accounts to ${val}`,
              );
              hasCorrection = true;
            }
          }
          if (
            extractionResults.late_payments_correction?.value !== undefined &&
            extractionResults.late_payments_correction?.value !== null
          ) {
            const val = Number(
              extractionResults.late_payments_correction.value,
            );
            if (!isNaN(val)) {
              (this.profile as any).crs_late_payments = val;
              console.log(
                `[context-manager]: Corrected late payments to ${val}`,
              );
              hasCorrection = true;
            }
          }
        }
      }

      if (hasCorrection) {
        decision = "no";
      }

      if ((decision as string) === "no_content" && !hasCorrection) {
        console.warn(
          `[context-manager]: classifyConfirmation returned no_content for ${step} — Cerebras null response. Re-delivering script without marking needs_prefill_correction.`,
        );
        return; // Stay on the field, agent.ts deterministic script will re-ask correctly
      }

      if (decision === "ambiguous" && !hasCorrection) {
        console.log(
          `[context-manager]: User response to ${step} was ambiguous. Pausing for LLM clarification.`,
        );
        (this.profile as any).needs_prefill_correction = true;
        return; // Do NOT confirm and advance, wait for LLM to clarify
      }

      if (decision === "no" && !hasCorrection) {
        console.log(
          `[context-manager]: User said no to ${step} but provided no correction. Pausing for LLM clarification.`,
        );
        (this.profile as any).needs_prefill_correction = true;
        return; // Do NOT confirm and advance, wait for user correction
      } else {
        (this.profile as any).needs_prefill_correction = false;
      }

      const confirmed = this.profile.prefilled_fields_confirmed || {};

      if (step === "prefill_name_address") {
        confirmed.name_address = true;
      } else if (step === "prefill_employer") {
        confirmed.employer = true;
      } else if (step === "prefill_accounts") {
        confirmed.accounts = true;
      } else if (step === "prefill_credit_range") {
        confirmed.credit_range = true;
      }
      this.profile.prefilled_fields_confirmed = confirmed;
      if (
        confirmed.name_address &&
        confirmed.employer &&
        confirmed.accounts &&
        confirmed.credit_range
      ) {
        this.profile.affordability_mode = "verified";
        if (this.profile.credit_range) {
          const m = this.profile.credit_range.match(/\d+/);
          if (m) {
            const s = parseInt(m[0], 10);
            this.profile.credit_score = s;
            this.profile.verified_credit_score = s;
          }
        }
      }
      this.advanceWorkflow();
    }
  }

  private async runStage3BExtraction(text: string): Promise<void> {
    const lastQuestion = this.getLastAssistantUtterance();
    const field = this.currentPendingField;

    // ── Single-field-per-turn extraction ──────────────────────────────────────
    // Each user turn extracts at most ONE field, then advances workflow and stops.
    // This prevents compounding questions (confirming + asking next in same response).

    if (field === "submit_confirmation") {
      const decision = await classifyConfirmation(
        text,
        lastQuestion,
        "ready_to_submit",
        "Ready to submit your application?",
      );
      if (decision === "yes") {
        this.profile.ready_to_submit = true;
        this.advanceWorkflow();
      }
      return;
    }

    if (field === "marital_status") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "marital_status",
        "marital status (Married, Separated, or Unmarried)",
        "string",
        'Extract marital status. Options are "married", "separated", or "unmarried". If single, divorced, or widowed, return "unmarried". If they decline, skip, or say they don\'t know, return null.',
      );
      if (res.value) {
        this.profile.marital_status = res.value as any;
        this.profile.marital_status_confirmed = true;
        this.advanceWorkflow();
      }
      return;
    }

    if (field === "dependents") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "dependents",
        "number of dependents",
        "number",
        "Extract the number of dependents (children or others they support financially). If they say none, zero, or no dependents, return 0. If decline or skip, return null.",
      );
      if (res.value !== null) {
        this.profile.dependents = res.value as number;
        this.profile.dependents_confirmed = true;
        this.advanceWorkflow();
      }
      return;
    }

    if (field === "employment_details") {
      // Employment collects up to 3 sub-fields in one extraction since the user
      // typically provides title, years, and self-employment status together.
      const fieldsToExtract: FieldToExtract[] = [];
      if (this.profile.employment_position === undefined) {
        fieldsToExtract.push({
          name: "employment_position",
          description: "current job title or position",
          expectedType: "string",
          additionalInstructions:
            "Extract their job title or position (e.g. software engineer, manager). If not found, return null.",
        });
      }
      if (this.profile.employment_years === undefined) {
        fieldsToExtract.push({
          name: "employment_years",
          description: "number of years employed",
          expectedType: "number",
          additionalInstructions:
            "Extract the number of years they have worked at this job. If less than a year, return 0. If not found, return null.",
        });
      }
      if (this.profile.self_employed === undefined) {
        fieldsToExtract.push({
          name: "self_employed",
          description: "whether the user is self-employed",
          expectedType: "string",
          additionalInstructions:
            'Extract whether they are self-employed. If they explicitly mention self-employed, independent contractor, own business, return "yes". If they say no, W-2, work for a company, return "no". If not found, return null.',
        });
      }

      if (fieldsToExtract.length === 0) {
        this.profile.employment_confirmed = true;
        this.advanceWorkflow();
        return;
      }

      const extractionResults = await extractMultipleFields(
        text,
        lastQuestion,
        fieldsToExtract,
      );
      let anyUpdates = false;

      const title = extractionResults.employment_position?.value;
      const years = extractionResults.employment_years?.value;
      const self = extractionResults.self_employed?.value;

      if (title !== undefined && title !== null) {
        this.profile.employment_position = title as string;
        anyUpdates = true;
      }
      if (years !== undefined && years !== null) {
        this.profile.employment_years = years as number;
        anyUpdates = true;
      }
      if (self !== undefined && self !== null) {
        this.profile.self_employed = self === "yes";
        anyUpdates = true;
      }

      if (
        this.profile.employment_position !== undefined &&
        this.profile.employment_years !== undefined &&
        this.profile.self_employed !== undefined
      ) {
        this.profile.employment_confirmed = true;
      }

      if (anyUpdates) {
        this.advanceWorkflow();
      }
      return;
    }

    if (field === "checking_savings") {
      const res = await extractProfileField(
        text,
        lastQuestion,
        "checking_savings_balance",
        "checking and savings account balance",
        "number",
        "Extract the total cash balance in their checking and savings accounts. If skip, return null.",
      );
      if (res.value !== null) {
        this.profile.checking_savings_balance = res.value as number;
        this.profile.checking_savings_confirmed = true;
        this.advanceWorkflow();
      }
      return;
    }

    if (field === "declarations") {
      // Declarations: bankruptcy and foreclosure are asked together as one question.
      const fieldsToExtract: FieldToExtract[] = [];
      if (this.profile.declarations_bankruptcy === undefined) {
        fieldsToExtract.push({
          name: "declarations_bankruptcy",
          description: "bankruptcy declaration in past 7 years",
          expectedType: "string",
          additionalInstructions:
            'Extract whether they had a bankruptcy in the past 7 years. Return "yes" if yes, "no" if no. If they say "no", "never", "none", or deny having these declaration issues, return "no". If not found, return null.',
        });
      }
      if (this.profile.declarations_foreclosure === undefined) {
        fieldsToExtract.push({
          name: "declarations_foreclosure",
          description: "foreclosure declaration in past 7 years",
          expectedType: "string",
          additionalInstructions:
            'Extract whether they had a foreclosure, short sale, or judgment in the past 7 years. Return "yes" if yes, "no" if no. If they say "no", "never", "none", or deny having these declaration issues, return "no". If they only deny bankruptcy, also return "no" (as they are answering the joint declarations question). If not found, return null.',
        });
      }

      if (fieldsToExtract.length === 0) {
        this.profile.declarations_confirmed = true;
        this.advanceWorkflow();
        return;
      }

      const extractionResults = await extractMultipleFields(
        text,
        lastQuestion,
        fieldsToExtract,
      );
      let anyUpdates = false;

      const bankruptcy = extractionResults.declarations_bankruptcy?.value;
      const foreclosure = extractionResults.declarations_foreclosure?.value;

      if (bankruptcy !== undefined && bankruptcy !== null) {
        this.profile.declarations_bankruptcy = bankruptcy === "yes";
        anyUpdates = true;
      }
      if (foreclosure !== undefined && foreclosure !== null) {
        this.profile.declarations_foreclosure = foreclosure === "yes";
        anyUpdates = true;
      }

      if (
        this.profile.declarations_bankruptcy !== undefined &&
        this.profile.declarations_foreclosure !== undefined
      ) {
        this.profile.declarations_confirmed = true;
      }

      if (anyUpdates) {
        this.advanceWorkflow();
      }
      return;
    }

    // Fallback: if no matching field handler, try to advance
    this.advanceWorkflow();
  }

  private async runStage4Extraction(text: string): Promise<void> {
    const lastQuestion = this.getLastAssistantUtterance();
    const field = this.currentPendingField;

    if (field === "aus_findings_delivered") {
      console.log(
        "[context-manager]: aus_findings_delivered in runStage4Extraction -> advancing to Stage 5",
      );
      this.activeStage = "5";
      this.currentPendingField = "escalation_preference";
      await this.runStage5Extraction(text);
      return;
    }

    if (field === "checklist_acknowledgement") {
      const decision = await classifyConfirmation(
        text,
        lastQuestion,
        "checklist_discussed",
        "Do you understand the list and have these documents available?",
      );
      if (decision === "yes") {
        this.profile.checklist_discussed = true;
        this.advanceWorkflow();
      }
    }
  }

  private async runStage5Extraction(text: string): Promise<void> {
    const lastQuestion = this.getLastAssistantUtterance();
    const field = this.currentPendingField;

    if (field === "escalation_preference") {
      const results = await extractMultipleFields(text, lastQuestion, [
        {
          name: "escalation_preference",
          description:
            "preference for live transfer, scheduled callback, or declined",
          expectedType: "string",
          additionalInstructions:
            'Extract if the user explicitly orders or agrees to speak to a loan officer right now (live_transfer), or explicitly agrees to schedule a callback for later (scheduled_call), or declines both (declined). CRITICAL: If the user is asking a hypothetical question (e.g. "will you connect me?", "what happens if I connect?", "how does scheduling work?"), DO NOT extract a value—return null so the agent can answer the question first.',
        },
        {
          name: "scheduled_call_time",
          description:
            "preferred date and time for the callback if provided in the utterance",
          expectedType: "string",
          additionalInstructions:
            'Extract the date and time the user wants to schedule the callback ONLY if they provide BOTH a specific day and a specific time (e.g. "Tomorrow at 2 PM", "Tuesday at 15:30"). If they only provide a day or a general time of day (e.g. "tomorrow", "in the evening"), return null so we can ask for clarification.',
        },
      ]);
      const pref =
        typeof results.escalation_preference?.value === "string"
          ? results.escalation_preference.value.toLowerCase()
          : null;
      if (
        pref === "live_transfer" ||
        pref === "scheduled_call" ||
        pref === "declined"
      ) {
        this.profile.escalation_preference = pref as any;
        if (
          results.scheduled_call_time?.value &&
          !results.scheduled_call_time?.declined
        ) {
          this.profile.scheduled_call_time = results.scheduled_call_time
            .value as string;
        }
        this.advanceWorkflow();

        if (
          pref === "live_transfer" ||
          (pref === "scheduled_call" && this.profile.scheduled_call_time)
        ) {
          try {
            const { triggerMloEscalation } =
              await import("../utils/email-sender.js");
            await triggerMloEscalation(this.profile);
          } catch (e) {
            console.error("Failed to trigger MLO escalation", e);
          }
        }
      }
    } else if (field === "scheduled_call_time") {
      const results = await extractMultipleFields(text, lastQuestion, [
        {
          name: "scheduled_call_time",
          description: "preferred date and time for the callback",
          expectedType: "string",
          additionalInstructions:
            'Extract the date and time the user wants to schedule the callback ONLY if they provide BOTH a specific day and a specific time (e.g. "Tomorrow at 2 PM", "Tuesday at 15:30"). If they only provide a day or a general time of day (e.g. "tomorrow", "in the evening"), return null so we can ask for clarification.',
        },
      ]);
      if (
        results.scheduled_call_time?.value &&
        !results.scheduled_call_time?.declined
      ) {
        this.profile.scheduled_call_time = results.scheduled_call_time
          .value as string;
        this.advanceWorkflow();

        try {
          const { triggerMloEscalation } =
            await import("../utils/email-sender.js");
          await triggerMloEscalation(this.profile);
        } catch (e) {
          console.error("Failed to trigger MLO escalation", e);
        }
      }
    }
  }

  private runUnderwritingRules():
    | "approve"
    | "approve_with_conditions"
    | "refer"
    | "suspend"
    | "timeout" {
    const text =
      this.turnLog[this.turnLog.length - 1]?.text?.toLowerCase() ?? "";
    if (
      text.includes("timeout") ||
      text.includes("system delay") ||
      text.includes("system timeout")
    ) {
      return "timeout";
    }

    const income = (this.profile.gross_annual_income ?? 0) / 12;
    const debt = this.profile.monthly_debt ?? 0;
    const targetPrice = this.profile.target_price ?? 0;
    const downPayment = this.profile.down_payment ?? 0;

    let creditScore = 700; // Default
    if (this.profile.credit_range) {
      const match = this.profile.credit_range.match(/\d+/);
      if (match) {
        creditScore = parseInt(match[0], 10);
      }
    }

    const loanAmount = targetPrice - downPayment;
    const ltv = targetPrice > 0 ? (loanAmount / targetPrice) * 100 : 0;
    const dti = income > 0 ? (debt / income) * 100 : 0;

    const hasDerogatory =
      this.profile.declarations_bankruptcy === true ||
      this.profile.declarations_foreclosure === true;

    console.log(
      `[underwriting] creditScore=${creditScore} dti=${dti.toFixed(1)}% ltv=${ltv.toFixed(1)}% derogatory=${hasDerogatory}`,
    );

    // ── SUSPEND (Refer/Ineligible) ───────────────────────────────────────────
    // Very low credit, extreme DTI, or recent derogatory combined with subprime credit.
    // Automated system cannot process — requires in-depth advisor intervention.
    if (creditScore < 580 || dti > 55 || (hasDerogatory && creditScore < 620)) {
      console.log("[underwriting] Decision: SUSPEND");
      return "suspend";
    }

    // ── REFER (Refer/Eligible — Manual Review) ───────────────────────────────
    // Acceptable borrower but automated engine flags need a human review.
    // NOT a denial — very common for borderline profiles.
    if (hasDerogatory || dti > 45 || ltv > 97 || creditScore < 620) {
      console.log("[underwriting] Decision: REFER");
      return "refer";
    }

    // ── APPROVE WITH CONDITIONS ──────────────────────────────────────────────
    // Solid borrower with minor risk flags — standard document verification needed.
    if (creditScore < 680 || dti > 36 || ltv > 95) {
      console.log("[underwriting] Decision: APPROVE_WITH_CONDITIONS");
      return "approve_with_conditions";
    }

    // ── CLEAN APPROVE (Approve/Eligible) ────────────────────────────────────
    // Strong profile across all dimensions.
    console.log("[underwriting] Decision: APPROVE");
    return "approve";
  }

  async onAgentTurn(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.turnLog.push({
      role: "assistant",
      text: trimmed,
      timestamp: Date.now(),
    });
    this.recentAssistantQuestions.push(trimmed);
    if (this.recentAssistantQuestions.length > 5)
      this.recentAssistantQuestions.shift();
    this.profile.bridge_to_say = null;
    this.trackSwitchNotice = null; // acknowledged (S0-18)
    if (ailanaConfig.section0Enabled) {
      // Only what this reply's prompt contained counts as said; anything that arrived later waits for the next reply.
      if (
        this.promptedQuickCheck &&
        !this.quickChecksAsked.includes(this.promptedQuickCheck)
      )
        this.quickChecksAsked.push(this.promptedQuickCheck);
      for (const id of this.promptedNoteIds)
        if (!this.notesShown.includes(id)) this.notesShown.push(id);
      this.pendingNotes = this.pendingNotes.filter(
        (n) => !this.promptedNoteIds.includes(n.id),
      );
      this.promptedNoteIds = [];
      this.promptedQuickCheck = null;
    } else {
      this.pendingNotes = [];
    }
    this.lastProcessedInput = null;

    // Section 0: a situational follow-up counts as asked once Ailana has spoken it (never asked twice).
    if (
      this.currentPendingField === "section0_followup" &&
      this.activeFollowup &&
      !this.followupsAsked.includes(this.activeFollowup.id)
    ) {
      this.followupsAsked.push(this.activeFollowup.id);
    }

    // Synchronize currentPendingField with what Ailana ACTUALLY asked in Stage 1
    // (disabled with Section 0: it re-targeted the pending field from keywords in Ailana's own
    // speech, e.g. "purchase" → mortgage_goal, which fights the code-chosen next question)
    if (this.activeStage === "1" && !ailanaConfig.section0Enabled) {
      const lower = trimmed.toLowerCase();
      if (
        lower.includes("co-borrower") ||
        lower.includes("co borrower") ||
        lower.includes("applying on your own") ||
        lower.includes("joining you on the loan")
      ) {
        this.currentPendingField = "co_borrower";
      } else if (
        lower.includes("existing account") ||
        lower.includes("existing relationship") ||
        lower.includes("new customer") ||
        lower.includes("lending institution")
      ) {
        this.currentPendingField = "existing_relationship";
      } else if (
        lower.includes("timeline") ||
        lower.includes("moved in") ||
        lower.includes("next few months") ||
        lower.includes("when are you hoping")
      ) {
        this.currentPendingField = "timeline";
      } else if (
        lower.includes("primary residence") ||
        lower.includes("investment property") ||
        lower.includes("second home")
      ) {
        this.currentPendingField = "occupancy";
      } else if (
        lower.includes("primary goal") ||
        lower.includes("purchase") ||
        lower.includes("refinance") ||
        lower.includes("buying a home") ||
        lower.includes("mortgage goal")
      ) {
        this.currentPendingField = "mortgage_goal";
      }
    }

    // ── DATABASE PERSISTENCE ────────────────────────────────────────────────
    // Save assistant turn to database
    await this.saveConversationTurn("assistant", trimmed);
    await this.syncToDatabase();
  }

  public getLastAssistantUtterance(): string | null {
    for (let i = this.turnLog.length - 1; i >= 0; i--) {
      const entry = this.turnLog[i];
      if (entry && entry.role === "assistant") {
        return entry.text;
      }
    }
    return null;
  }

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  // Stage 1 extraction
  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

  // ──────────────────────────────────────────────────────────────────────────
  // Section 0 — Opening Signal Extraction (T3) & TRID Gate (T4)
  // Runs BEFORE the LLM is invoked on the first turn — pure regex, <10ms.
  // Sets signals_found[] but NEVER sets transaction_type directly.
  // ──────────────────────────────────────────────────────────────────────────

  /** Q9-TRID-GATE — Mandatory TRID compliance formulation (verbatim from spec) */
  public static readonly Q9_TRID_GATE_FORMULATION = Q9_TRID_GATE_FORMULATION;

  /**
   * T3 — Extract opening signals from the borrower's first message.
   * Pure string pattern matching — no LLM calls, no API calls.
   * Populates signals_found[] and front-loading fields on the profile.
   * 
   * CRITICAL: This function NEVER sets transaction_type.
   * transaction_type is set only after Q9 confirmation (Phase 3).
   */
  public extractOpeningSignals(originalInput: string, redactedInput: string): void {
    extractOpeningSignals(redactedInput, this.profile, originalInput);
  }

  /**
   * T4 — TRID Gate: fires BEFORE Q9 or Q9-MULTI routing.
   * Sets trid_gate_fired = true and logs the compliance event.
   * The actual TRID formulation is injected into the LLM prompt
   * via buildSection0Block() (wired in Phase 4 / T13).
   */
  public applyTridGate(): void {
    if (this.profile.trid_gate_required && !this.profile.trid_gate_fired) {
      this.profile.trid_gate_fired = true;
      console.log(`[section0]: 🛡️ TRID gate FIRED — compliance formulation will be delivered. SSN/address NOT stored.`);
    }
  }

  /**
   * T5 — Q9-MULTI Template Selection & Delivery:
   * Evaluates extracted signals. If signals_found has 2+ signals and Q9-MULTI hasn't
   * already been delivered, selects and returns the appropriate template.
   * Sets profile.Q9_MULTI_delivered = true to prevent re-firing on subsequent turns.
   */
  public evaluateQ9Multi(): { templateKey: string; text: string } | null {
    if (this.profile.Q9_MULTI_delivered) {
      return null;
    }
    if (this.profile.signals_found && this.profile.signals_found.length >= 2) {
      const templateKey = selectQ9MultiTemplate(this.profile.signals_found);
      const text = renderQ9MultiTemplate(templateKey, this.profile);
      this.profile.Q9_MULTI_delivered = true;
      this.profile.q9_multi_delivered_text = text;
      console.log(`[section0]: 📋 Q9-MULTI delivered: ${templateKey} for signals [${this.profile.signals_found.join(', ')}]`);
      return { templateKey, text };
    }
    return null;
  }

  /**
   * T5 — Returns the rendered Q9-MULTI template text.
   */
  public getQ9MultiText(): string {
    if (this.profile.q9_multi_delivered_text) {
      return this.profile.q9_multi_delivered_text;
    }
    if (this.profile.signals_found && this.profile.signals_found.length >= 2) {
      const templateKey = selectQ9MultiTemplate(this.profile.signals_found);
      const text = renderQ9MultiTemplate(templateKey, this.profile);
      this.profile.q9_multi_delivered_text = text;
      return text;
    }
    return '';
  }

  /**
   * T6, T7, T8 & T9 — Resolves Q9 open routing, Equity Disambiguation, and Mixed Intent choices.
   */
  public evaluateQ9Routing(input: string, llmOutput?: string): Q9RouteDecision {
    const text = llmOutput || input;

    // T9: If mixed intent is active (signals_found has 2+ TT signals), resolve borrower's choice
    const ttSignals = (this.profile.signals_found || []).filter(s => s.startsWith('TT-'));
    if (ttSignals.length >= 2 && !this.profile.Q9_confirmed) {
      const choice = parseMixedIntentChoice(text, ttSignals);
      if (choice) {
        this.applyMixedIntentChoice(choice.primary, choice.secondary);
        console.log(`[section0]: 🔀 Mixed intent resolved -> Primary: ${choice.primary}, Secondary: ${choice.secondary} (Q9_confirmed=true)`);
        return choice.primary as Q9RouteDecision;
      }
    }

    // T7: If equity disambiguation was already delivered, resolve the disambiguation choice
    if (this.profile.equity_disambig_delivered && !this.profile.Q9_confirmed) {
      const choice = parseEquityDisambiguationChoice(text);
      if (choice === 'TT-HEL') {
        this.applyQ9RoutingDecision('TT-HEL');
        return 'TT-HEL';
      }
      if (choice === 'TT-HEQ') {
        this.applyQ9RoutingDecision('TT-HEQ');
        return 'TT-HEQ';
      }
      if (choice === 'UNSURE') {
        console.log('[section0]: 📚 Borrower unsure on equity disambiguation — deliver HQ18 comparison.');
        return 'TT-HEL-AMBIG';
      }
    }

    // T5: If Q9-MULTI was delivered and Q9 is not yet confirmed, borrower's response to the template question confirms routing!
    if (this.profile.Q9_MULTI_delivered && !this.profile.Q9_confirmed) {
      if (/build|construction|construct/i.test(text)) {
        this.applyHoldoutRouting();
        return 'TT-CON';
      }
      if (/reverse mortgage|hecm/i.test(text)) {
        this.applyHoldoutRouting();
        return 'TT-HECM';
      }

      // Extract co-borrower if stated in response
      if (/\b(on my own|just me|alone|by myself|just myself|no co.?borrower|single|no one else|myself|applying on my own|i'll be applying on my own|i will be applying on my own)\b/i.test(text)) {
        this.profile.co_borrower = 'no';
        this.profile.co_borrower_confirmed = true;
        this.profile.Q13_answered = true;
      } else if (/\b(with my wife|with my husband|with my spouse|with my partner|with someone|co.?borrower|together|two of us|both of us)\b/i.test(text)) {
        this.profile.co_borrower = 'yes';
        this.profile.co_borrower_confirmed = true;
        this.profile.Q13_answered = true;
      }

      // Extract occupancy if stated in response
      if (/\b(primary|primary residence|main home|live in it)\b/i.test(text)) {
        this.profile.occupancy = 'primary';
        this.profile.occupancy_confirmed = true;
      } else if (/\b(second|secondary|vacation)\b/i.test(text)) {
        this.profile.occupancy = 'secondary';
        this.profile.occupancy_confirmed = true;
      } else if (/\b(investment|rental|income property)\b/i.test(text)) {
        this.profile.occupancy = 'investment';
        this.profile.occupancy_confirmed = true;
      }

      // Extract property type if stated in response (e.g. from Template F prompt)
      const ptypes = ['single-family', 'single family', 'condo', 'townhome', 'townhouse', 'multi-family', 'multi family', 'duplex', 'triplex'];
      for (const pt of ptypes) {
        if (text.toLowerCase().includes(pt)) {
          const normPt = pt.includes('single') ? 'single_family' : pt.includes('condo') ? 'condo' : pt.includes('town') ? 'townhome' : pt.includes('multi') ? 'multi_family' : pt;
          this.profile.property_type = normPt as any;
          this.profile.property_type_confirmed = true;
          this.profile.pre_stated_property_type = normPt;
          break;
        }
      }

      // Extract target price if stated in response (e.g. from Template B or F prompt)
      if (/\b(no target price|not sure|no price|haven't decided|no specific price|don't know|open)\b/i.test(text)) {
        this.profile.target_price = 0;
        this.profile.target_price_confirmed = true;
      }

      // Confirm transaction type from signals_found
      const signals = this.profile.signals_found || [];
      const purSig = signals.includes('TT-PUR');
      const refSig = signals.includes('TT-REF');
      const helSig = signals.includes('TT-HEL') || signals.includes('TT-HEQ');

      const targetDecision = purSig ? 'TT-PUR' : refSig ? 'TT-REF' : helSig ? 'TT-HEL' : null;
      if (targetDecision) {
        this.applyQ9RoutingDecision(targetDecision);
        console.log(`[section0]: 📋 Q9-MULTI response confirmed routing -> ${targetDecision} (Q9_confirmed=true)`);
        return targetDecision;
      }
    }

    const decision = parseQ9RoutingDecision(text);
    if (decision === 'TT-CON' || decision === 'TT-HECM') {
      if (!this.profile.signals_found?.includes(decision)) {
        this.profile.signals_found = this.profile.signals_found || [];
        this.profile.signals_found.push(decision);
      }
      this.applyHoldoutRouting();
      console.log(`[section0]: 🚧 Holdout triggered from Q9 response: ${decision}. Stage 1 blocked.`);
      return decision;
    }

    if (decision === 'MIXED') {
      const mixedSignals: string[] = [];
      if (/buy|purchas|first home|new home/i.test(text)) mixedSignals.push('TT-PUR');
      if (/refinanc|refi|lower my rate|lower my payment|cash.?out/i.test(text)) mixedSignals.push('TT-REF');
      if (/heloc|line of credit|home equity line/i.test(text)) mixedSignals.push('TT-HEL');
      else if (/home equity loan|fixed equity|lump sum/i.test(text)) mixedSignals.push('TT-HEQ');
      else if (/equity/i.test(text)) mixedSignals.push('TT-HEL-AMBIG');

      for (const sig of mixedSignals) {
        if (!this.profile.signals_found?.includes(sig)) {
          this.profile.signals_found = this.profile.signals_found || [];
          this.profile.signals_found.push(sig);
        }
      }
      console.log(`[section0]: 🔀 Mixed intent triggered from response: [${mixedSignals.join(', ')}]`);
      return 'MIXED';
    }

    if (decision === 'TT-HEL-AMBIG') {
      this.profile.equity_disambig_delivered = true;
      console.log('[section0]: ⚖️ Equity disambiguation triggered from Q9 response.');
      return 'TT-HEL-AMBIG';
    }

    if (decision === 'UNCLEAR') {
      // Check if user confirms an earlier extracted signal (e.g. "Yes", "That's right")
      const lower = input.toLowerCase();
      if (/yes|yeah|yep|correct|that's right|right|sounds good|sure/i.test(lower)) {
        if (this.profile.signals_found?.includes('TT-PUR')) {
          this.applyQ9RoutingDecision('TT-PUR');
          return 'TT-PUR';
        }
        if (this.profile.signals_found?.includes('TT-REF')) {
          this.applyQ9RoutingDecision('TT-REF');
          return 'TT-REF';
        }
        if (this.profile.signals_found?.includes('TT-HEL')) {
          this.applyQ9RoutingDecision('TT-HEL');
          return 'TT-HEL';
        }
        if (this.profile.signals_found?.includes('TT-HEQ')) {
          this.applyQ9RoutingDecision('TT-HEQ');
          return 'TT-HEQ';
        }
      }

      // T8: Fallback routing question delivery tracking
      if (!this.profile.fallback_routing_delivered) {
        this.profile.fallback_routing_delivered = true;
        console.log('[section0]: 🔄 Fallback routing delivered after unclear response (fallback_routing_delivered=true).');
        return 'UNCLEAR';
      } else {
        console.log('[section0]: ⚠️ Unclear after fallback routing — route to stall recovery SR-1.');
        return 'UNCLEAR';
      }
    }

    this.applyQ9RoutingDecision(decision);
    return decision;
  }

  /**
   * T6 — Applies Q9 decision and advances pending field if routing confirmed.
   */
  public applyQ9RoutingDecision(decision: Q9RouteDecision): void {
    if (decision === 'TT-CON' || decision === 'TT-HECM') {
      this.applyHoldoutRouting();
      return;
    }
    applyQ9RoutingDecision(decision, this.profile);
    if (this.profile.Q9_confirmed) {
      console.log(`[section0]: 🎯 Q9 routing confirmed -> ${this.profile.transaction_type} (Q9_confirmed=true)`);
      if (this.currentPendingField === 'mortgage_goal') {
        this.advanceWorkflow();
      }
    } else {
      console.log(`[section0]: ⏳ Q9 routing unconfirmed -> decision=${decision} (Q9_confirmed=false)`);
    }
  }

  /**
   * T9 — Applies mixed intent choice to profile and advances workflow.
   */
  public applyMixedIntentChoice(
    primary: 'TT-PUR' | 'TT-REF' | 'TT-HEL' | 'TT-HEQ' | 'TT-CON' | 'TT-HECM',
    secondary: string
  ): void {
    applyMixedIntentChoice(primary, secondary, this.profile);
    if (this.profile.Q9_confirmed) {
      console.log(`[section0]: 🎯 Mixed intent confirmed -> ${this.profile.transaction_type} (secondary: ${this.profile.secondary_intent})`);
      if (this.currentPendingField === 'mortgage_goal') {
        this.advanceWorkflow();
      }
    }
  }

  /**
   * T10 — Applies holdout routing to BorrowerProfile.
   * Sets holdout_routed = true, leaves transaction_type as null, and leaves Q9_confirmed = false.
   */
  public applyHoldoutRouting(): void {
    applyHoldoutRouting(this.profile);
  }

  /**
   * T6, T7, T9 & T10 — Returns which Section 0 routing step is currently active.
   */
  public getSection0RoutingStep(): 'TRID_GATE' | 'HOLDOUT' | 'MIXED_INTENT' | 'Q9_MULTI' | 'EQUITY_DISAMBIG' | 'Q9_STANDARD' | 'NONE' {
    if (this.profile.Q9_confirmed) {
      return 'NONE';
    }
    if (this.profile.trid_gate_required && !this.profile.trid_gate_fired) {
      return 'TRID_GATE';
    }
    if (this.profile.holdout_routed || this.profile.signals_found?.some(s => HOLDOUT_SIGNALS.includes(s as any))) {
      return 'HOLDOUT';
    }
    const ttSignals = (this.profile.signals_found || []).filter(s => s.startsWith('TT-'));
    if (ttSignals.length >= 2) {
      return 'MIXED_INTENT';
    }
    if ((this.profile.signals_found?.length ?? 0) >= 2 && !this.profile.Q9_MULTI_delivered) {
      return 'Q9_MULTI';
    }
    if (this.profile.equity_disambig_delivered || this.profile.signals_found?.includes('TT-HEL-AMBIG')) {
      return 'EQUITY_DISAMBIG';
    }
    if ((this.profile.signals_found?.length ?? 0) === 0) {
      return 'Q9_STANDARD';
    }
    return 'NONE';
  }

  /**
   * T6 — Returns the standard Q9 routing question text.
   */
  public getQ9StandardFormulation(): string {
    return Q9_STANDARD_FORMULATION;
  }

  /**
   * T7 — Returns the equity disambiguation question text.
   */
  public getEquityDisambigFormulation(): string {
    return EQUITY_DISAMBIG_FORMULATION;
  }

  /**
   * T7 — Returns the HQ18 educational comparison text.
   */
  public getHQ18ComparisonFormulation(): string {
    return HQ18_COMPARISON_FORMULATION;
  }

  /**
   * T8 — Returns the fallback routing question text.
   */
  public getFallbackRoutingFormulation(): string {
    return FALLBACK_ROUTING_FORMULATION;
  }

  /**
   * T9 — Returns the mixed intent acknowledgment formulation with populated goal names.
   */
  public getMixedIntentFormulation(): string {
    const ttSignals = (this.profile.signals_found || []).filter(s => s.startsWith('TT-'));
    const goal1 = ttSignals[0] || 'purchasing a new home';
    const goal2 = ttSignals[1] || 'refinancing your current mortgage';
    return renderMixedIntentFormulation(goal1, goal2);
  }

  /**
   * T10 — Returns the holdout formulation for the detected holdout signal.
   */
  public getHoldoutFormulation(): string {
    const holdout = getHoldoutFormulation(this.profile.signals_found || []);
    return holdout ? holdout.text : '';
  }

  private async runStage1Extraction(text: string): Promise<void> {
    const lastQuestion = this.getLastAssistantUtterance();

    const fieldsToExtract: FieldToExtract[] = [];
    if (!this.profile.mortgage_goal_confirmed) {
      fieldsToExtract.push({
        name: "mortgage_goal",
        description:
          "Whether they want to purchase/buy a new home, refinance an existing mortgage, or explore a home equity / HELOC option",
        expectedType: "string",
        additionalInstructions:
          'Extract "purchase", "refinance", "heloc", or "heq" (all lowercase). If they say they want to buy, purchase, acquire, or look for a new home or property, return "purchase". If they want to refinance, refi, lower their rate or payment, get cash out, or change existing mortgage terms, return "refinance". If they want a home equity line of credit, HELOC, or flexible equity draw, return "heloc". If they specifically want a fixed home equity loan, lump sum equity loan, or fixed rate second mortgage (not a line of credit), return "heq". Return null if not mentioned at all.',
      });
    }
    if (!this.profile.occupancy_confirmed) {
      fieldsToExtract.push({
        name: "occupancy",
        description:
          "Whether they are looking for a primary residence, second home, or investment property",
        expectedType: "string",
        additionalInstructions:
          'Extract "primary", "secondary", or "investment". If they say "for myself and family to live in", "home for myself", etc., extract "primary". If they say "rental", "investment", etc., extract "investment". If not found, return null.',
      });
    }
    if (!this.profile.existing_relationship_confirmed) {
      fieldsToExtract.push({
        name: "existing_relationship",
        description:
          "Whether they have worked with this lending institution before",
        expectedType: "string",
        additionalInstructions:
          'Extract "yes" or "no". If they say they have worked with us before or have an existing mortgage, return "yes". If they say it is their first time, return "no". If they say they don\'t know or are unsure, return "no". If not found, return null.' +
          (ailanaConfig.section0Enabled
            ? " IMPORTANT: buying a first home or being a first-time buyer is NOT the same as a first time with this lender — return null unless they talk about this lender."
            : ""),
      });
    }
    if (!this.profile.timeline_confirmed) {
      fieldsToExtract.push({
        name: "timeline",
        description:
          "When they plan to purchase or refinance (e.g. in 3 months, next year, ASAP, etc.)",
        expectedType: "string",
        additionalInstructions:
          'Extract the user timeline. If they indicate a timeline, extract a concise summary (e.g. "within 3 months", "ASAP", "next year"). If they say they are unsure, undecided, don\'t know, or decline to specify, return "unsure" or "undecided". If not mentioned at all, return null.',
      });
    }
    if (!this.profile.co_borrower_confirmed) {
      fieldsToExtract.push({
        name: "co_borrower",
        description:
          "Whether anyone else will be applying with them on the loan",
        expectedType: "string",
        additionalInstructions:
          'Extract "yes" or "no". If they mention a spouse, partner, or family member applying with them, return "yes". If they say "no", "just me", "myself alone", "I will not be including", "applying individually", "do not want to include", or express any intention to apply alone, return "no". If they say they don\'t know or are unsure, return "no". If not found, return null.',
      });
    }

    if (fieldsToExtract.length === 0) {
      this.advanceWorkflow();
      return;
    }

    const extractionResults = await extractMultipleFields(
      text,
      lastQuestion,
      fieldsToExtract,
    );
    let anyUpdates = false;

    const mgRaw = extractionResults.mortgage_goal?.value;
    const mgVal = typeof mgRaw === "string" ? mgRaw.toLowerCase().trim() : null;
    if (
      mgVal &&
      (mgVal.includes("purchase") ||
        mgVal.includes("buy") ||
        mgVal.includes("refinance") ||
        mgVal.includes("refi") ||
        mgVal.includes("equity") ||
        mgVal.includes("heloc") ||
        mgVal.includes("heq"))
    ) {
      if (mgVal.includes("refinance") || mgVal.includes("refi")) {
        this.profile.mortgage_goal = "refinance";
        this.profile.transaction_type = "TT-REF";
      } else if (
        mgVal === "heq" ||
        mgVal.includes("fixed") ||
        mgVal.includes("lump sum")
      ) {
        this.profile.mortgage_goal = "heloc";
        this.profile.transaction_type = "TT-HEQ";
      } else if (mgVal.includes("equity") || mgVal.includes("heloc")) {
        this.profile.mortgage_goal = "heloc";
        this.profile.transaction_type = "TT-HEL";
      } else {
        this.profile.mortgage_goal = "purchase";
        this.profile.transaction_type = "TT-PUR";
      }
      this.profile.mortgage_goal_confirmed = true;
      anyUpdates = true;
      console.log(
        `[context-manager]: 🎯 Stage 1 Goal Classified: ${this.profile.mortgage_goal} -> transaction_type=${this.profile.transaction_type}`,
      );
    }
    const occRaw = extractionResults.occupancy?.value;
    const occVal =
      typeof occRaw === "string" ? occRaw.toLowerCase().trim() : null;
    if (
      occVal &&
      (occVal.includes("primary") ||
        occVal.includes("secondary") ||
        occVal.includes("investment"))
    ) {
      this.profile.occupancy = occVal.includes("primary")
        ? "primary"
        : occVal.includes("secondary")
          ? "secondary"
          : "investment";
      this.profile.occupancy_confirmed = true;
      anyUpdates = true;
    }
    if (
      extractionResults.existing_relationship &&
      (extractionResults.existing_relationship.value === "yes" ||
        extractionResults.existing_relationship.value === "no")
    ) {
      this.profile.existing_relationship =
        extractionResults.existing_relationship.value;
      this.profile.existing_relationship_confirmed = true;
      anyUpdates = true;
    }
    if (extractionResults.timeline && extractionResults.timeline.value) {
      this.profile.timeline = extractionResults.timeline.value as string;
      this.profile.timeline_confirmed = true;
      anyUpdates = true;
    }
    if (
      extractionResults.co_borrower &&
      (extractionResults.co_borrower.value === "yes" ||
        extractionResults.co_borrower.value === "no")
    ) {
      this.profile.co_borrower = extractionResults.co_borrower.value;
      this.profile.co_borrower_confirmed = true;
      delete (this.profile as any)._optimistic_co_borrower;
      anyUpdates = true;
    } else if (
      (this.profile as any)._optimistic_co_borrower &&
      (!extractionResults.co_borrower || !extractionResults.co_borrower.value)
    ) {
      // Borrower did not answer co_borrower (e.g. asked a question or spoke off-topic)
      console.log(
        "[reconcile]: Borrower did not answer co_borrower (asked question/off-topic) -> Rolling back to Stage 1 co_borrower.",
      );
      this.profile.co_borrower = null;
      this.profile.co_borrower_confirmed = false;
      delete (this.profile as any)._optimistic_co_borrower;
      this.activeStage = "1";
      this.currentPendingField = "co_borrower";
      this.profile.bridge_to_say = null;
    }

    if (anyUpdates) {
      this.advanceWorkflow();
    }
  }

  // ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // Stage 2 extraction — two-phase: extract → await confirm
  // ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

  private buildStage2ExtractionFields(): {
    allFields: FieldToExtract[];
    pendingIsNumeric: boolean;
  } {
    const allFields: FieldToExtract[] = [];
    const field = this.currentPendingField;

    // Opportunistic categorical fields (always included while unconfirmed)
    if (!this.profile.credit_range_confirmed) {
      allFields.push({
        name: "credit_range",
        description: "credit score number or general tier/range",
        expectedType: "string",
        additionalInstructions:
          'Extract the credit score number (e.g. 720) or range/tier/rating (e.g. "Excellent", "Very Good", "Good", "Fair", "Poor", "680-700", "740+"). If the user says their credit is "very good", "good", "great", "excellent", "fair", "poor", or "bad", extract that exact phrase or tier. Do NOT return null if a tier or descriptive rating is provided. Do NOT include dollar signs or extra thousand zeroes. Credit scores are 3-digit numbers between 300 and 850. If STT transcribed "$710000" or "$710,000" or "710000", extract 710. If they decline, skip, or say they don\'t know, set "declined" to true. If not mentioned at all, return null.',
      });
    }
    const isRef =
      this.profile.transaction_type === "TT-REF" ||
      this.profile.mortgage_goal === "refinance";
    const isHel =
      this.profile.transaction_type === "TT-HEL" ||
      this.profile.mortgage_goal === "heloc";

    if (!isRef && !isHel && !this.profile.rent_own_confirmed) {
      allFields.push({
        name: "rent_own",
        description:
          "Whether they currently rent or own their home",
        expectedType: "string",
        additionalInstructions:
          'Extract "rent" or "own". If they rent, return "rent". If they own (even if they also mention selling), return "own". If their response is ambiguous, return "other". If not found, return null.',
      });
    }
    if (!isRef && !isHel && this.profile.rent_own === 'own' && !this.profile.rent_own_sell_intent_confirmed) {
      allFields.push({
        name: "rent_own_sell_intent",
        description: "Whether they plan to sell their current home as part of this purchase",
        expectedType: "string",
        additionalInstructions:
          'Extract "yes" if they plan to sell, "no" if they plan to keep it. If not found, return null.',
      });
    }
    if (!isRef && !isHel && !this.profile.realtor_status_confirmed) {
      allFields.push({
        name: "realtor_status",
        description: "Whether they have connected with a real estate agent",
        expectedType: "string",
        additionalInstructions:
          'Extract "yes" or "no". If they have an agent/realtor, return "yes". If not, return "no". If their response is ambiguous or does not fit these choices, return "other". If not found, return null.',
      });
    }
    if (isRef && !this.profile.refinance_type_confirmed) {
      allFields.push({
        name: "refinance_type",
        description:
          "Whether they want a cash-out refinance or rate and term refinance",
        expectedType: "string",
        additionalInstructions:
          'Extract "cash_out" or "rate_term". If they say cash out, equity draw, take cash out, return "cash_out". If they say rate and term, lower monthly payment, reduce rate, change terms, return "rate_term". If their response is ambiguous or does not fit these choices, return "other". If not found, return null.',
      });
    }
    if (isRef && !this.profile.current_mortgage_type) {
      allFields.push({
        name: "current_mortgage_type",
        description:
          "Current mortgage program type: Conventional, FHA, VA, or USDA (RQ-LOANTYPE)",
        expectedType: "string",
        additionalInstructions:
          'Extract "conventional", "fha", "va", "usda", or "other". If not found, return null.',
      });
    }
    if (isRef && !this.profile.closing_costs_preference) {
      allFields.push({
        name: "closing_costs_preference",
        description:
          "Whether they prefer to pay closing costs out of pocket or roll them into the new mortgage",
        expectedType: "string",
        additionalInstructions:
          'Extract "out_of_pocket" or "rolled_in". If they say roll in, finance, include in loan, return "rolled_in". If out of pocket or pay cash, return "out_of_pocket". If not found, return null.',
      });
    }
    if (isRef && !this.profile.prior_refinance_confirmed) {
      allFields.push({
        name: "prior_refinance",
        description: "Whether they have refinanced this property before (RQ28)",
        expectedType: "string",
        additionalInstructions:
          'Extract "yes" or "no". If they have refinanced before, return "yes". If first time or no prior refinance, return "no". If unsure, return "unknown". Return null if not mentioned.',
      });
    }
    if (isRef && !this.profile.stay_duration_years_confirmed) {
      allFields.push({
        name: "stay_duration_years",
        description: "How long they plan to stay in the home in years (RQ29)",
        expectedType: "string",
        additionalInstructions:
          'Extract the number of years or duration phrase (e.g. 5, "10 years", "long-term", "forever", "short-term", "few years"). Return null if not mentioned.',
      });
    }
    if (isHel && !this.profile.heloc_risk_acknowledged) {
      allFields.push({
        name: "heloc_risk_acknowledged",
        description:
          "Borrower acknowledgment of variable rate, foreclosure risk, and 10-year draw to 20-year repayment transition (HQ16/HQ19)",
        expectedType: "string",
        additionalInstructions:
          'Extract "yes" or "acknowledged" if borrower acknowledges or understands the disclosure. Return null if not mentioned.',
      });
    }
    if (isHel && !this.profile.heloc_rate_comfort) {
      allFields.push({
        name: "heloc_rate_comfort",
        description:
          "Whether borrower is comfortable with a variable interest rate or prefers fixed payment predictability (HQ24)",
        expectedType: "string",
        additionalInstructions:
          'Extract "variable" if comfortable with variable rates/fluctuations. Extract "fixed" if they prioritize predictability, fixed rate, or set payments. Extract "either" if neutral. Return null if not mentioned.',
      });
    }
    if (isHel && !this.profile.heloc_draw_use) {
      allFields.push({
        name: "heloc_draw_use",
        description:
          "Planned use for the HELOC credit line funds (e.g. renovations, debt consolidation, emergency)",
        expectedType: "string",
        additionalInstructions:
          "Extract a concise summary of the planned use. If not found, return null.",
      });
    }
    if (
      isHel &&
      !this.profile.heloc_prior_confirmed &&
      !this.profile.heloc_prior
    ) {
      allFields.push({
        name: "heloc_prior",
        description:
          "Whether borrower has had a HELOC or home equity loan on this property before",
        expectedType: "string",
        additionalInstructions:
          'Extract "yes", "no", or "unknown". If not found, return null.',
      });
    }
    if (
      isHel &&
      !this.profile.heloc_timeline_confirmed &&
      !this.profile.heloc_timeline
    ) {
      allFields.push({
        name: "heloc_timeline",
        description:
          "How quickly the borrower is hoping to access the funds (timeline / urgency)",
        expectedType: "string",
        additionalInstructions:
          'Extract a concise description of their timeline (e.g. "immediately", "within a month", "flexible"). If not found, return null.',
      });
    }
    if (!isRef && !isHel && !this.profile.property_type_confirmed) {
      allFields.push({
        name: "property_type",
        description: "The type of property they are considering",
        expectedType: "string",
        additionalInstructions:
          'Extract "single_family", "condo", "townhome", "multi_family", or "other". If not found, return null.',
      });
    }
    // Extract zip_code whenever it is missing for a purchase — independent of whether property_type
    // was pre-answered in the opening statement. Without this, a borrower who said "single-family"
    // upfront would never get their location captured because the property_type guard above was the
    // only place zip_code was added to allFields.
    if (!isRef && !isHel && !this.profile.zip_code) {
      allFields.push({
        name: "zip_code",
        description:
          "The zip code or city/state location the borrower mentioned for their property search",
        expectedType: "string",
        additionalInstructions:
          'Extract a 5-digit zip code if mentioned (e.g. "78209"). If they mention a location by city/state or area phrase ("around X", "near X", "in the X area"), extract in "city, state" format (e.g. "San Antonio, TX", "Ooltewah, TN", "Fort Campbell, KY"). If no location is mentioned, return null.',
      });
    }
    if (!isRef && !isHel && !this.profile.military_rural_confirmed && !this.profile.Q43_answered) {
      allFields.push({
        name: "military_rural",
        description:
          "Whether borrower or co-borrower has military service history (active duty, veteran, Reserve/Guard, surviving spouse)",
        expectedType: "string",
        additionalInstructions:
          'Return "military" if borrower confirms military service history. CRITICAL: If the user explicitly says "no", denies having military service, or says they have no military service of any kind, you MUST return "neither" as the value. Ignore rural property location as that is handled by zip code. If not found at all, return null.',
      });
    }
    if (!this.profile.job_tenure_type_confirmed) {
      allFields.push({
        name: "job_tenure_type",
        description:
          "How long they have been with their current employer and their income type",
        expectedType: "string",
        additionalInstructions:
          'Extract a concise summary (e.g. "5 years, W2 salary" or "2 years, self-employed"). If not found, return null.',
      });
      allFields.push({
        name: "employment_years",
        description:
          "number of years the borrower has been in their current job or profession",
        expectedType: "number",
        additionalInstructions:
          "Extract the number of years as an integer (e.g. 5 for 5 years, 0 for less than 1 year or months). Return number or null.",
      });
    }

    // Add the specific numeric pending field if not already in the list
    const numericFields = [
      "gross_annual_income",
      "monthly_debt",
      "down_payment",
      "target_price",
      "property_value",
      "first_mortgage_balance",
      "current_mortgage_rate",
      "current_mortgage_payment",
      "remaining_term_years",
      "cash_out_amount",
      "heloc_line_amount",
    ];
    const pendingIsNumeric = field !== null && numericFields.includes(field);
    if (pendingIsNumeric && field && !allFields.some((f) => f.name === field)) {
      const fieldDesc =
        field === "gross_annual_income"
          ? "gross annual household income"
          : field === "monthly_debt"
            ? "total monthly recurring debt obligations (sum all debts)"
            : field === "down_payment"
              ? "down payment savings amount"
              : field === "target_price"
                ? "target purchase price"
                : field === "property_value"
                  ? "estimated current market value of home"
                  : field === "first_mortgage_balance"
                    ? "current balance owed on mortgage"
                    : field === "current_mortgage_rate"
                      ? "current approximate interest rate (e.g. 7.25)"
                      : field === "current_mortgage_payment"
                        ? "current monthly mortgage payment"
                        : field === "remaining_term_years"
                          ? "remaining years on current mortgage"
                          : field === "cash_out_amount"
                            ? "desired cash-out dollar amount"
                            : "desired HELOC credit line amount";
      let instruction =
        'Extract the dollar amount or numeric value as a plain number (e.g. 80000 or 7.25). If the user declines, skips, or says they don\'t know, set "declined" to true. If not mentioned, return null.';
      if (field === "down_payment" && this.profile.target_price) {
        instruction += ` If the user specifies a percentage, calculate it against the target price ($${this.profile.target_price}) and return the integer dollar amount.`;
      }
      allFields.push({
        name: field,
        description: fieldDesc,
        expectedType: "number",
        additionalInstructions: instruction,
      });
    }

    // stage2_closing_offer (strictly wait until the field is actually pending to avoid false positive extractions)
    if (
      (field === "stage2_closing_offer" ||
        this.currentPendingField === "stage2_closing_offer") &&
      !allFields.some((f) => f.name === "stage2_closing_offer")
    ) {
      allFields.push({
        name: "stage2_closing_offer",
        description:
          "which path the borrower has chosen: soft credit review (Path A) or explore first without credit review (Path B)",
        expectedType: "string",
        additionalInstructions:
          "Classify the borrower response to a two-path affordability offer. " +
          "Path A = soft credit review. Path B = build summary without review. " +
          'Extract "soft_pull" (Path A) for: "yes", "sure", "okay", "let\'s do it", "go ahead", ' +
          '"sounds good", "proceed", "run it", "run the review", "eligibility", "eligibility review", ' +
          '"soft credit", "credit review", "the review", "first option", "most complete option", ' +
          '"I authorize", "I authorized", "I consent", "I give consent", "authorized", "that one". ' +
          'Extract "explore_first" (Path B) for: "affordability summary", "the summary", ' +
          '"I would like the affordability summary", "build my summary", "build from what I shared", ' +
          '"build it with what I shared", "what I shared", "use what I shared", "stated", "stated mode", ' +
          '"give me the stated mode", "explore first", "second option", "without the review", "skip the review", ' +
          '"no review", "not yet", "no", "not right now", "I would rather not", "build my affordability summary of Heloc". ' +
          'Extract "explain" if borrower asks what the credit review or soft pull involves. ' +
          "Return null if completely off-topic (wants a loan officer, asks about rates or programs). " +
          'KEY: "I would like the affordability summary" = explore_first. "build it with what I shared" = explore_first. "Licensed loan officer" = null. ' +
          'Prefer "soft_pull" over null when affirmation is ambiguous.',
      });
    }

    // Stage 2.5 submission intent classification — skip entirely if AUS review already completed to prevent double-submission
    const ausAlreadyCompleted = !!(this.profile as any).aus_status;
    if (
      !ausAlreadyCompleted &&
      (this.activeStage === "2.5" || field === "affordability_panel_active") &&
      !allFields.some((f) => f.name === "submit_review_intent")
    ) {
      allFields.push({
        name: "submit_review_intent",
        description:
          "whether the borrower wants to submit their scenario/summary for formal eligibility review",
        expectedType: "string",
        additionalInstructions:
          "Classify if the borrower indicates readiness or intent to submit their scenario for formal review or underwriting. " +
          'Extract "submit" for: "submit", "submit for review", "run the review", "send it", "looks good", "submit this for me", ' +
          '"can you submit", "can you submit for me", "please submit", "do it for me", "submit it for me", "you can submit", ' +
          '"submit my review", "submit the review", "go ahead and submit", "I\'m ready", "go ahead", "let\'s move forward", ' +
          '"check eligibility", "proceed with review", "send my scenario", "submit now", "yes please submit". ' +
          "Return null if the borrower is asking a general question, adjusting target numbers, or talking about something else.",
      });
    }

    // Stage 2.5 Stated-to-Verified upgrade intent via mic/voice
    if (
      (this.activeStage === "2.5" || field === "affordability_panel_active") &&
      this.profile.affordability_mode === "stated" &&
      !allFields.some((f) => f.name === "upgrade_to_verified_intent")
    ) {
      allFields.push({
        name: "upgrade_to_verified_intent",
        description:
          "whether the borrower wants to upgrade their scenario from stated to verified mode, pull soft credit, or run the verified review",
        expectedType: "string",
        additionalInstructions:
          "Classify if the borrower wants to upgrade from stated mode to verified numbers, run the soft credit review, or switch to verified mode. " +
          'Extract "upgrade" for: "upgrade to verified", "upgrade", "verified mode", "run credit review", "pull my credit", ' +
          '"soft pull", "verify numbers", "switch to verified", "upgrade my scenario", "yes upgrade". Return null otherwise.',
      });
    }

    // Stage 6: a corrected search location ("actually it's 37403") replaces the earlier one. Only
    // added to an extraction that runs anyway, so it costs no extra call.
    if (
      ailanaConfig.stage6Enabled && !isRef && !isHel && this.profile.zip_code &&
      allFields.length > 0 && !allFields.some((f) => f.name === "zip_code")
    ) {
      allFields.push({
        name: "zip_code",
        description:
          "A new or corrected zip code or city/state for the home the borrower is looking for, stated in this message",
        expectedType: "string",
        additionalInstructions:
          'Only when this message states the location of the home they are looking for, including a correction of an earlier one (e.g. "actually it\'s 37403"). Not where they live now. A 5-digit zip code (e.g. "37403") or "city, state" (e.g. "Chattanooga, TN"). Return null if this message states no such location.',
      });
    }

    return { allFields, pendingIsNumeric };
  }

  private applyStage2ExtractionResults(
    results: any,
    pendingIsNumeric: boolean,
    text: string = "",
  ): void {
    const field = this.currentPendingField;
    let anyUpdates = false;

    // Handle LLM-classified upgrade intent during Stage 2.5
    if (results.upgrade_to_verified_intent?.value === "upgrade") {
      console.log(
        `[context-manager] Stage 2.5: upgrade_to_verified_intent extracted via LLM -> triggering upgradeToVerifiedMode!`,
      );
      this.triggerUpgradeToVerifiedMode();
      return;
    }

    // Handle LLM-classified submission intent during Stage 2.5
    if (results.submit_review_intent?.value === "submit") {
      console.log(
        `[context-manager] Stage 2.5: submit_review_intent extracted via LLM -> transitioning to Stage 5 (Escalation)!`,
      );
      (this.profile as any).submit_review_requested = true;
      this.profile.affordability_panel_rendered = false;
      (this.profile as any).affordability_panel_closed = true;
      const status =
        this.profile.affordability_mode === "verified" ||
        this.profile.otp_verified
          ? "approve_eligible"
          : this.profile.aus_status || "refer";
      this.profile.aus_status = status;
      (this.profile as any).affordability_aus_status = status;
      this.activeStage = "5";
      this.currentPendingField = "escalation_preference";
      return;
    }

    // Process categorical fields
    if (results.credit_range?.value && !this.profile.credit_range_confirmed) {
      const sanitizedScore = sanitizeCreditScore(results.credit_range.value);
      this.profile.credit_range = sanitizedScore;
      this.profile.credit_range_confirmed = true;
      const numScore = sanitizedScore ? parseInt(sanitizedScore, 10) : NaN;
      if (!isNaN(numScore)) {
        this.profile.credit_score = numScore;
        this.profile.stated_credit_score = numScore;
      }
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: credit_range=${sanitizedScore} (raw: ${results.credit_range.value})`,
      );
    } else if (
      results.credit_range?.declined &&
      !this.profile.credit_range_confirmed
    ) {
      this.profile.credit_range = null;
      this.profile.credit_range_confirmed = true;
      anyUpdates = true;
    }

    let rown = results.rent_own?.value;
    if (typeof rown === "string") {
      rown = rown.toLowerCase().trim();
      if (rown.includes("rent")) rown = "rent";
      else if (rown.includes("sell") && rown.includes("own"))
        rown = "own_selling";
      else if (rown.includes("own")) rown = "own";
      else rown = "other";
    }
    if (
      (rown === "rent" ||
        rown === "own" ||
        rown === "other") &&
      !this.profile.rent_own_confirmed
    ) {
      this.profile.rent_own = rown;
      this.profile.rent_own_confirmed = true;
      anyUpdates = true;
      console.log(`[context-manager] Stage2: rent_own=${rown}`);
    }

    let sell = results.rent_own_sell_intent?.value;
    if (typeof sell === 'string') {
      sell = sell.toLowerCase().trim();
      if (sell.includes('yes') || sell.includes('sell')) sell = 'yes';
      else if (sell.includes('no') || sell.includes('keep')) sell = 'no';
      else sell = undefined as any;
    }
    if ((sell === 'yes' || sell === 'no') && !this.profile.rent_own_sell_intent_confirmed) {
      if (sell === 'yes') this.profile.rent_own = 'own_selling';
      this.profile.rent_own_sell_intent_confirmed = true;
      anyUpdates = true;
      console.log(`[context-manager] Stage2: rent_own_sell_intent=${sell} → rent_own=${this.profile.rent_own}`);
    }

    let rs = results.realtor_status?.value;
    if (typeof rs === "string") {
      rs = rs.toLowerCase().trim();
      if (rs.includes("yes") || rs === "true") rs = "yes";
      else if (rs.includes("no") || rs === "false") rs = "no";
      else if (rs !== "yes" && rs !== "no") rs = "other";
    }
    if (
      (rs === "yes" || rs === "no" || rs === "other") &&
      !this.profile.realtor_status_confirmed
    ) {
      this.profile.realtor_status = rs;
      this.profile.realtor_status_confirmed = true;
      anyUpdates = true;
      console.log(`[context-manager] Stage2: realtor_status=${rs}`);
    }

    let rt = results.refinance_type?.value;
    if (typeof rt === "string") {
      rt = rt.toLowerCase().trim();
      if (rt.includes("cash")) rt = "cash_out";
      else if (
        rt.includes("rate") ||
        rt.includes("term") ||
        rt.includes("lower") ||
        rt.includes("payment")
      )
        rt = "rate_term";
      else if (rt !== "cash_out" && rt !== "rate_term") rt = "other";
    }
    if (
      (rt === "cash_out" || rt === "rate_term" || rt === "other") &&
      !this.profile.refinance_type_confirmed
    ) {
      this.profile.refinance_type = rt;
      this.profile.refinance_type_confirmed = true;
      anyUpdates = true;
      console.log(`[context-manager] Stage2: refinance_type=${rt}`);
    }

    if (
      (results.current_mortgage_type?.value ||
        (this.currentPendingField === "current_mortgage_type" &&
          /\b(fha|va|usda|conv|conventional)\b/i.test(text))) &&
      !this.profile.current_mortgage_type
    ) {
      const rawVal = results.current_mortgage_type?.value
        ? String(results.current_mortgage_type.value)
        : text;
      const cmt = rawVal.toLowerCase().trim();
      this.profile.current_mortgage_type = cmt.includes("fha")
        ? "fha"
        : cmt.includes("va")
          ? "va"
          : cmt.includes("usda")
            ? "usda"
            : "conventional";
      if (!this.profile.preferred_program) {
        this.profile.preferred_program = this.profile.current_mortgage_type;
      }
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: current_mortgage_type=${this.profile.current_mortgage_type}`,
      );
    }

    if (
      results.closing_costs_preference?.value &&
      !this.profile.closing_costs_preference
    ) {
      const ccp = String(results.closing_costs_preference.value)
        .toLowerCase()
        .trim();
      this.profile.closing_costs_preference =
        ccp.includes("pocket") || ccp.includes("cash")
          ? "out_of_pocket"
          : "rolled_in";
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: closing_costs_preference=${this.profile.closing_costs_preference}`,
      );
    }

    if (
      results.prior_refinance?.value &&
      !this.profile.prior_refinance_confirmed
    ) {
      const pr = String(results.prior_refinance.value).toLowerCase().trim();
      this.profile.prior_refinance = pr.includes("yes")
        ? "yes"
        : pr.includes("no")
          ? "no"
          : "unknown";
      this.profile.prior_refinance_confirmed = true;
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: prior_refinance=${this.profile.prior_refinance}`,
      );
    }

    if (
      results.stay_duration_years?.value &&
      !this.profile.stay_duration_years_confirmed
    ) {
      this.profile.stay_duration_years = results.stay_duration_years
        .value as any;
      this.profile.stay_duration_years_confirmed = true;
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: stay_duration_years=${this.profile.stay_duration_years}`,
      );
    }

    if (
      results.heloc_risk_acknowledged?.value &&
      !this.profile.heloc_risk_acknowledged
    ) {
      this.profile.heloc_risk_acknowledged = true;
      this.profile.heloc_draw_period_understood = true;
      this.profile.heloc_repayment_period_understood = true;
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: heloc_risk_acknowledged=true (draw & repayment periods acknowledged)`,
      );
    }

    if (results.heloc_rate_comfort?.value && !this.profile.heloc_rate_comfort) {
      const hrc = String(results.heloc_rate_comfort.value).toLowerCase().trim();
      this.profile.heloc_rate_comfort =
        hrc.includes("fixed") || hrc.includes("predict")
          ? "fixed"
          : hrc.includes("variable")
            ? "variable"
            : "either";
      this.profile.heloc_rate_comfort_confirmed = true;
      if (
        this.profile.heloc_rate_comfort === "fixed" &&
        this.profile.transaction_type === "TT-HEL"
      ) {
        this.profile.transaction_type = "TT-HEQ";
        console.log(
          `[context-manager] Stage2: Switched transaction_type to TT-HEQ due to fixed rate preference`,
        );
      }
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: heloc_rate_comfort=${this.profile.heloc_rate_comfort}`,
      );
    }

    if (results.heloc_draw_use?.value && !this.profile.heloc_draw_use) {
      this.profile.heloc_draw_use = String(results.heloc_draw_use.value).trim();
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: heloc_draw_use=${this.profile.heloc_draw_use}`,
      );
    }

    if (results.heloc_prior?.value && !this.profile.heloc_prior) {
      const hp = String(results.heloc_prior.value).toLowerCase().trim();
      this.profile.heloc_prior = hp.includes("yes")
        ? "yes"
        : hp.includes("no")
          ? "no"
          : "unknown";
      this.profile.heloc_prior_confirmed = true;
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: heloc_prior=${this.profile.heloc_prior}`,
      );
    }

    if (results.heloc_timeline?.value && !this.profile.heloc_timeline) {
      this.profile.heloc_timeline = String(results.heloc_timeline.value).trim();
      this.profile.heloc_timeline_confirmed = true;
      anyUpdates = true;
      console.log(
        `[context-manager] Stage2: heloc_timeline=${this.profile.heloc_timeline}`,
      );
    }

    const rawPt = results.property_type?.value;
    const pt = sanitizePropertyType(rawPt);
    if (pt && !this.profile.property_type_confirmed) {
      this.profile.property_type = pt;
      this.profile.property_type_confirmed = true;
      anyUpdates = true;

      // Extract zip/city from Q42 response for property tax and system-side USDA eligibility check
      const zipData = lookupZipData(text);
      if (zipData.zip) {
        this.profile.zip_code = zipData.zip;
        console.log(
          `[context-manager] Stage2: extracted zip_code=${zipData.zip}, taxRate=${zipData.propertyTaxRate}`,
        );
      }
      if (zipData.isUsdaEligible && !this.profile.military_rural) {
        this.profile.military_rural = "rural";
        console.log(
          `[context-manager] Stage2: system-side USDA eligibility determined for area: ${zipData.zip || text}`,
        );
      }
      console.log(
        `[context-manager] Stage2: property_type=${pt} (raw: ${rawPt})`,
      );
    }

    // Also apply LLM-extracted zip_code from Q42 combined question
    const extractedZip = results.zip_code?.value;
    // Stage 6: a different location stated now is a self-correction — it replaces the earlier one.
    // A five-digit ZIP is only replaced by another ZIP (a city named in passing must not erase it;
    // the ZIP question before a transfer still catches a move to another city).
    const storedZip = String(this.profile.zip_code || "").trim();
    const newZip = String(extractedZip || "").trim();
    const zipCorrected = ailanaConfig.stage6Enabled && !!newZip && !!storedZip &&
      newZip.toLowerCase() !== storedZip.toLowerCase() &&
      (!/^\d{5}$/.test(storedZip) || /^\d{5}$/.test(newZip));
    if (zipCorrected) console.log(`[stage6]: search location corrected ${this.profile.zip_code} → ${extractedZip}`);
    if (extractedZip && (!this.profile.zip_code || zipCorrected)) {
      this.profile.zip_code = String(extractedZip);
      console.log(
        `[context-manager] Stage2: LLM-extracted zip_code=${this.profile.zip_code}`,
      );
    }

    let mr =
      typeof results.military_rural?.value === "string"
        ? results.military_rural.value.toLowerCase().trim()
        : results.military_rural?.value;

    if (!mr && results.military_rural?.declined) {
      // If the user explicitly says "no", the extractor often marks it as declined rather than outputting "neither".
      // Guard against background LLM hallucination: only mark as 'neither' if military_rural was the pending field or user gave explicit negation.
      if (
        this.currentPendingField === "military_rural" ||
        /\b(no|never|none|n\/a|not really|don't|do not|no military)\b/i.test(
          text,
        )
      ) {
        mr = "neither";
      }
    } else if (mr === "no" || mr === "none" || mr === "false") {
      mr = "neither";
    }

    if (
      (mr === "military" ||
        mr === "rural" ||
        mr === "both" ||
        mr === "neither") &&
      !this.profile.military_rural_confirmed
    ) {
      this.profile.military_rural = mr;
      this.profile.military_rural_confirmed = true;
      anyUpdates = true;
      console.log(`[context-manager] Stage2: military_rural=${mr}`);
    }

    if (
      results.job_tenure_type?.value &&
      !this.profile.job_tenure_type_confirmed
    ) {
      const jt = String(results.job_tenure_type.value);
      this.profile.job_tenure_type = jt;
      this.profile.job_tenure_type_confirmed = true;
      const jtLower = jt.toLowerCase();
      if (
        jtLower.includes("self-employed") ||
        jtLower.includes("independent contractor") ||
        jtLower.includes("own business")
      ) {
        this.profile.self_employed = true;
      } else if (
        jtLower.includes("w2") ||
        jtLower.includes("salary") ||
        jtLower.includes("w-2")
      ) {
        this.profile.self_employed = false;
      }
      // Pre-populate employment_years from job_tenure_type to avoid re-asking in Stage 3B.
      if (this.profile.employment_years === undefined) {
        if (
          results.employment_years?.value !== undefined &&
          results.employment_years?.value !== null
        ) {
          this.profile.employment_years = Number(
            results.employment_years.value,
          );
          console.log(
            `[context-manager] Stage2: pre-populated employment_years=${this.profile.employment_years} via LLM extraction`,
          );
        }
      }
      anyUpdates = true;
      console.log(`[context-manager] Stage2: job_tenure_type=${jt}`);
    }

    // Process numeric pending field
    if (pendingIsNumeric && field) {
      const numResult = results[field];
      if (numResult?.declined) {
        this.commitStage2Value(field, null, true);
        anyUpdates = true;
      } else if (numResult?.value !== null && numResult?.value !== undefined) {
        const rawValue = `$${(numResult.value as number).toLocaleString()}`;
        console.log(
          `[context-manager] Stage2: extracted and committing ${field}=${numResult.value} directly`,
        );
        this.commitStage2Value(field, rawValue, false);
        anyUpdates = true;
      }
    }

    // Process stage2_closing_offer (v8.7 two-path routing via LLM intent classification)
    if (field === "stage2_closing_offer") {
      const offerVal = results.stage2_closing_offer?.value;

      if (offerVal === "soft_pull") {
        // Path A: OTP gate → soft pull → prefill → Stage 2.5 Verified
        this.activeStage = "3A";
        this.currentPendingField = "contact_full_name";
        console.log(
          "[context-manager]: Path A chosen via LLM — Stage 2 closing offer accepted. Transitioning to STAGE 3A OTP gate (contact_full_name)!",
        );
        return;
      } else if (offerVal === "explain") {
        console.log(
          "[context-manager]: stage2_closing_offer explanation requested via LLM.",
        );
        (this.profile as any).last_extracted_offer_val = "explain";
        return;
      } else if (offerVal === "explore_first") {
        // Path B: Immediate Stage 2.5 in Stated-Data mode — explicit explore_first choice
        this.activeStage = "2.5";
        this.profile.affordability_mode = "stated";
        this.profile.affordability_panel_rendered = true;
        (this.profile as any).affordability_panel_closed = false;
        // Only what the borrower stated is carried into the panel. A missing price or cash amount is
        // not invented here (a made-up $70,000 down payment showed as their cash to close and could
        // trigger "over guideline" on its own); the panel starts from the program minimum instead.
        if (!this.profile.affordability_purchase_price && this.profile.target_price)
          this.profile.affordability_purchase_price = this.profile.target_price;
        if (!this.profile.affordability_down_payment && this.profile.down_payment)
          this.profile.affordability_down_payment = this.profile.down_payment;
        this.currentPendingField = "affordability_panel_active";
        console.log(
          "[context-manager]: Path B chosen via LLM — Stated-Data Mode. Transitioning directly to Stage 2.5 (Affordability Panel)!",
        );
        return;
      } else {
        // null — no clear choice extracted. Stay on stage2_closing_offer and wait for explicit response.
        console.log(
          "[context-manager]: stage2_closing_offer — no clear choice extracted (null). Waiting for explicit borrower choice.",
        );
        return;
      }
    }

    if (anyUpdates) {
      this.advanceWorkflow();
    }
  }

  private async runStage2Extraction(text: string): Promise<void> {
    const { allFields, pendingIsNumeric } = this.buildStage2ExtractionFields();

    if (allFields.length === 0) {
      this.advanceWorkflow();
      return;
    }

    const lastQuestion = this.getLastAssistantUtterance();
    const results = await extractMultipleFields(text, lastQuestion, allFields);
    this.applyStage2ExtractionResults(results, pendingIsNumeric, text);
  }
  private async handleStage2Confirmation(text: string): Promise<void> {
    const field = this.profile.pending_confirm_field!;
    const rawValue = this.profile.pending_confirm_value!;
    const lastQuestion = this.getLastAssistantUtterance();

    const { allFields, pendingIsNumeric } = this.buildStage2ExtractionFields();

    // ─── Parallel LLM Calls Execution ───
    const decisionPromise = classifyConfirmation(
      text,
      lastQuestion,
      field,
      rawValue,
    );
    const extractionPromise =
      allFields.length > 0
        ? extractMultipleFields(text, lastQuestion, allFields)
        : Promise.resolve(null);

    const [decision, extractionResults] = await Promise.all([
      decisionPromise,
      extractionPromise,
    ]);

    if (decision === "yes") {
      console.log(
        `[context-manager] Stage2: ${field} confirmed -> ${rawValue}`,
      );
      this.commitStage2Value(field, rawValue, false);
      if (extractionResults) {
        // Remove the pending field from the extraction results to prevent double-committing/overwriting
        if (field && extractionResults[field]) {
          delete extractionResults[field];
        }
        this.applyStage2ExtractionResults(extractionResults, false, text);
      }
    } else if (decision === "no") {
      console.log(
        `[context-manager] Stage2: ${field} correction incoming -> resetting pending`,
      );
      this.profile.pending_confirm_field = null;
      this.profile.pending_confirm_value = null;
      if (extractionResults) {
        this.applyStage2ExtractionResults(
          extractionResults,
          pendingIsNumeric,
          text,
        );
      }
    }
  }

  private commitStage2Value(
    field: string,
    rawValue: string | null,
    declined: boolean,
  ): void {
    this.profile.pending_confirm_field = null;
    this.profile.pending_confirm_value = null;

    const numVal = rawValue ? this.parseDollarString(rawValue) : null;

    if (field === "gross_annual_income") {
      this.profile.gross_annual_income = declined ? null : numVal;
      this.profile.gross_annual_income_confirmed = true;
    } else if (field === "monthly_debt") {
      this.profile.monthly_debt = declined ? null : numVal;
      this.profile.monthly_debt_confirmed = true;
    } else if (field === "down_payment") {
      this.profile.down_payment = declined ? null : numVal;
      this.profile.down_payment_confirmed = true;
    } else if (field === "target_price") {
      this.profile.target_price = declined || !numVal ? 350000 : numVal;
      this.profile.target_price_confirmed = true;
      const pct = this.ledger.value<{ amount?: number; percent?: number }>("purchase.down_payment")?.percent;
      if (!declined && numVal && pct !== undefined && this.profile.down_payment == null) {
        this.profile.down_payment = downPaymentFromPercent(numVal, pct);
      }
    } else if (field === "property_value") {
      this.profile.property_value =
        declined || !numVal ? (this.profile.target_price ?? 450000) : numVal;
      if (!this.profile.target_price)
        this.profile.target_price = this.profile.property_value;
      (this.profile as any).property_value_confirmed = true;
    } else if (field === "first_mortgage_balance") {
      this.profile.first_mortgage_balance =
        declined || !numVal ? 250000 : numVal;
      (this.profile as any).first_mortgage_balance_confirmed = true;
    } else if (field === "current_mortgage_rate") {
      const rawRate = rawValue
        ? parseFloat(rawValue.replace(/[^\d.]/g, ""))
        : null;
      this.profile.current_mortgage_rate =
        declined || !rawRate ? 7.0 : rawRate > 1 ? rawRate : rawRate * 100;
      (this.profile as any).current_mortgage_rate_confirmed = true;
    } else if (field === "current_mortgage_payment") {
      this.profile.current_mortgage_payment =
        declined || !numVal ? 2400 : numVal;
      (this.profile as any).current_mortgage_payment_confirmed = true;
    } else if (field === "remaining_term_years") {
      this.profile.remaining_term_years = declined || !numVal ? 25 : numVal;
      (this.profile as any).remaining_term_years_confirmed = true;
    } else if (field === "cash_out_amount") {
      this.profile.cash_out_amount = declined || !numVal ? 50000 : numVal;
      (this.profile as any).cash_out_amount_confirmed = true;
    } else if (field === "heloc_line_amount") {
      this.profile.heloc_line_amount = declined || !numVal ? 75000 : numVal;
      (this.profile as any).heloc_line_amount_confirmed = true;
    }

    this.advanceWorkflow();
  }

  private parseDollarString(s: string): number | null {
    if (!s) return null;
    const lower = s.toLowerCase().trim();
    if (/\b(none|zero|no\s+debts?|nothing|nil|n\/a)\b/i.test(lower)) {
      return 0;
    }
    const cleaned = s.replace(/[^\d.]/g, "");
    const n = parseFloat(cleaned);
    return isNaN(n) ? null : Math.round(n);
  }

  private fieldLabel(field: string): string {
    const labels: Record<string, string> = {
      gross_annual_income: "gross annual household income",
      monthly_debt: "total monthly debt payments",
      credit_range: "credit score",
      down_payment: "down payment",
      target_price: "target purchase price",
      property_value: "estimated property value",
      first_mortgage_balance: "current mortgage balance",
      current_mortgage_rate: "current interest rate",
      current_mortgage_payment: "current monthly payment",
      remaining_term_years: "remaining loan term",
      cash_out_amount: "cash out amount",
      heloc_line_amount: "HELOC credit line amount",
    };
    return labels[field] ?? field;
  }

  // ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // Workflow advancement — backend owns ALL stage/field transitions
  // ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Calculate borrower eligibility for loan products.
   */
  private calculateEligibility(): void {
    const products: string[] = [];
    const income = (this.profile.gross_annual_income ?? 0) / 12;
    const debt = this.profile.monthly_debt ?? 0;
    const propertyValue =
      this.profile.property_value ?? this.profile.target_price ?? 0;
    const downPayment = this.profile.down_payment ?? 0;

    // Estimate credit score as a number
    let creditScore = 700; // Default
    if (this.profile.credit_range) {
      const match = this.profile.credit_range.match(/\d+/);
      if (match) {
        creditScore = parseInt(match[0], 10);
      } else {
        const rating = this.profile.credit_range.toLowerCase();
        if (rating.includes("excellent")) creditScore = 750;
        else if (rating.includes("good")) creditScore = 700;
        else if (rating.includes("fair")) creditScore = 640;
        else if (rating.includes("poor")) creditScore = 580;
      }
    }

    const loanAmount = propertyValue - downPayment;
    const ltv = propertyValue > 0 ? (loanAmount / propertyValue) * 100 : 0;
    const dti = income > 0 ? (debt / income) * 100 : 0;

    // Rules engine
    // Conventional Loan: Credit Score >= 620, DTI <= 45%, LTV <= 97%
    if (creditScore >= 620 && dti <= 45 && ltv <= 97) {
      products.push(
        "Conventional Fixed Rate (Reliable, popular option with standard requirements)",
      );
    }
    // FHA Loan: Credit Score >= 580, DTI <= 50%, LTV <= 96.5%
    if (creditScore >= 580 && dti <= 50 && ltv <= 96.5) {
      products.push(
        "FHA Loan (Great for buyers with lower credit or smaller down payments)",
      );
    }
    // VA Loan: Military service indicated, DTI <= 50%
    if (
      (this.profile.military_rural === "military" ||
        this.profile.military_rural === "both") &&
      dti <= 50
    ) {
      products.push(
        "VA Loan (Zero down payment, no PMI — for eligible service members)",
      );
    }
    // USDA Loan (assume rural or fallback): Credit Score >= 640, DTI <= 41%
    if (
      (this.profile.military_rural === "rural" ||
        this.profile.military_rural === "both") &&
      creditScore >= 640 &&
      dti <= 41
    ) {
      products.push(
        "USDA Rural Home Loan (Zero down payment option for qualified properties)",
      );
    }

    if (products.length === 0) {
      products.push(
        "Specialized Assistance Programs (Custom institution-specific portfolio options)",
      );
    }

    this.profile.eligible_products = products;
  }

  /**
   * Advance workflow stage and pending objective sequentially.
   * Called ONLY after a field is confirmed (or declined). LLM never calls this.
   */
  public advanceWorkflow(): void {
    if (this.currentPendingField) {
      this.fieldAttempts[this.currentPendingField] = 0;
    }

    // Unconditionally auto-seed heloc_timeline from Stage 1 timeline as early as possible
    if (
      this.profile.timeline &&
      !this.profile.heloc_timeline_confirmed &&
      !this.profile.heloc_timeline
    ) {
      this.profile.heloc_timeline = this.profile.timeline;
      this.profile.heloc_timeline_confirmed = true;
      console.log(
        `[context-manager]: Auto-seeded heloc_timeline globally from Stage 1 timeline: "${this.profile.timeline}"`,
      );
    }

    // ── Section 0 (stage "0"): the router decides; nothing to advance here ──────────────
    if (this.activeStage === "0") {
      this.currentPendingField = "section0";
      return;
    }

    // ── Stage 1 ──────────────────────────────────────────────────────────────────────────
    if (this.activeStage === "1") {
      if (
        ailanaConfig.section0Enabled &&
        !this.profile.borrower_name_confirmed
      ) {
        // First track turn: ask the first name once (moved out of the old Q9). Declined → never asked again.
        this.currentPendingField = "borrower_name";
      } else if (!this.profile.mortgage_goal_confirmed) {
        this.currentPendingField = "mortgage_goal";
      } else if (!this.profile.occupancy_confirmed) {
        this.currentPendingField = "occupancy";
      } else if (!this.profile.existing_relationship_confirmed) {
        this.currentPendingField = "existing_relationship";
      } else if (!this.profile.timeline_confirmed) {
        this.currentPendingField = "timeline";
      } else if (
        !this.profile.co_borrower_confirmed &&
        !this.profile.Q13_answered
      ) {
        this.currentPendingField = "co_borrower";
      } else {
        this.activeStage = "2";
        this.profile.bridge_to_say = "stage1_to_stage2";
        if (this.profile.timeline && !this.profile.heloc_timeline) {
          this.profile.heloc_timeline = this.profile.timeline;
          this.profile.heloc_timeline_confirmed = true;
          console.log(
            `[context-manager]: Auto-seeded heloc_timeline from Stage 1 timeline: "${this.profile.timeline}"`,
          );
        }
        if (
          this.profile.pre_stated_income &&
          (!this.profile.gross_annual_income || this.profile.Q35_answered)
        ) {
          this.profile.gross_annual_income = this.profile.pre_stated_income;
          this.profile.gross_annual_income_confirmed = true;
          this.profile.Q35_answered = true;
        }
        if (
          this.profile.pre_stated_savings &&
          (!this.profile.down_payment || this.profile.Q38_answered)
        ) {
          this.profile.down_payment = this.profile.pre_stated_savings;
          this.profile.down_payment_confirmed = true;
          this.profile.Q38_answered = true;
        }
        if (
          this.profile.pre_stated_property_type &&
          !this.profile.property_type
        ) {
          this.profile.property_type = this.profile
            .pre_stated_property_type as any;
          this.profile.property_type_confirmed = true;
        }
        if (
          !this.profile.gross_annual_income_confirmed &&
          !this.profile.Q35_answered
        ) {
          this.currentPendingField = "gross_annual_income";
        } else if (!this.profile.monthly_debt_confirmed) {
          this.currentPendingField = "monthly_debt";
        } else if (!this.profile.credit_range_confirmed) {
          this.currentPendingField = "credit_range";
        }
        console.log(
          "[context-manager]: Transitioning to STAGE 2 Pre-Qualification Discovery!",
        );
        if (ailanaConfig.section0Enabled) {
          // No-repeat rule: start Stage 2 at the first field that is actually missing.
          this.advanceWorkflow();
        }
      }
    } else if (this.activeStage === "2") {
      const isRef =
        this.profile.transaction_type === "TT-REF" ||
        this.profile.mortgage_goal === "refinance";
      const isHel =
        this.profile.transaction_type === "TT-HEL" ||
        this.profile.mortgage_goal === "heloc";

      // ── Auto-Recovery & Desync Protection ──
      // If we have reached or confirmed the final Stage 2 question (job_tenure_type),
      // auto-resolve any earlier unconfirmed fields so the state machine advances directly to the closing offer.
      // Section 0: job tenure can be known from the very first message (e.g. retired, or "salaried 6 years"),
      // so this shortcut would skip real questions — the ledger sync keeps the profile consistent instead.
      if (
        this.profile.job_tenure_type_confirmed &&
        !ailanaConfig.section0Enabled
      ) {
        if (!this.profile.gross_annual_income_confirmed) {
          this.profile.gross_annual_income_confirmed = true;
          this.profile.gross_annual_income =
            this.profile.gross_annual_income ?? 0;
        }
        if (!this.profile.monthly_debt_confirmed) {
          this.profile.monthly_debt_confirmed = true;
          this.profile.monthly_debt = this.profile.monthly_debt ?? 0;
        }
        if (!this.profile.credit_range_confirmed) {
          this.profile.credit_range_confirmed = true;
          this.profile.credit_range = this.profile.credit_range ?? "Good";
        }
        this.profile.down_payment_confirmed = true;
        this.profile.rent_own_confirmed = true;
        this.profile.rent_own_sell_intent_confirmed = true;
        this.profile.realtor_status_confirmed = true;
        this.profile.target_price_confirmed = true;
        this.profile.property_type_confirmed = true;
        this.profile.military_rural_confirmed = true;
        this.profile.refinance_type_confirmed = true;
        this.profile.prior_refinance_confirmed = true;
        this.profile.stay_duration_years_confirmed = true;
        this.profile.heloc_prior_confirmed = true;
        this.profile.heloc_timeline_confirmed = true;
      }

      if (this.takeStage2Followup()) {
        // A situational follow-up the borrower's own story calls for (asked once, early in Stage 2).
      } else if (!this.profile.gross_annual_income_confirmed) {
        this.currentPendingField = "gross_annual_income";
      } else if (!this.profile.monthly_debt_confirmed) {
        this.currentPendingField = "monthly_debt";
      } else if (
        !this.profile.credit_range_confirmed &&
        !this.profile.prefilled_fields_confirmed?.credit_range
      ) {
        this.currentPendingField = "credit_range";
      } else if (isRef) {
        // Refinance Sequence: current_mortgage_type -> refinance_type (only if unknown) -> property_value -> first_mortgage_balance -> current_mortgage_rate -> current_mortgage_payment -> remaining_term_years -> closing_costs_preference -> [cash_out_amount] -> prior_refinance -> stay_duration_years -> job_tenure_type
        if (!this.profile.current_mortgage_type) {
          this.currentPendingField = "current_mortgage_type";
        } else if (this.profile.current_mortgage_type === "usda") {
          // USDA does not allow cash-out under any circumstance — auto set rate_term
          this.profile.refinance_type = "rate_term";
          this.profile.refinance_type_confirmed = true;
          if (
            !(this.profile as any).property_value_confirmed &&
            !this.profile.property_value
          ) {
            this.currentPendingField = "property_value";
          } else if (
            !(this.profile as any).first_mortgage_balance_confirmed &&
            !this.profile.first_mortgage_balance
          ) {
            this.currentPendingField = "first_mortgage_balance";
          } else if (
            !(this.profile as any).current_mortgage_rate_confirmed &&
            !this.profile.current_mortgage_rate
          ) {
            this.currentPendingField = "current_mortgage_rate";
          } else if (
            !(this.profile as any).current_mortgage_payment_confirmed &&
            !this.profile.current_mortgage_payment
          ) {
            this.currentPendingField = "current_mortgage_payment";
          } else if (
            !(this.profile as any).remaining_term_years_confirmed &&
            !this.profile.remaining_term_years
          ) {
            this.currentPendingField = "remaining_term_years";
          } else if (!this.profile.closing_costs_preference) {
            this.currentPendingField = "closing_costs_preference";
          } else if (
            !this.profile.prior_refinance_confirmed &&
            !this.profile.prior_refinance
          ) {
            this.currentPendingField = "prior_refinance";
          } else if (
            !this.profile.stay_duration_years_confirmed &&
            !this.profile.stay_duration_years
          ) {
            this.currentPendingField = "stay_duration_years";
          } else if (!this.profile.job_tenure_type_confirmed) {
            this.currentPendingField = "job_tenure_type";
          } else {
            this.calculateEligibility();
            this.currentPendingField = this.closingOfferOrFollowup();
            console.log(
              "[context-manager]: Transitioning to STAGE 2 Closing Transition (Refinance - USDA)!",
            );
          }
        } else if (
          this.profile.current_mortgage_type === "unknown" &&
          !this.profile.refinance_type_confirmed
        ) {
          this.currentPendingField = "refinance_type";
        } else if (
          !(this.profile as any).property_value_confirmed &&
          !this.profile.property_value
        ) {
          this.currentPendingField = "property_value";
        } else if (
          !(this.profile as any).first_mortgage_balance_confirmed &&
          !this.profile.first_mortgage_balance
        ) {
          this.currentPendingField = "first_mortgage_balance";
        } else if (
          !(this.profile as any).current_mortgage_rate_confirmed &&
          !this.profile.current_mortgage_rate
        ) {
          this.currentPendingField = "current_mortgage_rate";
        } else if (
          !(this.profile as any).current_mortgage_payment_confirmed &&
          !this.profile.current_mortgage_payment
        ) {
          this.currentPendingField = "current_mortgage_payment";
        } else if (
          !(this.profile as any).remaining_term_years_confirmed &&
          !this.profile.remaining_term_years
        ) {
          this.currentPendingField = "remaining_term_years";
        } else if (!this.profile.closing_costs_preference) {
          this.currentPendingField = "closing_costs_preference";
        } else if (
          this.profile.refinance_type === "cash_out" &&
          !(this.profile as any).cash_out_amount_confirmed &&
          !this.profile.cash_out_amount
        ) {
          this.currentPendingField = "cash_out_amount";
        } else if (
          !this.profile.prior_refinance_confirmed &&
          !this.profile.prior_refinance
        ) {
          this.currentPendingField = "prior_refinance";
        } else if (
          !this.profile.stay_duration_years_confirmed &&
          !this.profile.stay_duration_years
        ) {
          this.currentPendingField = "stay_duration_years";
        } else if (!this.profile.job_tenure_type_confirmed) {
          this.currentPendingField = "job_tenure_type";
        } else {
          this.calculateEligibility();
          this.currentPendingField = this.closingOfferOrFollowup();
          console.log(
            "[context-manager]: Transitioning to STAGE 2 Closing Transition (Refinance)!",
          );
        }
      } else if (isHel) {
        // HELOC Sequence: heloc_risk_acknowledged -> heloc_rate_comfort -> property_value -> first_mortgage_balance -> heloc_line_amount -> heloc_draw_use -> heloc_prior -> heloc_timeline -> job_tenure_type
        if (!this.profile.heloc_risk_acknowledged) {
          this.currentPendingField = "heloc_risk_acknowledged";
        } else if (!this.profile.heloc_rate_comfort) {
          this.currentPendingField = "heloc_rate_comfort";
        } else if (
          !(this.profile as any).property_value_confirmed &&
          !this.profile.property_value
        ) {
          this.currentPendingField = "property_value";
        } else if (
          !(this.profile as any).first_mortgage_balance_confirmed &&
          !this.profile.first_mortgage_balance
        ) {
          this.currentPendingField = "first_mortgage_balance";
        } else if (
          !(this.profile as any).heloc_line_amount_confirmed &&
          !this.profile.heloc_line_amount
        ) {
          this.currentPendingField = "heloc_line_amount";
        } else if (!this.profile.heloc_draw_use) {
          this.currentPendingField = "heloc_draw_use";
        } else if (
          !this.profile.heloc_prior_confirmed &&
          !this.profile.heloc_prior
        ) {
          this.currentPendingField = "heloc_prior";
        } else if (
          !this.profile.heloc_timeline_confirmed &&
          !this.profile.heloc_timeline
        ) {
          this.currentPendingField = "heloc_timeline";
        } else if (!this.profile.job_tenure_type_confirmed) {
          this.currentPendingField = "job_tenure_type";
        } else {
          this.calculateEligibility();
          this.currentPendingField = this.closingOfferOrFollowup();
          console.log(
            "[context-manager]: Transitioning to STAGE 2 Closing Transition (HELOC)!",
          );
        }
      } else {
        // Home Purchase Sequence
        if (
          !this.profile.down_payment_confirmed &&
          !this.profile.Q38_answered
        ) {
          this.currentPendingField = "down_payment";
        } else if (!this.profile.rent_own_confirmed) {
          this.currentPendingField = "rent_own";
        } else if (this.profile.rent_own === 'own' && !this.profile.rent_own_sell_intent_confirmed) {
          this.currentPendingField = "rent_own_sell_intent";
        } else if (!this.profile.realtor_status_confirmed) {
          this.currentPendingField = "realtor_status";
        } else if (!this.profile.target_price_confirmed) {
          this.currentPendingField = "target_price";
        } else if (!this.profile.property_type_confirmed || !this.profile.zip_code) {
          // Also re-enters property_type when type was pre-answered in opening but location was never collected.
          // layer3-context.ts detects the (type known, zip missing) case and asks only "What city or zip code?".
          this.currentPendingField = "property_type";
        } else if (
          !this.profile.military_rural_confirmed &&
          !this.profile.Q43_answered
        ) {
          this.currentPendingField = "military_rural";
        } else if (!this.profile.job_tenure_type_confirmed) {
          this.currentPendingField = "job_tenure_type";
        } else {
          this.calculateEligibility();
          this.currentPendingField = this.closingOfferOrFollowup();
          console.log(
            "[context-manager]: Transitioning to STAGE 2 Closing Transition (Purchase)!",
          );
        }
      }
    } else if (this.activeStage === "3") {
      if (!this.profile.program_comparison_interest_confirmed) {
        this.currentPendingField = "program_comparison_interest";
      } else if (!this.profile.financial_priority_confirmed) {
        this.currentPendingField = "financial_priority";
      } else if (!this.profile.home_horizon_confirmed) {
        this.currentPendingField = "home_horizon";
      } else {
        this.currentPendingField = "stage3_closing_offer";
        console.log(
          "[context-manager]: Transitioning to STAGE 3 Closing Transition!",
        );
      }
    } else if (this.activeStage === "3A") {
      const confirmed = this.profile.prefilled_fields_confirmed || {};
      // -- v8.8 OTP Gate: contact_full_name → contact_email → contact_mobile → contact_confirm_display → otp_verification → soft_pull_authorization → prefill walkthrough --
      if (
        !this.profile.contact_name &&
        !(
          (this.profile as any).contact_first_name &&
          (this.profile as any).contact_last_name
        )
      ) {
        this.currentPendingField = "contact_full_name";
      } else if (
        !this.profile.contact_email &&
        !(this.profile as any)._emailVoiceDeclined
      ) {
        this.currentPendingField = "contact_email";
      } else if (
        !this.profile.contact_mobile &&
        !(this.profile as any)._mobileVoiceDeclined
      ) {
        this.currentPendingField = "contact_mobile";
      } else if (!this.profile.otp_verified) {
        // If contact_confirm_display hasn't been shown/confirmed yet, show it first
        if (!(this.profile as any).contact_info_confirmed) {
          if ((this.profile as any).contact_confirm_needs_correction) {
            this.currentPendingField = "contact_confirm_correction";
          } else {
            this.currentPendingField = "contact_confirm_display";
          }
        } else {
          this.currentPendingField = "otp_verification";
        }
      } else if (
        !this.profile.soft_pull_consent ||
        this.profile.soft_pull_consent === "pending"
      ) {
        // OTP complete — now ask for formal soft pull authorization
        this.currentPendingField = "soft_pull_authorization";
        if (!this.profile.soft_pull_consent) {
          this.profile.soft_pull_consent = "pending";
        }
        // -- Post-consent: prefill walkthrough or skip to 3B --
      } else if (this.profile.soft_pull_consent === "accepted") {
        if (!confirmed.name_address) {
          this.currentPendingField = "prefill_name_address";
        } else if (!confirmed.employer) {
          this.currentPendingField = "prefill_employer";
        } else if (!confirmed.accounts) {
          this.currentPendingField = "prefill_accounts";
        } else if (!confirmed.credit_range) {
          this.currentPendingField = "prefill_credit_range";
        } else {
          // Finished prefilled walkthrough, transition to Stage 2.5 (Affordability Panel)
          this.activeStage = "2.5";
          this.profile.affordability_mode = "verified";
          this.currentPendingField = "affordability_panel_active";
          this.profile.affordability_panel_rendered = true;
          this.profile.affordability_purchase_price =
            this.profile.target_price ?? null;
          this.profile.affordability_down_payment =
            this.profile.down_payment ?? null;
          console.log(
            "[context-manager]: Prefills confirmed! Transitioning to STAGE 2.5 Verified Mode (Affordability Panel)!",
          );
        }
      } else if (this.profile.soft_pull_consent === "declined") {
        // Go to Stage 2.5 for manual scenario exploration — stated mode: no credit data behind it,
        // so "submit" offers the soft pull first (a verified code alone is not a verified panel).
        this.activeStage = "2.5";
        this.profile.affordability_mode = "stated";
        this.currentPendingField = "affordability_panel_active";
        this.profile.affordability_panel_rendered = true;
        this.profile.affordability_purchase_price =
          this.profile.target_price ?? null;
        this.profile.affordability_down_payment =
          this.profile.down_payment ?? null;
        console.log(
          "[context-manager]: Consent declined. Transitioning to STAGE 2.5 (Affordability Panel)!",
        );
      }
    } else if (this.activeStage === "3B") {
      // Auto-confirm employment_details if sub-fields were already populated
      // from Stage 2 job_tenure_type — prevents re-asking questions the borrower
      // already answered during pre-qualification.
      if (
        !this.profile.employment_confirmed &&
        this.profile.self_employed !== undefined &&
        this.profile.employment_years !== undefined
      ) {
        this.profile.employment_confirmed = true;
        if (this.profile.employment_position === undefined) {
          this.profile.employment_position =
            this.profile.job_tenure_type ?? "Previously provided";
        }
        console.log(
          "[context-manager]: employment_details auto-confirmed from Stage 2 job_tenure_type data.",
        );
      }

      if (!this.profile.marital_status_confirmed) {
        this.currentPendingField = "marital_status";
      } else if (!this.profile.dependents_confirmed) {
        this.currentPendingField = "dependents";
      } else if (!this.profile.employment_confirmed) {
        this.currentPendingField = "employment_details";
      } else if (!this.profile.checking_savings_confirmed) {
        this.currentPendingField = "checking_savings";
      } else if (!this.profile.declarations_confirmed) {
        this.currentPendingField = "declarations";
      } else if (!this.profile.ready_to_submit) {
        this.currentPendingField = "submit_confirmation";
      } else {
        // Application completed! Immediately calculate underwriting decision and transition to Stage 4
        this.activeStage = "4";
        const decision = this.runUnderwritingRules();
        this.profile.aus_status = decision;
        this.profile.aus_confirmed = true;
        this.currentPendingField = "checklist_acknowledgement";
        console.log(
          `[context-manager]: Application completed! AUS decision: ${decision}. Transitioning to STAGE 4!`,
        );
      }
    } else if (this.activeStage === "4") {
      if (!this.profile.checklist_discussed) {
        this.currentPendingField = "checklist_acknowledgement";
      } else {
        // All Stage 4 completed! Transition to Stage 5 (Escalation compliance)
        this.activeStage = "5";
        this.currentPendingField = "escalation_preference";
        console.log(
          "[context-manager]: Document checklist acknowledged! Transitioning to STAGE 5 (MLO Escalation)!",
        );
      }
    } else if (this.activeStage === "5") {
      if (isPostCallField(this.currentPendingField)) {
        // Stage 6: after a completed loan officer call, code owns this state (stage6/post-call.ts).
      } else if (!this.profile.escalation_preference) {
        this.currentPendingField = "escalation_preference";
      } else if (
        this.profile.escalation_preference === "scheduled_call" &&
        !this.profile.scheduled_call_time
      ) {
        this.currentPendingField = "scheduled_call_time";
      } else {
        this.currentPendingField = "session_closing";
        console.log(
          "[context-manager]: Stage 5 Escalation complete — transitioning to session closing.",
        );
      }
    }
  }

  getStaticInstructions(): string {
    return buildStaticInstructions(this.activeStage, this.profile);
  }

  getDynamicContext(): string {
    const context = this.buildTurnDynamicContext();
    const note = this.panelQuestionNote() ?? (this.isTransferOfferDue() ? STUCK_FIELD_OFFER_NOTE : null);
    return note ? `${context}\n\n${note}` : context;
  }

  // ── Two unanswered replies → offer a loan officer (see context/reask.ts) ──────────────

  /** The pending field has had two replies that did not answer it, and the offer was not made yet. */
  isTransferOfferDue(): boolean {
    const field = this.currentPendingField;
    if (!field || !transferOfferApplies(this.activeStage, field)) return false;
    if (this.profile.pending_confirm_field) return false; // a value is being confirmed, not asked
    if ((this.fieldAttempts[field] ?? 0) < 2) return false;
    // A question this turn is answered first; the offer waits for a turn that is not a question.
    if (this.currentUserText && isLikelyQuestion(this.currentUserText)) return false;
    const offered: string[] = (this.profile as any)._transferOffered ?? [];
    return !offered.includes(field);
  }

  /** Code is saying the offer now (appended to this reply): it stays open for the borrower's next reply. */
  markTransferOffered(): void {
    const field = this.currentPendingField;
    if (!field) return;
    const p = this.profile as any;
    p._transferOffered = [...(p._transferOffered ?? []), field];
    p._transferOfferFor = field;
    console.log(`[reask] two unanswered replies for "${field}" — offered a loan officer or to skip the question.`);
  }

  /** The last reply was the offer, and the borrower has not answered it yet. */
  isTransferOfferOpen(): boolean {
    const field = this.currentPendingField;
    return !!field && (this.profile as any)._transferOfferFor === field;
  }

  /** Whether the user turn just processed by this manager answered the offer (read once). */
  takeTransferOfferAnswered(): boolean {
    const answered = this.transferOfferAnsweredThisTurn;
    this.transferOfferAnsweredThisTurn = false;
    return answered;
  }

  /**
   * End of a user turn: a field that is still unanswered after this reply's extraction is skipped
   * (its existing decline default) when the borrower was answering the loan officer offer, or after
   * too many tries. Runs after extraction, so an answer given on that reply is never thrown away.
   */
  private settleUnansweredField(): void {
    const field = this.declineIfUnanswered;
    this.declineIfUnanswered = null;
    if (!field || this.currentPendingField !== field || this.profile.pending_confirm_field) return;
    console.log(`[reask] "${field}" still unanswered — skipping it and moving on.`);
    this.declineCurrentField();
    void this.syncToDatabase().catch(() => { /* logged by syncToDatabase */ });
  }

  /**
   * Affordability panel: when this turn is a question or a concern (e.g. the cash to close is more
   * than they have), Ailana answers it first — no "would you like to submit?" in that same reply.
   * Code decides from the turn; the prompt only explains how to answer.
   */
  private panelQuestionNote(): string | null {
    if (this.activeStage !== "2.5") return null;
    if (!this.currentUserText || !isQuestionOrCorrection(this.currentUserText)) return null;
    return "THIS TURN: the borrower asked a question or raised a concern. Answer it fully first, using what the panel shows and where it is (see the SCREEN LAYOUT REFERENCE) — never their specific numbers. Do NOT offer to submit for review in this reply. You may end by asking whether they'd like to try a change on the panel.";
  }

  private buildTurnDynamicContext(): string {
    if (ailanaConfig.section0Enabled) {
      // Stages ≥ 1: a few questions are built from what's already known (code), overriding the generic task line.
      let taskOverride: string | undefined;
      const quickCheck =
        this.activeStage !== "0" ? this.nextQuickCheck() : null;
      const hasCo =
        this.ledger.value("co_borrower.present") === true ||
        this.profile.co_borrower === "yes";
      if (
        this.activeStage !== "0" &&
        this.currentPendingField === "section0_followup" &&
        this.activeFollowup
      ) {
        taskOverride = `CURRENT TASK:\n${this.activeFollowup.ask}\nAsk only this one thing. Do NOT ask for anything in KNOWN FACTS.`;
      } else if (quickCheck) {
        // A stated fact that needs one detail (e.g. weekly hours for hourly pay) is checked first, once.
        taskOverride = `CURRENT TASK:\nBefore anything else, ask ONE quick check: ${quickCheck.label} — ${quickCheck.ask}. Ask only this; the other questions can wait.`;
      } else if (
        this.activeStage === "2" &&
        this.currentPendingField === "job_tenure_type"
      ) {
        taskOverride = `CURRENT TASK:\nCollect job_tenure_type\n\nAsk: "${this.getJobTenureQuestion()}"\nDO NOT ask for anything in KNOWN FACTS (how they are paid may already be known).`;
      } else if (
        this.activeStage === "2" &&
        this.currentPendingField === "gross_annual_income" &&
        hasCo &&
        (this.ledger.value<unknown[]>("income.borrower") ?? []).length &&
        !(this.ledger.value<unknown[]>("income.co_borrower") ?? []).length
      ) {
        // Their own income is known; only the co-borrower's is missing.
        taskOverride =
          "CURRENT TASK:\nCollect gross_annual_income\n\nTheir own income is already known (see KNOWN FACTS). Ask ONLY roughly what their co-borrower earns per year. If there is no co-borrower after all, that is fine.";
      } else if (
        this.activeStage === "2" &&
        this.currentPendingField === "military_rural" &&
        hasCo
      ) {
        taskOverride =
          'CURRENT TASK:\nCollect military_rural\n\nAsk EXACTLY this: "Now, do you or your co-borrower have any military service history — such as being on active duty, a veteran, or in the Reserve or National Guard?"\nDO NOT ASK FOR ANY OTHER FIELD.';
      }
      const handoffOrNoteTask = this.handoffTaskText() ?? this.noteTaskText();
      this.promptedNoteIds = this.pendingNotes.map((n) => n.id);
      this.promptedQuickCheck =
        quickCheck &&
        !handoffOrNoteTask &&
        taskOverride?.includes("ONE quick check")
          ? quickCheck.key
          : null;
      const extras = {
        knownFacts:
          formatKnownFacts(this.ledger) +
          (this.trackSwitchNotice
            ? `\nGOAL CHANGED: the borrower now wants a ${this.trackSwitchNotice}. Acknowledge it in one short phrase; everything else they told you still stands — do not ask it again.`
            : "") +
          (this.pendingNotes.length
            ? `\nCOMPLIANCE (this reply) — handle this FIRST, then the current task:\n${this.pendingNotes.map((n) => `- ${n.text}`).join("\n")}`
            : ""),
        ...(this.activeStage === "0"
          ? {
              section0Task:
                this.handoffTaskText() ??
                this.noteTaskText() ??
                section0TaskText(this.section0Decision, this.ledger),
            }
          : {}),
        ...(this.activeStage !== "0" &&
        (this.handoffTaskText() ?? this.noteTaskText())
          ? { taskOverride: (this.handoffTaskText() ?? this.noteTaskText())! }
          : taskOverride
            ? { taskOverride }
            : {}),
      };
      this.profile._recentAssistantQuestions = this.recentAssistantQuestions;
      (this.profile as any)._fieldAttempts = this.fieldAttempts;
      return buildDynamicContext(
        this.profile,
        this.currentPendingField,
        this.activeStage,
        this.lowConfidence,
        extras,
      );
    }
    this.profile._recentAssistantQuestions = this.recentAssistantQuestions;
    (this.profile as any)._fieldAttempts = this.fieldAttempts;
    return buildDynamicContext(
      this.profile,
      this.currentPendingField,
      this.activeStage,
      this.lowConfidence,
    );
  }

  getActiveInstructions(): string {
    return buildSessionPrompt(
      this.profile,
      this.currentPendingField,
      this.activeStage,
      this.lowConfidence,
    );
  }

  setLowConfidenceFlag(value: boolean): void {
    this.lowConfidence = value;
  }

  /** Called from MetricsCollected Ã¢â‚¬â€ real token count from OpenAI Realtime. */
  onRealtimeInputTokens(inputTokens: number): void {
    if (inputTokens > 0) {
      this.lastInputTokens = inputTokens;
      logContextBudget({
        inputTokens,
        action:
          inputTokens >= getForceCompactTokenThreshold()
            ? "over_latency_threshold"
            : "metrics",
      });
    }
  }

  getTurnCount(): number {
    return this.turnCount;
  }

  getConversationSummary(): string | null {
    return this.conversationSummary;
  }

  getLastInputTokens(): number {
    return this.lastInputTokens;
  }

  buildTextMessages(
    systemPrompt?: string,
  ): Array<{ role: string; content: string }> {
    const staticPrompt = systemPrompt ?? this.getStaticInstructions();
    const messages: Array<{ role: string; content: string }> = [
      { role: "system", content: staticPrompt },
    ];

    if (this.conversationSummary) {
      messages.push({
        role: "system",
        content: `<chat_history_summary>\n${this.conversationSummary}\n</chat_history_summary>`,
      });
    }

    const recent = this.turnLog.slice(-(ailanaConfig.keepRecentTurns * 2));
    for (const entry of recent) {
      messages.push({ role: entry.role, content: entry.text });
    }

    // Append dynamic state context at the end to anchor static prefix cache
    const dynamicContext = this.getDynamicContext();
    if (dynamicContext) {
      messages.push({
        role: "system",
        content: dynamicContext,
      });
    }

    return messages;
  }

  private shouldForceCompactByTokens(): boolean {
    return this.lastInputTokens >= getForceCompactTokenThreshold();
  }

  shouldCompact(): boolean {
    const ageMs = Date.now() - this.lastCompactAt;
    return (
      this.shouldForceCompactByTokens() ||
      this.turnCount >= ailanaConfig.compactEveryNTurns ||
      ageMs >= ailanaConfig.compactEveryMs
    );
  }

  shouldRotateSession(): boolean {
    const ageMs = Date.now() - this.lastRotationAt;
    return (
      this.turnCount >= ailanaConfig.rotateEveryNTurns ||
      ageMs >= ailanaConfig.rotateSessionMs ||
      this.lastInputTokens >= getForceCompactTokenThreshold() * 1.5
    );
  }

  estimateTokensFromChatCtx(chatCtx: llm.ChatContext): number {
    let chars = 0;
    for (const item of chatCtx.items) {
      if (item.type === "message") {
        chars += (item.textContent ?? "").length;
      }
    }
    return Math.ceil(chars / 4);
  }

  private extractSummaryFromCtx(summarized: llm.ChatContext): void {
    const summaryItem = summarized.items.find(
      (item) =>
        item.type === "message" &&
        item.role === "assistant" &&
        item.extra?.is_summary === true,
    );
    if (summaryItem && summaryItem.type === "message") {
      const raw = summaryItem.textContent ?? "";
      const match = raw.match(
        /<chat_history_summary>\s*([\s\S]*?)\s*<\/chat_history_summary>/,
      );
      this.conversationSummary = match?.[1]?.trim() ?? raw.trim();
    }
  }

  async maybeCompact(
    session: voice.AgentSession,
    agent: voice.Agent,
    isIdle?: () => boolean,
  ): Promise<boolean> {
    if (this.compacting || !this.shouldCompact()) return false;
    return this.compact(session, agent, isIdle);
  }

  async compact(
    session: voice.AgentSession,
    agent: voice.Agent,
    isIdle?: () => boolean,
  ): Promise<boolean> {
    if (this.compacting) return false;
    this.compacting = true;

    try {
      const chatCtx = session.chatCtx;
      const itemsBefore = chatCtx.items.length;
      const textTokensBefore = this.estimateTokensFromChatCtx(chatCtx);

      logContextBudget({
        inputTokens: this.lastInputTokens,
        estimatedTextTokens: textTokensBefore,
        itemCount: itemsBefore,
        action: "compact_start",
      });

      if (
        itemsBefore <= ailanaConfig.keepRecentTurns &&
        !this.shouldForceCompactByTokens()
      ) {
        this.lastCompactAt = Date.now();
        return false;
      }

      const originalItemIds = new Set(chatCtx.items.map((i) => i.id));

      const summarized = await chatCtx._summarize(this.summarizationLlm, {
        keepLastTurns: ailanaConfig.keepRecentTurns,
      });

      if (isIdle && !isIdle()) {
        console.log(
          "[context]: Agent is no longer idle after compact summarization. Aborting context update to prevent race conditions.",
        );
        return false;
      }

      const newItems = session.chatCtx.items.filter(
        (i) => !originalItemIds.has(i.id),
      );
      if (newItems.length > 0) {
        summarized.items.push(...newItems);
      }

      this.extractSummaryFromCtx(summarized);
      await agent.updateChatCtx(summarized.copy({ excludeHandoff: true }));

      const itemsAfter = summarized.items.length;
      const textTokensAfter = this.estimateTokensFromChatCtx(summarized);

      this.metrics.logCompaction(itemsBefore, itemsAfter);
      this.metrics.logContextSize(itemsAfter, textTokensAfter);
      logContextBudget({
        inputTokens: this.lastInputTokens,
        estimatedTextTokens: textTokensAfter,
        itemCount: itemsAfter,
        action: "compact_done",
      });

      this.lastCompactAt = Date.now();
      this.turnCount = 0;

      console.log(
        `[context]: Compacted ${itemsBefore}Ã¢â€ â€™${itemsAfter} items, ~${textTokensBefore}Ã¢â€ â€™${textTokensAfter} text tokens (last API input: ${this.lastInputTokens})`,
      );
      return true;
    } catch (err) {
      console.error("[context]: Compaction failed:", err);
      this.lastCompactAt = Date.now();
      this.turnCount = 0;
      return false;
    } finally {
      this.compacting = false;
    }
  }

  async maybeRotate(
    session: voice.AgentSession,
    createAgent: () => voice.Agent,
    isIdle?: () => boolean,
  ): Promise<boolean> {
    if (!this.shouldRotateSession()) return false;
    return this.rotate(session, createAgent, isIdle);
  }

  async rotate(
    session: voice.AgentSession,
    createAgent: () => voice.Agent,
    isIdle?: () => boolean,
  ): Promise<boolean> {
    try {
      const chatCtx = session.chatCtx;

      if (chatCtx.items.length > 2) {
        const originalItemIds = new Set(chatCtx.items.map((i) => i.id));
        const summarized = await chatCtx._summarize(this.summarizationLlm, {
          keepLastTurns: 4,
        });

        if (isIdle && !isIdle()) {
          console.log(
            "[context]: Agent is no longer idle after rotate summarization. Aborting context update to prevent race conditions.",
          );
          return false;
        }

        const newItems = session.chatCtx.items.filter(
          (i) => !originalItemIds.has(i.id),
        );
        if (newItems.length > 0) {
          summarized.items.push(...newItems);
        }

        this.extractSummaryFromCtx(summarized);
        const newAgent = createAgent();
        session.updateAgent(newAgent);
        if ((session as any)._chatCtx) {
          (session as any)._chatCtx.items = (
            session as any
          )._chatCtx.items.filter((item: any) => item.type !== "agent_handoff");
        }
        await newAgent.updateChatCtx(summarized.copy({ excludeHandoff: true }));
      } else {
        session.updateAgent(createAgent());
        if ((session as any)._chatCtx) {
          (session as any)._chatCtx.items = (
            session as any
          )._chatCtx.items.filter((item: any) => item.type !== "agent_handoff");
        }
      }

      this.metrics.logRotation("scheduled");
      logContextBudget({
        inputTokens: this.lastInputTokens,
        itemCount: session.chatCtx.items.length,
        action: "rotation_done",
      });

      this.lastRotationAt = Date.now();
      this.lastCompactAt = Date.now();
      this.turnCount = 0;
      this.lastInputTokens = 0;

      console.log(
        "[context]: Session rotated (static instructions, summary in chat ctx only)",
      );
      return true;
    } catch (err) {
      console.error("[context]: Session rotation failed:", err);
      this.lastRotationAt = Date.now();
      this.lastCompactAt = Date.now();
      this.turnCount = 0;
      return false;
    }
  }

  private async handleGlobalConfirmation(text: string): Promise<boolean> {
    if (
      !this.profile.pending_confirm_field ||
      this.profile.pending_confirm_value == null
    ) {
      return false;
    }
    // Only intercept if we are NOT in Stage 2 (Stage 2 handles its own confirmation flow inside runStage2Extraction)
    if (this.activeStage === "2") {
      return false;
    }

    const field = this.profile.pending_confirm_field;
    const rawValue = this.profile.pending_confirm_value;
    const lastQuestion = this.getLastAssistantUtterance();

    const decision = await classifyConfirmation(
      text,
      lastQuestion,
      field,
      rawValue,
    );
    if (decision === "yes") {
      console.log(
        `[context-manager] Global: ${field} confirmed Ã¢â€ â€™ ${rawValue}`,
      );
      this.commitGlobalValue(field, rawValue);
      this.advanceWorkflow();
      return true;
    } else if (decision === "no") {
      console.log(
        `[context-manager] Global: ${field} correction incoming Ã¢â‚¬â€ resetting pending`,
      );
      this.profile.pending_confirm_field = null;
      this.profile.pending_confirm_value = null;
      // Agent re-asks the field naturally; no extra Cerebras call needed here.
      return true;
    }
    return false;
  }

  private commitGlobalValue(field: string, rawValue: string): void {
    this.profile.pending_confirm_field = null;
    this.profile.pending_confirm_value = null;

    const isNumeric = [
      "gross_annual_income",
      "monthly_debt",
      "down_payment",
      "target_price",
    ].includes(field);
    const numVal = isNumeric ? this.parseDollarString(rawValue) : null;

    if (field === "gross_annual_income") {
      this.profile.gross_annual_income = numVal;
      this.profile.gross_annual_income_confirmed = true;
    } else if (field === "monthly_debt") {
      this.profile.monthly_debt = numVal;
      this.profile.monthly_debt_confirmed = true;
    } else if (field === "credit_range") {
      this.profile.credit_range = sanitizeCreditScore(rawValue);
      this.profile.credit_range_confirmed = true;
    } else if (field === "down_payment") {
      this.profile.down_payment = numVal;
      this.profile.down_payment_confirmed = true;
    } else if (field === "target_price") {
      this.profile.target_price = numVal;
      this.profile.target_price_confirmed = true;
    } else if (field === "mortgage_goal") {
      this.profile.mortgage_goal = rawValue;
      this.profile.mortgage_goal_confirmed = true;
    } else if (field === "occupancy") {
      this.profile.occupancy = rawValue as any;
      this.profile.occupancy_confirmed = true;
    } else if (field === "existing_relationship") {
      this.profile.existing_relationship = rawValue as any;
      this.profile.existing_relationship_confirmed = true;
    } else if (field === "timeline") {
      this.profile.timeline = rawValue;
      this.profile.timeline_confirmed = true;
    } else if (field === "co_borrower") {
      this.profile.co_borrower = rawValue as any;
      this.profile.co_borrower_confirmed = true;
    } else if (field === "rent_own") {
      this.profile.rent_own = rawValue as any;
      this.profile.rent_own_confirmed = true;
      if (rawValue === 'own_selling') this.profile.rent_own_sell_intent_confirmed = true;
    } else if (field === "rent_own_sell_intent") {
      if (rawValue === 'yes') this.profile.rent_own = 'own_selling';
      this.profile.rent_own_sell_intent_confirmed = true;
    } else if (field === "realtor_status") {
      this.profile.realtor_status = rawValue as any;
      this.profile.realtor_status_confirmed = true;
    } else if (field === "property_type") {
      this.profile.property_type = rawValue as any;
      this.profile.property_type_confirmed = true;
    } else if (field === "military_rural") {
      this.profile.military_rural = rawValue as any;
      this.profile.military_rural_confirmed = true;
    } else if (field === "job_tenure_type") {
      this.profile.job_tenure_type = rawValue;
      this.profile.job_tenure_type_confirmed = true;
    }
  }

  private async checkForGlobalCorrections(text: string): Promise<boolean> {
    if (
      this.activeStage === '3A' &&
      [
        'contact_full_name',
        'contact_name',
        'contact_email',
        'contact_mobile',
        'contact_confirm_display',
        'contact_confirm_correction',
        'otp_verification',
      ].includes(this.currentPendingField || '')
    ) {
      return false;
    }

    const lower = text.toLowerCase();
    // Keywords indicating an intentional change or correction.
    // Deliberately narrow — common words like "not" and "no" would fire on
    // nearly every denial answer and cause a spurious Cerebras call.
    const keywords = [
      "change",
      "correct",
      "instead",
      "wrong",
      "mistake",
      "actually",
      "update",
    ];
    const hasKeyword = keywords.some((k) => lower.includes(k));
    if (!hasKeyword) return false;

    // Get list of fields that are already confirmed
    const confirmedFields: string[] = [];
    if (this.profile.mortgage_goal_confirmed)
      confirmedFields.push("mortgage_goal");
    if (this.profile.occupancy_confirmed) confirmedFields.push("occupancy");
    if (this.profile.existing_relationship_confirmed)
      confirmedFields.push("existing_relationship");
    if (this.profile.timeline_confirmed) confirmedFields.push("timeline");
    if (this.profile.co_borrower_confirmed) confirmedFields.push("co_borrower");
    if (this.profile.gross_annual_income_confirmed)
      confirmedFields.push("gross_annual_income");
    if (this.profile.monthly_debt_confirmed)
      confirmedFields.push("monthly_debt");
    if (this.profile.credit_range_confirmed)
      confirmedFields.push("credit_range");
    if (this.profile.down_payment_confirmed)
      confirmedFields.push("down_payment");
    if (this.profile.rent_own_confirmed) confirmedFields.push("rent_own");
    if (this.profile.rent_own_sell_intent_confirmed) confirmedFields.push("rent_own_sell_intent");
    if (this.profile.realtor_status_confirmed)
      confirmedFields.push("realtor_status");
    if (this.profile.target_price_confirmed)
      confirmedFields.push("target_price");
    if (this.profile.property_type_confirmed)
      confirmedFields.push("property_type");
    if (this.profile.military_rural_confirmed)
      confirmedFields.push("military_rural");
    if (
      this.profile.job_tenure_type_confirmed &&
      this.currentPendingField !== "employment_details"
    )
      confirmedFields.push("job_tenure_type");

    if (confirmedFields.length === 0) return false;

    const fieldDescriptions: Record<string, string> = {
      mortgage_goal:
        "Whether they want to purchase/buy a new home, refinance, or explore equity",
      occupancy: "Primary residence, second home, or investment property",
      existing_relationship:
        "Whether they have worked with this lending institution/bank before (NOT personal relationship status like single/married)",
      timeline: "When they plan to close/purchase",
      co_borrower:
        "Whether they will have a co-borrower (spouse/partner/etc.) on the loan",
      gross_annual_income: "Gross annual income before taxes",
      monthly_debt: "Total monthly recurring debt payments",
      credit_range: "Estimated credit score range",
      down_payment: "Down payment amount",
      rent_own: "Whether they currently rent or own their home",
      rent_own_sell_intent: "Whether they plan to sell their current home as part of this purchase",
      realtor_status: "Whether they have a real estate agent/realtor",
      target_price: "Target purchase price or property value",
      property_type: "Type of property (single-family, condo, etc.)",
      military_rural:
        "Current/former military service, or buying in a rural/suburban area",
      job_tenure_type: "Job tenure and income type",
    };

    const confirmedFieldsDesc = confirmedFields
      .map((field) => `- "${field}": ${fieldDescriptions[field] ?? ""}`)
      .join("\n");

    console.log(
      `[context-manager] Global: Checking potential correction against confirmed fields: ${confirmedFields.join(", ")}`,
    );
    const lastQuestion = this.getLastAssistantUtterance();

    const res = await extractProfileField(
      text,
      lastQuestion,
      "global_correction",
      "correction of previously shared details",
      "string",
      `The currently confirmed fields are:
${confirmedFieldsDesc}

Determine if the user is correcting or changing one of these fields.
If yes, return the field name and new value separated by a colon, exactly like "field_name:new_value" (e.g., "gross_annual_income:85000" or "mortgage_goal:refinance").
If no correction/change is found, return null.`,
    );

    if (res.value && typeof res.value === "string" && res.value.includes(":")) {
      const parts = res.value.split(":");
      const field = parts[0]?.trim();
      const newVal = parts.slice(1).join(":")?.trim();
      if (field && newVal && confirmedFields.includes(field)) {
        console.log(
          `[context-manager] Global: Correction detected for ${field} to ${newVal} — committing immediately`,
        );
        this.commitGlobalValue(field, newVal);
        this.advanceWorkflow();
        return true;
      }
    }
    return false;
  }

  public declineCurrentField(): void {
    if (!this.currentPendingField) return;
    const field = this.currentPendingField;
    this.fieldAttempts[field] = 0;

    if (field === "borrower_name") {
      // Section 0: never block on the first name.
      this.profile.borrower_name_confirmed = true;
    } else if (field === "mortgage_goal" && !ailanaConfig.section0Enabled) {
      this.profile.mortgage_goal = "purchase";
      this.profile.transaction_type = "TT-PUR";
      this.profile.mortgage_goal_confirmed = true;
    } else if (field === "occupancy") {
      this.profile.occupancy = "primary";
      this.profile.occupancy_confirmed = true;
    } else if (field === "existing_relationship") {
      this.profile.existing_relationship = "no";
      this.profile.existing_relationship_confirmed = true;
    } else if (field === "timeline") {
      this.profile.timeline = "flexible";
      this.profile.timeline_confirmed = true;
    } else if (field === "co_borrower") {
      this.profile.co_borrower = "no";
      this.profile.co_borrower_confirmed = true;
    } else if (
      [
        "gross_annual_income",
        "monthly_debt",
        "credit_range",
        "refinance_type",
        "down_payment",
        "target_price",
        "rent_own",
        "rent_own_sell_intent",
        "realtor_status",
        "property_type",
        "military_rural",
        "job_tenure_type",
        "property_value",
        "first_mortgage_balance",
        "current_mortgage_rate",
        "current_mortgage_payment",
        "current_mortgage_type",
        "remaining_term_years",
        "closing_costs_preference",
        "cash_out_amount",
        "heloc_line_amount",
        "heloc_risk_acknowledged",
        "heloc_draw_use",
        "heloc_prior",
        "heloc_timeline",
      ].includes(field)
    ) {
      if (
        [
          "gross_annual_income",
          "monthly_debt",
          "down_payment",
          "target_price",
          "property_value",
          "first_mortgage_balance",
          "current_mortgage_rate",
          "current_mortgage_payment",
          "remaining_term_years",
          "cash_out_amount",
          "heloc_line_amount",
        ].includes(field)
      ) {
        this.commitStage2Value(field, null, true);
      } else {
        if (field === "credit_range") this.profile.credit_range = null;
        if (field === "refinance_type")
          this.profile.refinance_type = "rate_term";
        if (field === "current_mortgage_type")
          this.profile.current_mortgage_type = "conventional";
        if (field === "heloc_risk_acknowledged") {
          this.profile.heloc_risk_acknowledged = true;
          this.profile.heloc_draw_period_understood = true;
          this.profile.heloc_repayment_period_understood = true;
        }
        if (field === "heloc_draw_use")
          this.profile.heloc_draw_use = "home improvement";
        if (field === "heloc_prior") this.profile.heloc_prior = "no";
        if (field === "heloc_timeline")
          this.profile.heloc_timeline = "not specified";
        if (field === "rent_own") this.profile.rent_own = "rent";
        if (field === "rent_own_sell_intent") { /* rent_own stays as-is; no_sell is the default */ }
        if (field === "realtor_status") this.profile.realtor_status = "no";
        if (field === "property_type")
          this.profile.property_type = "single_family";
        if (field === "military_rural") this.profile.military_rural = "neither";
        if (field === "job_tenure_type")
          this.profile.job_tenure_type = "not specified";
        (this.profile as any)[`${field}_confirmed`] = true;
        this.advanceWorkflow();
      }
    } else if (field === "contact_full_name") {
      (this.profile as any).contact_first_name = "Valued";
      (this.profile as any).contact_first_name_confirmed = true;
      (this.profile as any).contact_last_name = "Customer";
      (this.profile as any).contact_last_name_confirmed = true;
    } else if (field === "contact_last_name") {
      (this.profile as any).contact_last_name = "Member";
      (this.profile as any).contact_last_name_confirmed = true;
      this.profile.contact_name = "Valued Member";
      this.profile.contact_name_confirmed = true;
    } else if (field === "contact_name") {
      this.profile.contact_name = "Valued Member";
      this.profile.contact_name_confirmed = true;
    } else if (field === "contact_email") {
      (this.profile as any)._emailVoiceDeclined = true;
      console.log(
        "[context-manager]: contact_email declined after 3 voice attempts — will collect on confirmation card after mobile turn.",
      );
    } else if (field === "contact_mobile") {
      (this.profile as any)._mobileVoiceDeclined = true;
      (this.profile as any)._mobileBuffer = null;
      console.log(
        "[context-manager]: contact_mobile declined after 3 voice attempts — falling back to confirmation card.",
      );
    } else if (field === "soft_pull_authorization") {
      this.profile.soft_pull_consent = "declined";
    } else if (
      field === "prefill_name_address" ||
      field === "prefill_employer" ||
      field === "prefill_accounts" ||
      field === "prefill_credit_range"
    ) {
      const confirmed = this.profile.prefilled_fields_confirmed || {};
      if (field === "prefill_name_address") confirmed.name_address = true;
      if (field === "prefill_employer") confirmed.employer = true;
      if (field === "prefill_accounts") confirmed.accounts = true;
      if (field === "prefill_credit_range") confirmed.credit_range = true;
      this.profile.prefilled_fields_confirmed = confirmed;
    } else if (this.activeStage === "3B") {
      if (field === "marital_status") this.profile.marital_status = "unmarried";
      if (field === "dependents") this.profile.dependents = 0;
      if (field === "employment_details") {
        this.profile.employment_position = "Not specified";
        this.profile.employment_years = 0;
        this.profile.self_employed = false;
        this.profile.employment_confirmed = true;
      }
      if (field === "checking_savings")
        this.profile.checking_savings_balance = 0;
      if (field === "declarations") {
        this.profile.declarations_bankruptcy = false;
        this.profile.declarations_foreclosure = false;
        this.profile.declarations_confirmed = true;
      }
      if (field === "submit_confirmation") this.profile.ready_to_submit = true;
    }

    this.advanceWorkflow();
  }
}

export function sanitizeCreditScore(
  input: string | number | null | undefined,
): string | null {
  if (input === null || input === undefined) return null;
  let str = String(input).trim();
  if (!str) return null;

  const lower = str.toLowerCase();
  if (lower.includes("excellent")) return "Excellent";
  if (lower.includes("very good") || lower.includes("great"))
    return "Very Good";
  if (lower.includes("good")) return "Good";
  if (
    lower.includes("fair") ||
    lower.includes("average") ||
    lower.includes("ok") ||
    lower.includes("okay")
  )
    return "Fair";
  if (lower.includes("poor") || lower.includes("bad") || lower.includes("low"))
    return "Poor";

  // 1. Remove lead dollar sign if present (e.g. "$710000" -> "710000", "$710" -> "710")
  str = str
    .replace(/^\$\s*/, "")
    .replace(/,/g, "")
    .replace(/\.00$/, "");

  // 2. Extract digits
  const digitsOnly = str.replace(/\D/g, "");
  if (digitsOnly.length > 0) {
    const fullVal = parseInt(digitsOnly, 10);
    // If number exceeds valid FICO range (850)
    if (fullVal > 850) {
      // Check if leading 3 digits form a valid FICO score (300 to 850)
      const lead3 = parseInt(digitsOnly.slice(0, 3), 10);
      if (lead3 >= 300 && lead3 <= 850) {
        console.log(
          `[credit-sanitizer] STT mis-transcription sanitized: "${input}" -> "${lead3}"`,
        );
        return String(lead3);
      }
    }
  }

  return str;
}

export function sanitizePropertyType(
  val: string | null | undefined,
): "single_family" | "condo" | "townhome" | "multi_family" | "other" | null {
  if (!val || typeof val !== "string") return null;
  const v = val.toLowerCase().trim();
  if (!v || v === "null" || v === "none" || v === "undefined") return null;

  if (
    v.includes("multi") ||
    v.includes("duplex") ||
    v.includes("triplex") ||
    v.includes("fourplex") ||
    v.includes("2 family") ||
    v.includes("two family") ||
    v.includes("2-family")
  ) {
    return "multi_family";
  }
  if (v.includes("condo") || v.includes("condominium")) {
    return "condo";
  }
  if (v.includes("town")) {
    return "townhome";
  }
  if (v.includes("single") || v.includes("house") || v.includes("detached")) {
    return "single_family";
  }

  // ── Universal Catch-All Safety Net ──
  // Any non-empty property type response (e.g. "co-op", "manufactured home", "cabin", "land")
  // automatically falls back to 'other' so property_type_confirmed is set to true and the workflow NEVER stalls!
  return "other";
}
