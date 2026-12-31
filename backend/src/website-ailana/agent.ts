/**
 * Website Ailana — simplified concierge agent for convergentai.tech.
 *
 * Uses the same hardware stack as CTA Ailana (Gemma 4 / Cartesia / LemonSlice /
 * Silero / BVC / TurnDetector) but with a static ConvergentAI sales-exec system
 * prompt instead of the mortgage stage machine.
 *
 * Entry point: runWebsiteAilanaSession(ctx)
 * Called from agent.ts when ctx.room.name starts with "website-ailana-".
 */

import { ReadableStream as WebReadableStream } from 'node:stream/web';
import { type JobContext, voice, llm, inference, beta, SimulationMode } from '@livekit/agents';
import * as silero from '@livekit/agents-plugin-silero';
import { AvatarSession } from '@livekit/agents-plugin-lemonslice';
import { BackgroundVoiceCancellation } from '@livekit/noise-cancellation-node';
import { RoomEvent, TrackKind, type RemoteParticipant } from '@livekit/rtc-node';
import { z } from 'zod';
import { ailanaConfig } from '../config/ailana-config.js';
import {
  buildWebsiteAilanaSystemPrompt,
  WEBSITE_AILANA_TEXT_HOOK,
  WEBSITE_AILANA_SPOKEN_GREETING,
} from './system-prompt.js';
import { pronunciationTransform } from './pronunciation.js';
import { routeKnowledge, classifyVisitor, type VisitorType } from './knowledge-router.js';
import {
  ContentSuggestionEngine,
  getPanelResources,
  DELIVERY_SCRIPTS,
  type ContentSuggestion,
} from './content-catalog.js';
import { extractEmailFromText } from '../lib/contact-input.js';
import { WebsiteSessionState, containsSsn, scrubSensitive } from './session-state.js';
import { sanitizeBrowserContext } from './browser-context.js';
import { WebsiteAlerts } from './alerts.js';
import { websiteCrm } from './crm.js';
import { WebsiteBooking } from './booking.js';
import { WebsiteCallbacks } from './callback.js';
import { WebsiteTransfer, isWebsiteSipIdentity } from './transfer.js';
import { buildWebsiteTools } from './tools.js';
import { sendRecapIfConsented } from './recap-email.js';
import { emailResources } from './resources-email.js';
import { missingFactLabels, contactNote } from './turn-notes.js';
import { activateWebsiteSimulation, isWebsiteSimulation, simVisitorContext, registerSimSession, simNow } from './sim-mocks.js';

const ts = () => new Date().toISOString().slice(11, 23);

// ── Content offer tool ────────────────────────────────────────────────────────
// When Ailana detects the visitor might benefit from a resource, she can call
// this tool. The engine enforces max 3 offers/session, one per topic, and
// audience filtering. Returns the exact delivery script for Ailana to speak.
function buildContentOfferTool(engine: ContentSuggestionEngine, state: WebsiteSessionState) {
  return llm.tool({
    description:
      'Offer a relevant resource document to the visitor. Call this when the visitor asks about ' +
      'a topic that has a matching resource (compliance, ROI, platform overview, BranchPortal, etc.). ' +
      'The system will select the best resource and provide the exact script to deliver. ' +
      'Only call after answering the visitor\'s question first — never interrupt to offer content.',
    parameters: z.object({
      topicSummary: z.string().describe('Brief summary of what the visitor asked about.'),
      visitorMessage: z.string().describe('The visitor\'s last message or question.'),
    }),
    execute: async (args) => {
      const visitorType = (engine as any)._visitorType || 'unknown';
      const suggestion = engine.checkForSuggestion(args.visitorMessage, visitorType);
      if (!suggestion) {
        return {
          ok: false,
          reason: engine.canOffer
            ? 'No matching resource for this topic.'
            : 'Maximum content offers reached for this session.',
        };
      }
      console.log(`[website-ailana] Content offer: ${suggestion.resource.id} — ${suggestion.resource.title}`);
      if (!state.resourcesDiscussed.some((r) => r.id === suggestion.resource.id)) {
        state.resourcesDiscussed.push({
          id: suggestion.resource.id,
          title: suggestion.resource.title,
          available: suggestion.resource.status !== 'placeholder',
        });
      }
      // A placeholder is never offered as something to send — there is no file yet
      if (suggestion.resource.status === 'placeholder') {
        return {
          ok: true,
          resourceTitle: suggestion.resource.title,
          published: false,
          instruction:
            'This document is not published yet. Do not offer to send it or to notify them. If it fits, say in a few ' +
            'words that a document on this is coming soon, and keep helping with their question yourself.',
        };
      }
      return {
        ok: true,
        resourceTitle: suggestion.resource.title,
        published: true,
        script: suggestion.script,
        instruction:
          'Deliver the script naturally as part of your response. If they want it, it goes with their conversation ' +
          'summary email — if they have not agreed to that yet, ask the exact summary email line.',
      };
    },
  });
}

