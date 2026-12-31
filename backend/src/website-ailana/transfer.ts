/**
 * Live transfer to the ConvergentAI team (plan Phase 4, architecture §7).
 *
 * Code decides every step; the LLM only asks for it (requestLiveTransfer) and says the lines the
 * tool result gives it:
 *   1. Queue for this visitor (§7.1 → WEBSITE_TRANSFER_QUEUES_JSON; Sales Queue for launch, Q1b).
 *   2. Presence: someone logged in and free on that queue (FSPBX, same check as the CTA).
 *      Nobody → offer a meeting or callback. Never mention hours or "unavailable".
 *   3. The visitor's microphone must be on (the call is by voice).
 *   4. Read-back: "Ready for me to connect you?" — dial only after a yes in a later call.
 *   5. Urgent SIP alert with the summary goes out before dialling.
 *   6. Ailana stops listening and talking; the queue is dialled into the room; David's voice plays
 *      through the card's normal audio. No person within 30 s → hang up, Ailana comes back with the
 *      fallback line. When David hangs up, Ailana comes back: "Is there anything else I can help with?"
 * Under simulation nothing is dialled (scenario userdata: david_available, transfer_answers).
 */
import { transferAnswerTimeoutSeconds, transferQueueFor } from './config.js';
import { isWebsiteSimulation, recordSim, simCallSeconds, simDavidAvailable, simTransferAnswers } from './sim-mocks.js';
import { interestLabel, type WebsiteSessionState } from './session-state.js';
import type { WebsiteAlerts } from './alerts.js';
import type { WebsiteCrm } from './crm.js';
import type { ToolArgs, ToolResult } from './booking.js';

export const TRANSFER_LINES = {
  confirm: 'Ready for me to connect you?',
  connecting: 'Connecting you now — one moment.',
  notAvailable: 'I can schedule a call with someone on our team at a time that works for you. When works best?',
  noAnswer:
    'It looks like the team is tied up at the moment. I can schedule a meeting or arrange a callback at a time that works for you — which would you prefer?',
  afterCall: 'Is there anything else I can help with?',
} as const;

export type TransferPhase = 'idle' | 'dialing' | 'connected';

/** What the live session provides; tests pass fakes. */
export interface TransferSessionHooks {
  visitorMicOn(): boolean;
  /** Resolves once Ailana has finished her current sentence (bounded wait). */
  waitForAilanaQuiet(): Promise<void>;
  /** Stop or restart Ailana listening to the visitor (the call is between the visitor and the team). */
  setAilanaListening(on: boolean): void;
  /** Speak an exact line (added to the conversation history). */
  say(text: string): void;
  /** Tell the card a live call started/ended, so it doesn't sleep or switch layout mid-call. */
  notifyCard(state: 'dialing' | 'connected' | 'ended'): void;
}

/** The phone side; the real one dials FSPBX through LiveKit SIP. */
export interface TransferDialer {
  isAvailable(queueNumber: string): Promise<boolean>;
  /** Dials the queue into the room; resolves with the SIP participant identity once the queue answers. */
  dial(roomName: string, queueNumber: string): Promise<string>;
  /** True once a person on the queue picks up within the timeout. */
  waitForPerson(queueNumber: string, timeoutSeconds: number): Promise<boolean>;
  hangUp(roomName: string, identity: string): Promise<void>;
}

const SIP_IDENTITY_PREFIX = 'sip-website-';

