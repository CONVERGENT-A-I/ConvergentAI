/**
 * Stage 6 Phase 1 — Human Transfer wait-time segments.
 * Source: "Ailana Stage 6 Human Transfer, Wait-Time Engagement Library.md" (draft, Dec 7, 2026).
 *
 * Code owns this sequence: the LLM never chooses or words these lines. Phase 1 speaks the
 * shared framing segments while the loan officers ring; the customer's microphone stays
 * off during the wait (listening during the wait is Phase 2, as are 6-S2a, 6-S5 and 6-S7).
 *
 * Everything here is pure (no LiveKit, no I/O) so it can be unit tested.
 */

export type Stage6SegmentId = '6-S1' | '6-S2b' | '6-S3' | '6-S4' | '6-S6';

export interface WaitSegment {
  id: Stage6SegmentId;
  text: string;
}

/**
 * Framing segments that may play again on a later transfer in the same session. The draft's
 * no-repeat rule has no exemption, but without one a second transfer would ring in silence;
 * this is an open question for David (see the Phase 1 notes in the plan).
 */
const REPEATABLE: ReadonlySet<Stage6SegmentId> = new Set<Stage6SegmentId>(['6-S1', '6-S6']);

const US_STATE_NAMES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'the District of Columbia', FL: 'Florida',
  GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri',
  MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
  VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

/** "TN" → "Tennessee"; unknown or missing → null. */
export function stateNameFor(stateCode: string | null | undefined): string | null {
  const code = String(stateCode || '').trim().toUpperCase();
  return US_STATE_NAMES[code] ?? null;
}

/** Last four digits of a phone number with at least 10 digits, else null. Never the full number. */
export function phoneLast4(raw: string | null | undefined): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-4) : null;
}

export type RecapProduct = 'purchase' | 'refinance' | 'heloc' | 'home_equity_loan';

export interface RecapInput {
  product: RecapProduct | null;
  /** City of the purchase (shopping area). Used for Purchase only. */
  city?: string | null;
  price?: number | null;
  downPayment?: number | null;
  cashOut?: boolean;
}

const money = (n: number) => `$${(Math.round(n / 1000) * 1000).toLocaleString('en-US')}`;
const cleanCity = (c: string | null | undefined) => {
  const city = String(c || '').trim();
  return /^[A-Za-z][A-Za-z .'-]{1,40}$/.test(city) ? city : null;
};

/**
 * recap_phrase, second person ("looking to buy a home in Chattanooga around $350,000 with about 10% down").
 * Built only from facts the customer stated. Never a rate, a payment or a credit score.
 * Returns null when the product is unknown — 6-S3 then plays without the recap.
 */
export function buildRecapPhrase(input: RecapInput): string | null {
  switch (input.product) {
    case 'purchase': {
      const parts = ['looking to buy a home'];
      const city = cleanCity(input.city);
      if (city) parts.push(`in ${city}`);
      const price = input.price && input.price >= 10_000 && input.price < 100_000_000 ? input.price : null;
      if (price) parts.push(`around ${money(price)}`);
      const down = input.downPayment && input.downPayment > 0 ? input.downPayment : null;
      if (down && price && down < price) {
        const pct = Math.round((down / price) * 100);
        if (pct >= 1) parts.push(`with about ${pct}% down`);
      } else if (down && !price) {
        parts.push(`with about ${money(down)} down`);
      }
      return parts.join(' ');
    }
    case 'refinance':
      return input.cashOut ? 'looking at a cash-out refinance on your current home' : 'looking to refinance your current home';
    case 'heloc':
      return 'looking at a home equity line of credit';
    case 'home_equity_loan':
      return 'looking at a home equity loan';
    default:
      return null;
  }
}

/** Map the session's transaction type / goal to a recap product. */
export function recapProductFor(transactionType: string | null | undefined, mortgageGoal: string | null | undefined): RecapProduct | null {
  const t = String(transactionType || '');
  const g = String(mortgageGoal || '').toLowerCase();
  if (t === 'TT-PUR' || g === 'purchase') return 'purchase';
  if (t === 'TT-REF' || g === 'refinance') return 'refinance';
  if (t === 'TT-HEQ') return 'home_equity_loan';
  if (t === 'TT-HEL' || g === 'heloc') return 'heloc';
  return null;
}

/** City from a "City, ST" location string (the profile's zip_code / pre_stated_location may hold one). */
export function cityFromLocation(value: string | null | undefined): string | null {
  const m = String(value || '').match(/^\s*([A-Za-z][A-Za-z .'-]+?)\s*,\s*[A-Za-z]{2}\b/);
  return m ? m[1]!.trim() : null;
}

/** State code from a "City, ST" location string. */
export function stateCodeFromLocation(value: string | null | undefined): string | null {
  const m = String(value || '').match(/,\s*([A-Za-z]{2})\b/);
  return m ? m[1]!.toUpperCase() : null;
}

// ── Segment scripts (draft wording from the Stage 6 library; do not paraphrase) ──────────────

export function s1Text(stateName: string | null): string {
  return stateName
    ? `Great, I'm connecting you with one of our licensed loan officers here in ${stateName}. I'll stay right here with you while they pick up.`
    : `Great, I'm connecting you with one of our licensed loan officers. I'll stay right here with you while they pick up.`;
}

/** Digits spaced so TTS reads "4 5 2 1", not "four thousand five hundred twenty-one". */
export function s2bText(last4: string): string {
  return `And if we get disconnected for any reason, we'll call you right back at the number ending in ${last4.split('').join(' ')}.`;
}

export function s3Text(recapPhrase: string | null): string {
  return recapPhrase
    ? `Everything we talked about, including ${recapPhrase}, goes straight to your loan officer, so you won't need to repeat yourself.`
    : `Everything we talked about goes straight to your loan officer, so you won't need to repeat yourself.`;
}

export const S4_TEXT =
  'Your loan officer will walk you through your options and answer any questions you have. Most of these conversations take about 15 to 20 minutes.';

export const S6_TEXT =
  "It looks like our loan officers are all tied up at the moment. Rather than keep you waiting, let's get a callback scheduled so you're not left on hold.";

/** First question of the existing callback flow, asked straight after 6-S6 (no "would you like a callback?"). */
export const S6_FOLLOW_UP = 'What day and time would work best for your call?';

export interface WaitSequenceInput {
  stateName: string | null;
  recapPhrase: string | null;
  /** Last four digits on file; 6-S2b plays only when set AND includeDisconnectLine is true. */
  phoneLast4?: string | null;
  /**
   * 6-S2b promises a call back after a dropped connection. Nothing in the system performs that
   * call back yet, so the line is off unless STAGE_6_DISCONNECT_CALLBACK_LINE=true.
   */
  includeDisconnectLine?: boolean;
}

/** The ordered segments for one transfer wait: 6-S1, [6-S2b], 6-S3, 6-S4 (6-S4 only plays if still ringing). */
export function buildWaitSequence(input: WaitSequenceInput): WaitSegment[] {
  const seq: WaitSegment[] = [{ id: '6-S1', text: s1Text(input.stateName) }];
  if (input.includeDisconnectLine && input.phoneLast4) seq.push({ id: '6-S2b', text: s2bText(input.phoneLast4) });
  seq.push({ id: '6-S3', text: s3Text(input.recapPhrase) });
  seq.push({ id: '6-S4', text: S4_TEXT });
  return seq;
}

/** Session-wide record of which segments have played (no-repeat rule, across transfer requests). */
export class Stage6SegmentTracker {
  private readonly used = new Set<Stage6SegmentId>();

  canUse(id: Stage6SegmentId): boolean {
    return REPEATABLE.has(id) || !this.used.has(id);
  }

  markUsed(id: Stage6SegmentId): void {
    this.used.add(id);
  }

  usedIds(): Stage6SegmentId[] {
    return [...this.used];
  }
}

/** Split a segment into sentences, so stopping waits for at most one sentence ("finish the current sentence"). */
export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.?!])\s+/).map((s) => s.trim()).filter(Boolean);
}