// ── TTS expressive config (website-concierge tone) ────────────────────────────
const EXPRESSIVE_CONFIG = ailanaConfig.expressiveMode
  ? {
      speechSteering: {
        disfluencies: false,
        nonverbalSounds: false,
      },
      ttsInstructionsAppend: `
WEBSITE CONCIERGE EXPRESSIVE DELIVERY GUIDELINES:
- Maintain a warm, confident, and approachable tone — like a knowledgeable business development executive.
- For product highlights and positive news, use subtle upbeat energy — genuinely interested, never pushy or theatrical.
- For complex or technical topics, adopt a clear and measured pace.
- NEVER use exaggerated enthusiasm, theatrical laughing, dramatic sighs, or casual disfluencies.
EMOTION CONSTRAINTS:
- Prefer: neutral, calm, content, confident, warm, engaged.
- Avoid high-energy labels: excited, amazed, surprised, triumphant, elated.
- NEVER use: flirtatious, sarcastic, ironic, disgusted, joking/comedic.
PROSODY CONSTRAINTS:
- Do NOT use "fast" or "loud" prosody markers. Only "slow" is permitted when reading back URLs, numbers, or names.
- Keep break durations brief (200ms–400ms). Never exceed 800ms.
`.trim(),
    }
  : false;

// ── LemonSlice avatar prompts (concierge variant) ────────────────────────────
const LS_AGENT_PROMPT =
  'You are Ailana, ConvergentAI\'s AI digital concierge — a confident and warm business development executive ' +
  'in her mid-30s. You represent an AI technology company for credit unions. Your manner is polished and approachable, ' +
  'never salesy or performative. Facial expression: stay composed and attentive. Rest with a calm, barely-parted mouth ' +
  'between utterances. Mouth movements are measured, not wide or exaggerated. Head movement is gentle and occasional. ' +
  'Eye contact is soft and steady — do not dart eyes around. Blink naturally. Eyebrow movement is minimal. ' +
  'Your overall demeanor is that of a trusted advisor listening carefully to what the visitor needs.';

// ── TurnHandling config (matches CTA Ailana) ─────────────────────────────────
const TURN_HANDLING = {
  turnDetection: new inference.TurnDetector(),
  interruption: {
    enabled: true,
    // Adaptive (backchannel-aware) detection needs a word-aligned STT. SDK 1.6.4 doesn't list
    // cartesia/ink-2 as one, so the SDK turns it off and uses VAD; it turns on by itself if the STT changes.
    mode: 'adaptive' as const,
    minDuration: 500,
    // While she is speaking, a one-word sound ("mhm", "okay") neither cuts her off nor starts a turn —
    // without this she restarted the same sentence after every acknowledgement. One-word answers when
    // she has finished ("yes") are unaffected.
    minWords: 2,
  },
  // Ceiling is the SDK default for this turn detector (2.5 s; a 500 ms ceiling ended turns at every short
  // pause). Floor raised from 300 to 500 ms: ink-2 transcripts were arriving after the turn had closed
  // (the SDK warns about exactly this), which split one visitor sentence into two turns.
  endpointing: {
    mode: 'dynamic' as const,
    minDelay: 500,
  },
  preemptiveGeneration: {
    enabled: false,
  },
} as any;

// ── WebsiteAilanaAgent — knowledge-aware voice agent ────────────────────────

const MAX_HISTORY_TURNS = 20;
/** Longer than the card's longest sleep timer (3 min), so the card always decides when to stop. */
const AVATAR_IDLE_TIMEOUT_S = 240;

class WebsiteAilanaAgent extends voice.Agent {
  private visitorType: VisitorType = 'unknown';
  private conversationTexts: string[] = [];
  private lastCountedUserMsg: unknown = null;
  public contentEngine: ContentSuggestionEngine = new ContentSuggestionEngine();
  public sessionState: WebsiteSessionState | null = null;
  /** During a live call with the team: resolves when the call ends with what to reply (null = nothing). */
  public liveCallReply: () => Promise<string | null> | null = () => null;
  /** A reply code gives word for word, without the model (the transfer's connecting line). */
  public fixedReply: () => string | null = () => null;