export function websiteSipIdentity(roomName: string): string {
  return `${SIP_IDENTITY_PREFIX}${roomName}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 90);
}

export function isWebsiteSipIdentity(identity: string | undefined): boolean {
  return !!identity && identity.startsWith(SIP_IDENTITY_PREFIX);
}

/** FSPBX + LiveKit SIP, reusing the CTA's presence/answer checks and caller ID. Loaded lazily. */
export const fspbxDialer: TransferDialer = {
  async isAvailable(queueNumber) {
    const { getStableQueueAvailability, isEslConfigured } = await import('../services/freeswitch-esl.js');
    if (!isEslConfigured()) return false;
    return (await getStableQueueAvailability(queueNumber)).available;
  },
  async dial(roomName, queueNumber) {
    const [{ SipClient }, { normalizedSipFromNumber }] = await Promise.all([
      import('livekit-server-sdk'),
      import('../utils/sipTransfer.js'),
    ]);
    const env = (name: string) => {
      const v = process.env[name];
      if (!v) throw new Error(`${name} is not set`);
      return v;
    };
    const host = env('LIVEKIT_URL').replace(/^wss:\/\//, 'https://').replace(/^ws:\/\//, 'http://');
    const sip = new SipClient(host, env('LIVEKIT_API_KEY'), env('LIVEKIT_API_SECRET'));
    const identity = websiteSipIdentity(roomName);
    const fromNumber = normalizedSipFromNumber();
    await sip.createSipParticipant(env('SIP_TRUNK_SID'), queueNumber, roomName, {
      participantIdentity: identity,
      participantName: 'ConvergentAI team',
      ...(fromNumber ? { fromNumber } : {}),
      // The queue answers the INVITE itself; whether a person picked up is checked separately
      waitUntilAnswered: true,
      ringingTimeout: 30,
      playDialtone: true,
    });
    return identity;
  },
  async waitForPerson(queueNumber, timeoutSeconds) {
    const { waitForQueueAgentAnswer } = await import('../services/freeswitch-esl.js');
    return (await waitForQueueAgentAnswer(queueNumber, timeoutSeconds)) !== null;
  },
  async hangUp(roomName, identity) {
    const { hangupMloParticipant } = await import('../utils/sipTransfer.js');
    await hangupMloParticipant(roomName, identity);
  },
};

export class WebsiteTransfer {
  phase: TransferPhase = 'idle';
  private confirmationAsked = false;
  private sipIdentity: string | null = null;
  /** Finished call/attempt (tests and shutdown wait on it). */
  callDone: Promise<void> = Promise.resolve();

  constructor(
    private readonly state: WebsiteSessionState,
    private readonly alerts: WebsiteAlerts,
    private readonly crm: WebsiteCrm,
    private readonly hooks: TransferSessionHooks,
    private readonly dialer: TransferDialer = fspbxDialer,
  ) {}

  get inCall(): boolean {
    return this.phase !== 'idle';
  }

  /** From the moment the connecting line has been spoken until the call ends: Ailana does not reply. */
  get silent(): boolean {
    return this.phase !== 'idle' && this.connectingLineSpoken;
  }
  private connectingLineSpoken = false;
  private connectingLineTaken = false;
  private replyWaiters: Array<(line: string | null) => void> = [];

  /**
   * Her reply right after the visitor said yes: the exact connecting line, given by code (once), so it is
   * spoken at once and before the phone rings — not a slower, reworded line from the model that could
   * land after the call (David's review, 28 Dec 2026).
   */
  takeConnectingLine(): string | null {
    if (this.phase !== 'dialing' || this.connectingLineSpoken || this.connectingLineTaken) return null;
    this.connectingLineTaken = true;
    return TRANSFER_LINES.connecting;
  }

  /**
   * A message that arrives during the call is answered only when the call ends, with the line Ailana
   * comes back with (the latest message gets it, earlier ones get nothing). null = say nothing.
   */
  replyAfterCall(): Promise<string | null> {
    return new Promise((resolve) => this.replyWaiters.push(resolve));
  }

  private notAvailable(reason: string): ToolResult {
    this.confirmationAsked = false;
    return {
      ok: false,
      reason,
      instruction:
        `Reply with exactly this sentence and nothing before or after it: "${TRANSFER_LINES.notAvailable}" ` +
        'Do not say whether anyone is available, and never mention hours or any system. When they give a day or time, ' +
        'book it as a meeting (findMeetingTimes, then bookMeeting — it needs their name and email). Use scheduleCallback ' +
        'only if they ask to be phoned.',
    };
  }

  async request(args: ToolArgs<{ topic: string; visitorConfirmed: boolean }>): Promise<ToolResult> {
    if (this.inCall) return { ok: false, reason: 'already_connecting', instruction: 'The call is already being connected. Say nothing more.' };

    const sim = isWebsiteSimulation();
    const queueNumber = transferQueueFor(this.state.queue) ?? (sim ? '0000' : null);
    if (!queueNumber) return this.notAvailable('no_transfer_queue');

    let available = false;
    if (sim) {
      available = simDavidAvailable();
    } else {
      try {
        available = await this.dialer.isAvailable(queueNumber);
      } catch (err) {
        console.warn('[website-transfer] Presence check failed:', (err as Error)?.message ?? err);
      }
    }
    if (!available) return this.notAvailable('team_not_available');

    if (!this.hooks.visitorMicOn()) {
      return {
        ok: false,
        reason: 'needs_microphone',
        instruction:
          'The call is by voice. Ask them to turn on their microphone with the microphone button, then call ' +
          'requestLiveTransfer again. If they would rather not, offer a meeting or a callback.',
      };
    }

    // Dial only after Ailana asked and the visitor said yes — asking to talk to someone is not the yes
    if (args.visitorConfirmed !== true || !this.confirmationAsked) {
      this.confirmationAsked = true;
      return {
        ok: false,
        reason: 'needs_confirmation',
        instruction: `Reply with exactly this question and nothing else: "${TRANSFER_LINES.confirm}" When they say yes, call requestLiveTransfer again with visitorConfirmed=true.`,
      };
    }

    this.confirmationAsked = false;
    this.phase = 'dialing';
    this.connectingLineTaken = false;
    const topic = (args.topic || interestLabel(this.state.facts.productInterest)).slice(0, 120);
    // Urgent: the team gets the summary before the phone rings
    this.alerts.emit('transfer_requested', `Topic: ${topic}.`);
    this.callDone = this.runCall(queueNumber);
    return {
      ok: true,
      instruction: `The system says the connecting line for you ("${TRANSFER_LINES.connecting}"). Say nothing else.`,
    };
  }

  private async runCall(queueNumber: string): Promise<void> {
    await this.hooks.waitForAilanaQuiet();
    this.connectingLineSpoken = true;
    this.hooks.setAilanaListening(false);
    this.hooks.notifyCard('dialing');
    console.log(`[website-transfer] Dialling queue ${queueNumber}.`);

    if (isWebsiteSimulation()) {
      const answered = simTransferAnswers();
      recordSim('transfers', { queueNumber, result: answered ? 'answered' : 'no_answer' });
      if (!answered) return this.comeBack(TRANSFER_LINES.noAnswer);
      this.markConnected();
      // The simulated call lasts a few seconds (Ailana stays silent meanwhile), then ends like a real one
      await new Promise((r) => setTimeout(r, simCallSeconds() * 1000));
      return this.callEnded();
    }

    let identity: string | null = null;
    try {
      identity = await this.dialer.dial(this.state.roomName, queueNumber);
      this.sipIdentity = identity;
      const person = await this.dialer.waitForPerson(queueNumber, transferAnswerTimeoutSeconds());
      if (!person) {
        console.log('[website-transfer] Nobody picked up in time — hanging up.');
        this.sipIdentity = null;
        await this.dialer.hangUp(this.state.roomName, identity).catch(() => undefined);
        return this.comeBack(TRANSFER_LINES.noAnswer);
      }
      this.markConnected();
    } catch (err) {
      console.warn('[website-transfer] Call failed:', (err as Error)?.message ?? err);
      this.sipIdentity = null;
      if (identity) await this.dialer.hangUp(this.state.roomName, identity).catch(() => undefined);
      return this.comeBack(TRANSFER_LINES.noAnswer);
    }
  }

  private markConnected(): void {
    this.phase = 'connected';
    this.state.transfer = { connected: true };
    this.state.outcome = 'transferred';
    this.hooks.notifyCard('connected');
    void this.crm.createOrUpdateLead(this.state);
    console.log('[website-transfer] Connected — Ailana is silent until the call ends.');
  }

  /** The team's phone leg left the room (they hung up). */
  onSipParticipantLeft(identity: string): void {
    if (this.phase === 'connected' && identity === this.sipIdentity) void this.callEnded();
  }

  private async callEnded(): Promise<void> {
    this.sipIdentity = null;
    console.log('[website-transfer] Call ended — Ailana is back.');
    return this.comeBack(TRANSFER_LINES.afterCall);
  }

  private comeBack(line: string): void {
    if (this.phase !== 'connected' && line === TRANSFER_LINES.noAnswer) this.state.transfer = { connected: false };
    this.phase = 'idle';
    this.connectingLineSpoken = false;
    this.hooks.notifyCard('ended');
    this.hooks.setAilanaListening(true);
    const waiters = this.replyWaiters.splice(0);
    const latest = waiters.pop();
    for (const w of waiters) w(null);
    if (latest) latest(line);
    else this.hooks.say(line);
  }

  /** Session closing (visitor left): drop the phone leg if it is still up. */
  async shutdown(): Promise<void> {
    for (const w of this.replyWaiters.splice(0)) w(null);
    if (this.sipIdentity) await this.dialer.hangUp(this.state.roomName, this.sipIdentity).catch(() => undefined);
    this.sipIdentity = null;
  }
}

