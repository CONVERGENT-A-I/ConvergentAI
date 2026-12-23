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

import { type JobContext, voice, llm, inference } from '@livekit/agents';
import * as silero from '@livekit/agents-plugin-silero';
import { AvatarSession } from '@livekit/agents-plugin-lemonslice';
import { BackgroundVoiceCancellation } from '@livekit/noise-cancellation-node';
import { RoomEvent, TrackKind } from '@livekit/rtc-node';
import { z } from 'zod';
import { ailanaConfig } from '../config/ailana-config.js';
import { buildWebsiteAilanaSystemPrompt, WEBSITE_AILANA_INTRO_SCRIPT } from './system-prompt.js';
import { pronunciationTransform } from './pronunciation.js';
import { routeKnowledge, classifyVisitor, type VisitorType } from './knowledge-router.js';
import {
  ContentSuggestionEngine,
  getPanelResources,
  DELIVERY_SCRIPTS,
  type ContentSuggestion,
} from './content-catalog.js';

const ts = () => new Date().toISOString().slice(11, 23);

// ── Scheduling tool ────────────────────────────────────────────────────────────
// When a visitor wants to schedule a meeting, Ailana calls this tool to get the
// booking URL and passes it back in her spoken response.
function buildSchedulingTool() {
  return llm.tool({
    description:
      'Provide the visitor with the scheduling link to book a demo or meeting with the ConvergentAI team. ' +
      'Call this when the visitor expresses interest in scheduling a demo, meeting, or call.',
    parameters: z.object({
      visitorName: z.string().optional().describe('Name of the visitor, if collected.'),
      visitorInterest: z.string().optional().describe('Brief description of what they want to discuss.'),
    }),
    execute: async (args) => {
      const visitorName = args.visitorName ?? '';
      const visitorInterest = args.visitorInterest ?? '';
      console.log(`[website-ailana] Scheduling tool called — visitor: ${visitorName || 'unknown'}, interest: ${visitorInterest || 'general'}`);
      return {
        ok: true,
        schedulingUrl: 'https://convergentai.neetocal.com/meeting-with-david-patten',
        instruction:
          'Tell the visitor they can book a time by visiting convergentai.neetocal.com, ' +
          'or by using the "Schedule a Demo" button visible on this page. ' +
          'Keep the response warm and brief — no need to spell the full URL letter by letter.',
      };
    },
  });
}

// ── Content offer tool ────────────────────────────────────────────────────────
// When Ailana detects the visitor might benefit from a resource, she can call
// this tool. The engine enforces max 3 offers/session, one per topic, and
// audience filtering. Returns the exact delivery script for Ailana to speak.
function buildContentOfferTool(engine: ContentSuggestionEngine) {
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
      return {
        ok: true,
        resourceId: suggestion.resource.id,
        resourceTitle: suggestion.resource.title,
        script: suggestion.script,
        isPlaceholder: suggestion.resource.status === 'placeholder',
        instruction: suggestion.resource.status === 'placeholder'
          ? 'This resource is currently being finalized. If the visitor wants it, let them know it will be available soon and offer to notify them when it\'s ready.'
          : 'Deliver the script naturally as part of your response.',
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
    minDuration: 500,
  },
  endpointing: {
    mode: 'dynamic' as const,
    minDelay: 100,
    maxDelay: 500,
  },
  preemptiveGeneration: {
    enabled: false,
  },
} as any;

// ── WebsiteAilanaAgent — knowledge-aware voice agent ────────────────────────

const MAX_HISTORY_TURNS = 20;

class WebsiteAilanaAgent extends voice.Agent {
  private visitorType: VisitorType = 'unknown';
  private conversationTexts: string[] = [];
  public contentEngine: ContentSuggestionEngine = new ContentSuggestionEngine();