  override async llmNode(chatCtx: any, toolCtx: any, modelSettings: any): ReturnType<typeof voice.Agent.prototype.llmNode> {
    const exactly = (line: string) =>
      new WebReadableStream<string>({
        start(controller) {
          controller.enqueue(line);
          controller.close();
        },
      }) as unknown as Awaited<ReturnType<typeof voice.Agent.prototype.llmNode>>;

    const fixed = this.fixedReply();
    if (fixed) return exactly(fixed);

    // During a live call with the team Ailana stays silent, however the input arrived; the message is
    // answered when the call ends, with the line she comes back with
    const afterCall = this.liveCallReply();
    if (afterCall) {
      console.log('[website-ailana]: Message during a live call — held until the call ends.');
      const line = await afterCall;
      if (line === null) return null;
      return exactly(line);
    }
    const items: any[] = chatCtx?.items || [];

    // ── 1. Extract last user message for topic routing ──────────────────
    const lastUserMsg = [...items].reverse().find((item: any) => item.role === 'user' || item.type === 'user');
    let lastUserText: string = typeof lastUserMsg?.content === 'string'
      ? lastUserMsg.content
      : Array.isArray(lastUserMsg?.content)
        ? lastUserMsg.content.join(' ')
        : '';

    // SSN safety net: remove the number before the model, the summary or any store can see it
    if (containsSsn(lastUserText) && lastUserMsg) {
      const scrubbed = scrubSensitive(lastUserText);
      lastUserMsg.content = typeof lastUserMsg.content === 'string' ? scrubbed : [scrubbed];
      lastUserText = scrubbed;
      chatCtx.items.push(new llm.ChatMessage({
        role: 'system',
        content: 'The visitor just shared a Social Security number; it has been removed. Reply starting with exactly: "For your security, please don\'t share your Social Security number here — I never collect it, and it isn\'t needed." Do not thank them for it, acknowledge it or repeat any part of it.',
      }));
      console.log('[website-ailana]: SSN removed from the visitor message.');
    }

    if (lastUserText.trim()) {
      const userMsgKey = lastUserMsg?.id ?? lastUserText;
      if (userMsgKey !== this.lastCountedUserMsg) {
        this.lastCountedUserMsg = userMsgKey;
        this.conversationTexts.push(lastUserText);
        this.sessionState?.addVisitorLine(lastUserText);
      }
      const classified = classifyVisitor(this.conversationTexts.join(' '));
      if (this.sessionState) this.sessionState.classifiedType = classified;
      // What the visitor said about themselves (recordVisitorFacts) beats the keyword classifier
      const stated = this.sessionState?.facts.visitorType;
      this.visitorType = stated === 'credit_union' || stated === 'cuso' ? stated : classified;
      (this.contentEngine as any)._visitorType = this.visitorType;

      const knowledgeContext = routeKnowledge(lastUserText, this.visitorType, {
        userTurn: this.conversationTexts.length,
      });

      const knowledgeItem = items.find((item: any) => (item as any).id === 'website-ailana.knowledge');
      if (knowledgeItem) {
        knowledgeItem.content = [knowledgeContext];
      } else {
        chatCtx.items.unshift(new llm.ChatMessage({
          id: 'website-ailana.knowledge' as any,
          role: 'system',
          content: `KNOWLEDGE CONTEXT (use this information to answer the visitor's question):\n\n${knowledgeContext}`,
        }));
      }

      // Code tracks which facts are still empty; the model only fills them when the visitor states them
      const gaps = this.sessionState ? missingFactLabels(this.sessionState) : [];
      const gapsText = [
        gaps.length
          ? `NOT RECORDED YET: ${gaps.join(', ')}. If the visitor has stated any of these, call recordVisitorFacts with them in this turn. Never ask for them just to fill this list.`
          : '',
        this.sessionState ? contactNote(this.sessionState) : '',
      ].filter(Boolean).join('\n');
      const factsIdx = items.findIndex((item: { id?: string }) => item.id === 'website-ailana.facts');
      if (factsIdx >= 0) chatCtx.items.splice(factsIdx, 1);
      if (gapsText) chatCtx.items.unshift(new llm.ChatMessage({ id: 'website-ailana.facts', role: 'system', content: gapsText }));
    }

    // ── 2. Sliding window — keep last N turns, summarize older ──────────
    this.applyConversationWindow(chatCtx);

    return super.llmNode(chatCtx, toolCtx, modelSettings);
  }

  override async ttsNode(text: ReadableStream<string>, modelSettings: any) {
    return super.ttsNode(text.pipeThrough(pronunciationTransform()), modelSettings);
  }