export interface PlayableSpeech {
  waitForPlayout(): Promise<void>;
}

/**
 * Plays wait segments one sentence at a time. stop() lets the sentence being spoken finish,
 * then ends the sequence — so a loan officer joining, or the attempt failing, never cuts
 * Ailana off mid-sentence and never leaves a stale segment queued behind the outcome.
 */
export class WaitSegmentPlayer {
  private stopped = false;
  private current: Promise<void> = Promise.resolve();
  private loop: Promise<void> = Promise.resolve();

  constructor(
    private readonly say: (text: string) => PlayableSpeech,
    private readonly onSegment: (id: Stage6SegmentId) => void = () => {},
    private readonly maxSentenceWaitMs = 12_000,
  ) {}

  start(segments: WaitSegment[], tracker: Stage6SegmentTracker): void {
    this.loop = this.play(segments, tracker);
  }

  /** Queue more segments after the ones already playing (e.g. once the loan officer queue is known). */
  append(segments: WaitSegment[], tracker: Stage6SegmentTracker): void {
    this.loop = this.loop.then(() => this.play(segments, tracker));
  }

  private play(segments: WaitSegment[], tracker: Stage6SegmentTracker): Promise<void> {
    return (async () => {
      for (const seg of segments) {
        if (this.stopped) return;
        if (!tracker.canUse(seg.id)) continue;
        tracker.markUsed(seg.id);
        this.onSegment(seg.id);
        for (const sentence of splitSentences(seg.text)) {
          if (this.stopped) return;
          this.current = this.bounded(this.say(sentence).waitForPlayout());
          await this.current;
        }
      }
    })().catch(() => undefined);
  }

  /** Stop after the current sentence; resolves once it has finished playing. */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.current;
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  /** Resolves when the whole sequence has finished or stopped (tests). */
  finished(): Promise<void> {
    return this.loop;
  }

  private bounded(p: Promise<void>): Promise<void> {
    // A speech that never reports playout (session closing) must not hold the transfer forever.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => { timer = setTimeout(resolve, this.maxSentenceWaitMs); });
    return Promise.race([p.catch(() => undefined), timeout]).finally(() => clearTimeout(timer));
  }
}