  override async llmNode(chatCtx: any, toolCtx: any, modelSettings: any): ReturnType<typeof voice.Agent.prototype.llmNode> {
    const items: any[] = chatCtx?.items || [];

    // ── 1. Extract last user message for topic routing ──────────────────
    const lastUserMsg = [...items].reverse().find((item: any) => item.role === 'user' || item.type === 'user');
    const lastUserText = typeof lastUserMsg?.content === 'string'
      ? lastUserMsg.content
      : Array.isArray(lastUserMsg?.content)
        ? lastUserMsg.content.join(' ')
        : '';

    if (lastUserText.trim()) {
      this.conversationTexts.push(lastUserText);
      this.visitorType = classifyVisitor(this.conversationTexts.join(' '));
      (this.contentEngine as any)._visitorType = this.visitorType;

      const knowledgeContext = routeKnowledge(lastUserText, this.visitorType);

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

  // ── Agent ──────────────────────────────────────────────────────────────────
  const systemPrompt = buildWebsiteAilanaSystemPrompt();
  const schedulingTool = buildSchedulingTool();
  const contentEngine = new ContentSuggestionEngine();

  // The homepage intro video already greeted the visitor, so she starts with that line in her history
  const initialChatCtx = llm.ChatContext.empty();
  initialChatCtx.addMessage({ role: 'assistant', content: WEBSITE_AILANA_INTRO_SCRIPT });

  const agent = new WebsiteAilanaAgent({
    vad,
    instructions: systemPrompt,
    chatCtx: initialChatCtx,
    stt: sessionStt,
    llm: new inference.LLM({ model: 'google/gemma-4-31b-it' }),
    tts: sessionTts,
    tools: {
      getSchedulingLink: schedulingTool,
      offerResource: buildContentOfferTool(contentEngine),
    } as any,
    turnHandling: TURN_HANDLING,
  });
  agent.contentEngine = contentEngine;

  // Send initial panel resources to the frontend
  sendPanelResources(ctx, 'unknown');

  // ── Voice session ──────────────────────────────────────────────────────────
  const session = new voice.AgentSession({
    vad,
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
      console.log(`[website-ailana]: Agent state → ${newState}`);
    }
  });

  // ── Connect to room BEFORE starting LemonSlice (avatar needs local participant) ──
  await ctx.connect();
  console.log(`[website-ailana]: Connected to room: ${ctx.room.name}`);

  // ── LemonSlice avatar (with retry + voice-only fallback) ──────────────────
  const lsApiKey = ailanaConfig.lemonsliceApiKey;
  const lsAgentId = ailanaConfig.websiteLemonsliceAgentId;
  const hasAvatar = !!(lsApiKey && lsAgentId);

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
          inputOptions: { noiseCancellation: BackgroundVoiceCancellation(), closeOnDisconnect: false },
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
        console.error(`[website-ailana][${ts()}] Avatar attempt ${attempt} failed: ${err?.message ?? err}`);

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
      console.warn(`[website-ailana][${ts()}] Avatar failed after ${AVATAR_MAX_RETRIES} attempts — starting voice-only.`);
      await session.start({
        agent,
        room: ctx.room,
        inputOptions: { noiseCancellation: BackgroundVoiceCancellation(), closeOnDisconnect: false },
      });
    }
  } else {
    // No LemonSlice keys configured — start voice-only
    console.log(`[website-ailana]: No LemonSlice keys configured — starting voice-only session.`);
    await session.start({
      agent,
      room: ctx.room,
      inputOptions: { noiseCancellation: BackgroundVoiceCancellation(), closeOnDisconnect: false },
    });
  }

  // ── Handle typed text messages from the frontend ─────────────────────────
  ctx.room.on(RoomEvent.DataReceived, async (payload, participant, _kind, topic) => {
    try {
      if (topic !== 'lk-chat') return;
      if (participant?.identity === ctx.room.localParticipant?.identity) return;

      const str = new TextDecoder().decode(payload);
      if (str.length > 8000) return;

      const parsed = JSON.parse(str);
      const messageText = parsed.message;
      if (!messageText || typeof messageText !== 'string') return;

      console.log(`[website-ailana]: Typed message received: "${messageText}"`);
      session.generateReply({ userInput: messageText });
    } catch {
      // Non-JSON or malformed — ignore
    }
  });

  // No spoken greeting: the homepage intro video is the greeting. She waits for the visitor.
  console.log(`[website-ailana]: Session live — waiting for the visitor.`);
}