  private applyConversationWindow(chatCtx: any): void {
    const items: any[] = chatCtx?.items || [];

    const systemItems: any[] = [];
    const conversationItems: any[] = [];
    for (const item of items) {
      if (item.role === 'system') {
        systemItems.push(item);
      } else {
        conversationItems.push(item);
      }
    }

    const userCount = conversationItems.filter((i: any) => i.role === 'user' || i.type === 'user').length;
    if (userCount <= MAX_HISTORY_TURNS) return;

    const keepCount = MAX_HISTORY_TURNS * 2;
    const trimmed = conversationItems.slice(0, conversationItems.length - keepCount);
    const kept = conversationItems.slice(conversationItems.length - keepCount);

    const trimmedUserTexts: string[] = [];
    for (const item of trimmed) {
      if (item.role !== 'user' && item.type !== 'user') continue;
      const text = typeof item.content === 'string'
        ? item.content
        : Array.isArray(item.content) ? item.content.join(' ') : '';
      if (text.trim()) trimmedUserTexts.push(text.trim());
    }

    const summary = trimmedUserTexts.length > 0
      ? `[Earlier in this conversation (${trimmedUserTexts.length} messages trimmed), the visitor asked about: ${trimmedUserTexts.map(t => t.slice(0, 60)).join('; ')}]`
      : '';

    const rebuilt: any[] = [...systemItems];
    if (summary) {
      rebuilt.push(new llm.ChatMessage({
        id: 'website-ailana.history-summary' as any,
        role: 'system',
        content: summary,
      }));
    }
    rebuilt.push(...kept);

    chatCtx.items = rebuilt;
  }
}

// ── Send data to the frontend card ───────────────────────────────────────────

function publishToFrontend(ctx: JobContext, message: Record<string, unknown>): void {
  try {
    ctx.room.localParticipant?.publishData(new TextEncoder().encode(JSON.stringify(message)), { reliable: true });
  } catch (err) {
    console.warn(`[website-ailana] Failed to send ${String(message.type)} to the card:`, err);
  }
}

// ── Restore an earlier conversation (the card sends it when it opens a fresh room) ──

const MAX_RESTORED_MESSAGES = 20;
const MAX_RESTORED_CHARS = 600;

async function restoreHistory(agent: voice.Agent, history: unknown[]): Promise<number> {
  const chatCtx = agent.chatCtx.copy();
  let restored = 0;
  for (const entry of history.slice(-MAX_RESTORED_MESSAGES)) {
    const { role, text } = (entry ?? {}) as { role?: unknown; text?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string' || !text.trim()) continue;
    chatCtx.addMessage({ role, content: scrubSensitive(text.trim()).slice(0, MAX_RESTORED_CHARS) });
    restored++;
  }
  await agent.updateChatCtx(chatCtx);
  return restored;
}

// ── Send panel resources to frontend ─────────────────────────────────────────

function sendPanelResources(ctx: JobContext, visitorType: VisitorType): void {
  const resources = getPanelResources(visitorType);
  const payload = JSON.stringify({
    type: 'resources_panel',
    resources: resources.map(r => ({
      id: r.id,
      title: r.title,
      description: r.description,
      format: r.format,
      status: r.status,
      url: r.url,
    })),
    visitorType,
  });
  try {
    const encoder = new TextEncoder();
    ctx.room.localParticipant?.publishData(encoder.encode(payload), { reliable: true });
    console.log(`[website-ailana] Sent ${resources.length} panel resources for ${visitorType} visitor`);
  } catch (err) {
    console.warn(`[website-ailana] Failed to send panel resources:`, err);
  }
}

// ── Main entry point ──────────────────────────────────────────────────────────

export async function runWebsiteAilanaSession(ctx: JobContext): Promise<void> {
  console.log(`[website-ailana]: ═══ Starting Website Ailana session — room: ${ctx.job.room?.name ?? ctx.room.name} ═══`);

  // ── STT / TTS ──────────────────────────────────────────────────────────────
  const sessionStt = new inference.STT({
    model: 'cartesia/ink-2',
    language: 'en',
  });

  const sessionTts = new inference.TTS({
    model: (ailanaConfig.cartesiaModel as any) || 'cartesia/sonic-3.6',
    voice: ailanaConfig.cartesiaVoiceId || 'db6b0ed5-d5d3-463d-ae85-518a07d3c2b4',
    sampleRate: 16000,
  });

  // ── VAD ────────────────────────────────────────────────────────────────────
  const vad = await silero.VAD.load({ minSpeechDuration: 250 });

  // ── Session state, simulation stand-ins, alerts, booking (plan Phases 3, 5, 6, 7) ──
  const roomName = ctx.job.room?.name ?? ctx.room.name ?? 'website-ailana-unknown';
  const simCtx = ctx.simulationContext();
  if (simCtx) activateWebsiteSimulation(simCtx);
  const textSimulation = simCtx?.simulationMode === SimulationMode.TEXT;
  const state = new WebsiteSessionState(roomName);
  if (simCtx) registerSimSession(state);
  const alerts = new WebsiteAlerts(state);
  const booking = new WebsiteBooking(state, alerts, websiteCrm);
  const callbacks = new WebsiteCallbacks(state, alerts, websiteCrm, booking);
  // Live transfer (Phase 4). The hooks use the session and room created below, only once a call starts.
  let agentState = 'initializing';
  /** Counts every time she starts speaking (event-driven: a short sentence can be over between polls). */
  let speakingStarts = 0;
  const transfer = new WebsiteTransfer(state, alerts, websiteCrm, {
    visitorMicOn: () => {
      if (isWebsiteSimulation()) return true;
      for (const p of ctx.room.remoteParticipants.values()) {
        const id = p.identity ?? '';
        if (id.startsWith('lemonslice') || id.includes('avatar') || isWebsiteSipIdentity(id)) continue;
        for (const pub of p.trackPublications.values()) {
          if (pub.kind === TrackKind.KIND_AUDIO && !pub.muted) return true;
        }
      }
      return false;
    },
    // Let her finish "Connecting you now" (bounded: never hold the call more than 10 s)
    waitForAilanaQuiet: async () => {
      const started = Date.now();
      const startsBefore = speakingStarts;
      while (Date.now() - started < 10_000) {
        const spoke = speakingStarts > startsBefore;
        if (agentState === 'listening' && (spoke || Date.now() - started > 3_000)) return;
        await new Promise((r) => setTimeout(r, 100));
      }
    },
    setAilanaListening: (on) => {
      if (!on) {
        try { session.interrupt(); } catch { /* nothing playing */ }
      }
      // A text simulation has no audio input at all; switching it back on would leave the session waiting for speech
      if (!textSimulation) session.input.setAudioEnabled(on);
      console.log(`[website-ailana]: Listening to the visitor ${on ? 'on' : 'off'} (live call).`);
    },
    say: (text) => { session.say(text, { addToChatCtx: true }); },
    notifyCard: (callState) => publishToFrontend(ctx, { type: 'live_call', state: callState }),
  });
  const websiteTools = buildWebsiteTools({ state, alerts, crm: websiteCrm, booking, callbacks, transfer });

  // ── Agent ──────────────────────────────────────────────────────────────────
  const systemPrompt = buildWebsiteAilanaSystemPrompt(simCtx ? simNow() : new Date());
  const contentEngine = new ContentSuggestionEngine();

  // The card shows the text hook next to the silent avatar, so she starts with it in her history
  const initialChatCtx = llm.ChatContext.empty();
  initialChatCtx.addMessage({ role: 'assistant', content: WEBSITE_AILANA_TEXT_HOOK });

  // Ends the session right after her goodbye (LiveKit's prebuilt end-call tool), so she doesn't sit on
  // screen listening (David's review: "no reason for her to remain visible beyond 15 seconds"). The card
  // is told first, so the closed room puts it to sleep instead of reconnecting.
  const endCall = beta.createEndCallTool({
    extraDescription:
      'Only after the visitor has said goodbye or that they are done, and nothing you asked is still waiting for an answer. ' +
      'Never during a live call with the team, and never in the same turn as a question.',
    endInstructions:
      'Say a short, warm goodbye in one sentence, with no question — for example: "Thank you for stopping by — you\'re welcome back anytime."',
    // The room goes too, so the avatar stops at once; a simulation has no card and manages its own room
    deleteRoom: !simCtx,
    onToolCalled: () => {
      state.conversationEnded = true;
      publishToFrontend(ctx, { type: 'session_end' });
      console.log('[website-ailana]: Visitor is done — ending the session after the goodbye.');
    },
  });
  const functionTools = new llm.ToolContext({
    ...websiteTools,
    offerResource: buildContentOfferTool(contentEngine, state),
  } as any).functionTools;

  const agent = new WebsiteAilanaAgent({
    vad,
    instructions: systemPrompt,
    chatCtx: initialChatCtx,
    stt: sessionStt,
    llm: new inference.LLM({ model: 'google/gemma-4-31b-it' }),
    tts: sessionTts,
    tools: [...Object.values(functionTools), endCall],
    turnHandling: TURN_HANDLING,
  });
  agent.contentEngine = contentEngine;
  agent.sessionState = state;
  agent.liveCallReply = () => (transfer.silent ? transfer.replyAfterCall() : null);
  agent.fixedReply = () => transfer.takeConnectingLine();

  // ── Voice session ──────────────────────────────────────────────────────────
  const session = new voice.AgentSession({
    vad,
    // The session needs the STT too, for the minimum-words interruption check (and adaptive mode, if enabled)
    stt: sessionStt,
    userAwayTimeout: null,
    transcriptionTimeout: 200,
    expressive: EXPRESSIVE_CONFIG,
    turnHandling: TURN_HANDLING,
  });

  session.on(voice.AgentSessionEventTypes.Error, (err: any) => {
    if (err?.message?.includes('audio_end_ms')) return;
    console.error('[website-ailana]: Session error:', err);
  });

  session.on(voice.AgentSessionEventTypes.AgentStateChanged, (ev: any) => {
    const newState = ev.newState ?? ev;
    if (typeof newState === 'string') {
      agentState = newState;
      if (newState === 'speaking') speakingStarts++;
      console.log(`[website-ailana]: Agent state → ${newState}`);
    }
  });

  // ── Connect to room BEFORE starting LemonSlice (avatar needs local participant) ──
  await ctx.connect();
  console.log(`[website-ailana]: Connected to room: ${ctx.room.name}`);
  sendPanelResources(ctx, 'unknown');

  // ── Browser context from the visitor's token (returning, pages viewed, time zone, resumed) ──
  let browserKnown = false;
  const takeBrowserContext = (metadata: string | undefined): void => {
    if (browserKnown || !metadata || !metadata.includes('website-ailana')) return;
    browserKnown = true;
    state.browser = sanitizeBrowserContext(metadata);
    // Once per visit: moving between pages starts a new session, which is not a new visitor
    if (!state.browser.resumed && !state.browser.announced) alerts.emit('new_visitor');
  };
  if (isWebsiteSimulation()) {
    browserKnown = true;
    state.browser = { ...state.browser, ...simVisitorContext() };
    alerts.emit('new_visitor');
  } else {
    for (const p of ctx.room.remoteParticipants.values()) takeBrowserContext(p.metadata);
    ctx.room.on(RoomEvent.ParticipantConnected, (p: RemoteParticipant) => takeBrowserContext(p.metadata));
  }

  /** First tap, typed message or speech. Resumed sessions were already announced. */
  const markEngaged = (by: 'voice' | 'text'): void => {
    if (state.engaged) return;
    state.engaged = true;
    state.engagedBy = by;
    if (state.outcome === 'not_engaged') state.outcome = 'engaged';
    if (state.browser.resumed || state.browser.engagedBefore) return;
    alerts.emit('conversation_started');
    const signals = state.highIntentSignals(false);
    if (signals.length) alerts.emit('high_intent', signals.join(', '));
  };

  // ── End of session: recap email (if consented), lead + anonymous session record ──
  ctx.addShutdownCallback(async () => {
    try {
      await transfer.shutdown();
      await sendRecapIfConsented(state);
      if (state.hasContact) await websiteCrm.createOrUpdateLead(state);
      await websiteCrm.recordSession(state);
      await alerts.flush();
      console.log(`[website-ailana]: Session closed — outcome ${state.outcome}.`);
    } catch (err) {
      console.warn('[website-ailana]: End-of-session work failed:', (err as Error)?.message ?? err);
    }
  });

  // ── Messages from the card (topic 'lk-chat', JSON { message, history? }) ──────
  // Registered now so nothing sent while the avatar starts is lost. Anything starting with
  // SYSTEM_ is a signal from the card, never visitor speech, and never reaches the LLM:
  //   SYSTEM_ENGAGED — visitor tapped "Speak to Ailana" → speak the greeting once
  //   SYSTEM_RESUME  — fresh room after sleep/reconnect → restore the earlier conversation
  //   SYSTEM_EMAIL_RESOURCES — resources panel "Email to me" / "Send all" ({ ids, email? })
  // Messages are handled one at a time, in the order they arrived.
  let resolveSessionStarted: () => void = () => {};
  const sessionStarted = new Promise<void>((resolve) => { resolveSessionStarted = resolve; });
  let visitorHasSpokenOrTyped = false;
  let greetingSpoken = false;
  let inbox: Promise<void> = Promise.resolve();

  session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (ev: voice.UserInputTranscribedEvent) => {
    if (ev.isFinal && typeof ev.transcript === 'string' && ev.transcript.trim()) {
      visitorHasSpokenOrTyped = true;
      markEngaged('voice');
    }
  });

  const handleCardMessage = async (messageText: string, history: unknown, extra: { ids?: unknown; email?: unknown } = {}): Promise<void> => {
    await sessionStarted;

    if (messageText.startsWith('SYSTEM_')) {
      if (messageText === 'SYSTEM_RESUME' && Array.isArray(history) && !visitorHasSpokenOrTyped) {
        greetingSpoken = true;
        visitorHasSpokenOrTyped = true;
        state.engaged = true;
        state.outcome = 'engaged';
        const restored = await restoreHistory(agent, history);
        console.log(`[website-ailana]: Restored ${restored} earlier messages from the card.`);
      } else if (messageText === 'SYSTEM_ENGAGED' && !greetingSpoken && !visitorHasSpokenOrTyped) {
        greetingSpoken = true;
        markEngaged('voice');
        console.log(`[website-ailana]: Visitor tapped Speak to Ailana — speaking the greeting.`);
        session.say(WEBSITE_AILANA_SPOKEN_GREETING, { addToChatCtx: true });
      } else if (messageText === 'SYSTEM_EMAIL_RESOURCES') {
        const result = await emailResources(state, extra.ids, extra.email);
        console.log(`[website-ailana]: Resources panel email request (${result.ids.length} item(s)) → ${result.status}.`);
        publishToFrontend(ctx, { type: 'resources_email', status: result.status, ids: result.ids });
        if (result.status === 'sent') {
          // So she knows, if the visitor mentions it (never reads the address back)
          const titles = result.ids.map((id) => state.resourcesDiscussed.find((d) => d.id === id)?.title ?? id).join(', ');
          const chatCtx = agent.chatCtx.copy();
          chatCtx.addMessage({ role: 'system', content: `From the resources panel, these were emailed to the visitor: ${titles}. If they mention it, confirm in a few words; never read the address back.` });
          await agent.updateChatCtx(chatCtx);
        }
      }
      return; // other or repeated signals are ignored
    }

    // On a live call with the team Ailana stays silent; typed text is not answered
    if (transfer.inCall) {
      console.log('[website-ailana]: Typed message during a live call — not answered.');
      return;
    }
    visitorHasSpokenOrTyped = true;
    markEngaged('text');
    // A typed email is exact (speech-to-text often garbles addresses): save it as typed
    const typedEmail = extractEmailFromText(messageText);
    if (typedEmail) state.mergeFacts({ email: typedEmail });
    console.log(`[website-ailana]: Typed message received (${messageText.length} chars${typedEmail ? ', email captured' : ''}).`);
    session.generateReply({ userInput: messageText });
  };

  ctx.room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
    if (topic !== 'lk-chat') return;
    if (participant?.identity === ctx.room.localParticipant?.identity) return;

    let messageText: unknown;
    let history: unknown;
    let extra: { ids?: unknown; email?: unknown } = {};
    try {
      const str = new TextDecoder().decode(payload);
      if (str.length > 8000) return;
      const parsed = JSON.parse(str);
      messageText = parsed.message;
      history = parsed.history;
      extra = { ids: parsed.ids, email: parsed.email };
    } catch {
      return; // Non-JSON or malformed — ignore
    }
    if (!messageText || typeof messageText !== 'string') return;

    inbox = inbox
      .then(() => handleCardMessage(messageText as string, history, extra))
      .catch((err) => console.warn('[website-ailana]: Failed to handle a card message:', err));
  });

  // The team's phone leg leaving the room = they hung up → Ailana comes back
  ctx.room.on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => {
    if (isWebsiteSipIdentity(p.identity)) transfer.onSipParticipantLeft(p.identity);
  });

  // Tell the card it can send now (it holds the Speak tap, typed text and history until then)
  publishToFrontend(ctx, { type: 'agent_ready' });

  // Text from the standard chat input is answered as usual, except during a live call with the team,
  // when Ailana stays silent (the card's own typed messages are handled above)
  const inputOptions = {
    noiseCancellation: BackgroundVoiceCancellation(),
    closeOnDisconnect: false,
    textInputCallback: (sess: voice.AgentSession, ev: { text: string }) => {
      if (transfer.inCall) {
        console.log('[website-ailana]: Chat text during a live call — not answered.');
        return;
      }
      sess.interrupt();
      sess.generateReply({ userInput: ev.text });
    },
  };

  // ── LemonSlice avatar (with retry + voice-only fallback) ──────────────────
  const lsApiKey = ailanaConfig.lemonsliceApiKey;
  const lsAgentId = ailanaConfig.websiteLemonsliceAgentId;
  // No avatar under simulation: it is an external paid service and the judge only reads the conversation
  const hasAvatar = !simCtx && !!(lsApiKey && lsAgentId);

  if (hasAvatar) {
    // Promise that resolves once LemonSlice video track is subscribed
    let resolveAvatarReady: () => void = () => {};
    const avatarReadyPromise = new Promise<void>((resolve) => {
      resolveAvatarReady = resolve;
    });

    ctx.room.on(RoomEvent.TrackSubscribed, (track: any, pub: any, participant: any) => {
      if (
        (participant?.identity?.startsWith('lemonslice') || participant?.identity?.includes('avatar')) &&
        pub.kind === TrackKind.KIND_VIDEO
      ) {
        console.log(`[website-ailana]: LemonSlice video track subscribed.`);
        resolveAvatarReady();
      }
    });

    const AVATAR_MAX_RETRIES = 3;
    const AVATAR_BACKOFF_BASE_MS = 800;
    let avatarConnected = false;

    for (let attempt = 1; attempt <= AVATAR_MAX_RETRIES; attempt++) {
      console.log(`[website-ailana][${ts()}] Avatar attempt ${attempt}/${AVATAR_MAX_RETRIES}...`);
      try {
        const avatarSession = new AvatarSession({
          agentId: lsAgentId,
          apiKey: lsApiKey,
          agentPrompt: LS_AGENT_PROMPT,
          // The avatar sits silent next to the text hook until the visitor engages. The card's
          // sleep timers (2 min unengaged, 3 min quiet) close the room for cost; the default
          // 60 s idle timeout would drop the video before they fire.
          idleTimeout: AVATAR_IDLE_TIMEOUT_S,
          extraPayload: {
            agent_idle_prompt: LS_AGENT_PROMPT,
            model: 'flash',
          },
        });

        await avatarSession.start(session, ctx.room);
        console.log(`[website-ailana][${ts()}] LemonSlice started successfully (attempt ${attempt}).`);

        // Save DataStreamAudioOutput set by LemonSlice, then start session
        const dataStreamAudio = session.output.audio;
        if (session.output) (session.output as any).audio = undefined;

        await session.start({
          agent,
          room: ctx.room,
          inputOptions,
        });

        const roomAudioOutput = session.output?.audio;
        if (dataStreamAudio && session.output) {
          session.output.audio = dataStreamAudio;
        }

        // Fall back to room audio if LemonSlice disconnects mid-conversation
        ctx.room.on(RoomEvent.ParticipantDisconnected, (p: any) => {
          if (p.identity?.startsWith('lemonslice') || p.identity?.includes('avatar')) {
            console.warn(`[website-ailana][${ts()}] LemonSlice participant disconnected — routing audio to room fallback.`);
            if (roomAudioOutput && session.output) {
              session.output.audio = roomAudioOutput;
            }
          }
        });

        avatarConnected = true;
        break;
      } catch (err: any) {
        const statusCode = err?.statusCode ?? err?.status ?? err?.code;
        const isCapacityError = statusCode === 429 || statusCode === 503;
        // The avatar service's own reason (status + its error text; no keys in it), so a refusal can be told
        // apart from an outage — the generic "Server returned an error" hid it
        const reason = err?.body?.error ? String(err.body.error).replace(/\s+/g, ' ').slice(0, 300) : '';
        console.error(
          `[website-ailana][${ts()}] Avatar attempt ${attempt} failed: ${err?.message ?? err}` +
            (typeof statusCode === 'number' && statusCode > 0 ? ` (HTTP ${statusCode})` : '') +
            (reason ? ` — ${reason}` : ''),
        );
        // A refusal (bad key, no credit, bad agent id…) won't change on retry; go straight to voice-only
        if (err?.retryable === false) {
          console.warn(`[website-ailana][${ts()}] The avatar service refused the request — not retrying.`);
          break;
        }

        if (isCapacityError) {
          console.warn(`[website-ailana][${ts()}] Capacity error — will fall back to voice-only after retries.`);
        }

        if (attempt < AVATAR_MAX_RETRIES) {
          const backoff = AVATAR_BACKOFF_BASE_MS * Math.pow(2, attempt - 1);
          console.log(`[website-ailana][${ts()}] Waiting ${backoff}ms before retry ${attempt + 1}...`);
          await new Promise((r) => setTimeout(r, backoff));
        }
      }
    }

    if (!avatarConnected) {
      // Voice-only fallback
      console.warn(`[website-ailana][${ts()}] No avatar video — starting voice-only.`);
      await session.start({
        agent,
        room: ctx.room,
        inputOptions,
      });
    }
  } else {
    // No LemonSlice keys configured — start voice-only
    console.log(`[website-ailana]: No LemonSlice keys configured — starting voice-only session.`);
    await session.start({
      agent,
      room: ctx.room,
      inputOptions,
    });
  }

  resolveSessionStarted();

  // No greeting yet: she stays silent next to the text hook until the visitor taps
  // "Speak to Ailana" (SYSTEM_ENGAGED) or types.
  console.log(`[website-ailana]: Session live — waiting for the visitor.`);

  // An audio simulation is a visitor who tapped "Speak to Ailana" (a text one typed first): send the
  // card's own tap signal, so she opens with the greeting exactly as on the website
  if (simCtx && simCtx.simulationMode === SimulationMode.AUDIO) void handleCardMessage('SYSTEM_ENGAGED', null);
}
