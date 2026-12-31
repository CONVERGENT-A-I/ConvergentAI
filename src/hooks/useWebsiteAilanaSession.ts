"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import {
  Room,
  RoomEvent,
  Track,
  RemoteTrackPublication,
  type RemoteTrack,
  type Participant,
} from "livekit-client";
import {
  trackAilanaEvent,
  setAnalyticsSessionId,
} from "@/lib/website-ailana-analytics";
import {
  getVisitContext,
  markVisitAnnounced,
  markVisitEngaged,
  saveConversation,
  loadConversation,
} from "@/lib/website-visit";

export type SessionStatus =
  | "idle"
  | "connecting"
  | "waiting-for-agent"
  | "ready"
  | "error"
  /** The room closed without us asking (network drop, agent gone). */
  | "disconnected"
  /** We closed the room on purpose (sleep timer). */
  | "sleeping";

/** Why the mic couldn't turn on: the visitor blocked it, or there's no usable mic. */
export type MicError = "denied" | "unavailable";

export interface PanelResource {
  id: string;
  title: string;
  description: string;
  format: string;
  status: "available" | "placeholder";
  url: string;
}

/** Where an "Email to me" request from the resources panel stands (the backend sends the email). */
export type ResourceEmailStatus = "idle" | "sending" | "sent" | "needs_email" | "failed";

export interface ResourceEmailState {
  status: ResourceEmailStatus;
  /** Resources in the current request. */
  ids: string[];
  /** Every resource emailed so far in this visit. */
  sentIds: string[];
}

/** What was said, kept so a fresh session after sleep/reconnect can continue. Not displayed. */
interface SpokenLine {
  id: string;
  role: "user" | "assistant";
  text: string;
  final: boolean;
}

interface WebsiteAilanaSession {
  status: SessionStatus;
  error: string | null;
  retryCount: number;
  /** The agent has joined and is listening for the card's messages. */
  agentReady: boolean;
  isMicEnabled: boolean;
  micError: MicError | null;
  isSpeakerMuted: boolean;
  /** False when the browser blocked audio playback and needs another tap. */
  canPlayAudio: boolean;
  captionText: string;
  isSpeaking: boolean;
  hasVideoTrack: boolean;
  panelResources: PanelResource[];
  resourceEmail: ResourceEmailState;
  /** Email published resources; `email` is the address typed in the panel when none is on file. */
  emailResources: (ids: string[], email?: string) => void;
  /** The visitor has said or typed something in this or an earlier session. */
  hasConversation: boolean;
  /** Time of the visitor's or Ailana's last activity, for the sleep timers. */
  lastActivityAt: number;
  /** The visitor is on a live call with the team (Ailana is silent; the card must not sleep). */
  inLiveCall: boolean;
  /** Ailana said goodbye and is ending the session (time she said so); the card goes to sleep. */
  endedByAilana: number | null;
  connect: () => Promise<void>;
  retry: () => void;
  disconnect: () => void;
  /** Close the room to save cost. */
  sleep: () => void;
  /** Open a fresh room and hand the new agent what was said so far. */
  restart: () => void;
  /** "Speak to Ailana": unlock audio, turn the mic on, ask for the greeting. */
  engage: () => void;
  toggleMic: () => Promise<void>;
  toggleSpeaker: () => void;
  unlockAudio: () => void;
  sendTextMessage: (text: string) => void;
  setAvatarVideoRef: (el: HTMLVideoElement | null) => void;
  setAvatarBackdropRef: (el: HTMLVideoElement | null) => void;
}

const MAX_AUTO_RETRIES = 2;
/** Ailana's voice can arrive on more than one audio track (agent + avatar). */
const PRIMED_AUDIO_ELEMENTS = 2;
const RETRY_DELAYS = [2000, 5000, 10000];
const MAX_RESUME_LINES = 20;
const MAX_RESUME_CHARS = 6500;

function getBackendUrl() {
  // Same as CTA Ailana: call the backend directly. On AWS the frontend and backend run in
  // separate containers, so the same-origin proxy (which forwards to localhost:3001) can't reach it.
  // With no backend URL configured, fall back to the same-origin proxy route.
  return (
    process.env.NEXT_PUBLIC_BACKEND_URL ||
    (process.env.NODE_ENV === "development" ? "http://localhost:3001" : "")
  );
}

const newRoomName = () => `website-ailana-${Math.random().toString(36).slice(2, 11)}`;

const LK_CHAT_TOPIC = "lk-chat";
const TRANSCRIPTION_TOPIC = "lk.transcription";

// Expressive markup the agent's text can carry, e.g. <expr type="expression" label="content"/>
const stripMarkup = (text: string) => text.replace(/<[^>]*>/g, "").replace(/\s{2,}/g, " ");

export function useWebsiteAilanaSession(): WebsiteAilanaSession {
  const [status, setStatus] = useState<SessionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [agentReady, setAgentReady] = useState(false);
  const [isMicEnabled, setIsMicEnabled] = useState(false);
  const [micError, setMicError] = useState<MicError | null>(null);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [canPlayAudio, setCanPlayAudio] = useState(true);
  const [captionText, setCaptionText] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [panelResources, setPanelResources] = useState<PanelResource[]>([]);
  const [resourceEmail, setResourceEmail] = useState<ResourceEmailState>({ status: "idle", ids: [], sentIds: [] });
  const [hasVideoTrack, setHasVideoTrack] = useState(false);
  const [hasConversation, setHasConversation] = useState(false);
  const [lastActivityAt, setLastActivityAt] = useState(() => Date.now());
  const [inLiveCall, setInLiveCall] = useState(false);
  const [endedByAilana, setEndedByAilana] = useState<number | null>(null);

  const roomRef = useRef<Room | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const backdropElRef = useRef<HTMLVideoElement | null>(null);
  const audioElsRef = useRef<HTMLAudioElement[]>([]);
  // Audio elements from an earlier room. Browsers (Safari especially) let an element that already
  // played after a tap keep playing, so a fresh room after sleep/reconnect reuses them instead of
  // new elements that would be blocked until another tap.
  const audioPoolRef = useRef<HTMLAudioElement[]>([]);
  const primeCtxRef = useRef<AudioContext | null>(null);
  // Ailana's audio is held until the visitor taps or sends (the browser would block it anyway)
  const pendingAudioRef = useRef<RemoteTrack[]>([]);
  const audioUnlockedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const participantIdRef = useRef<string>(`web_${Math.random().toString(36).slice(2, 9)}`);
  const roomNameRef = useRef<string>(newRoomName());
  const connectingRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentionalCloseRef = useRef(false);
  const lineSeqRef = useRef(0);
  const linesRef = useRef<SpokenLine[]>([]);
  // Messages for the agent wait here until it says it is listening
  const agentReadyRef = useRef(false);
  const outboxRef = useRef<object[]>([]);
  const resumeHistoryRef = useRef<{ role: "user" | "assistant"; text: string }[] | null>(null);
  // Turn the mic on as soon as the room allows (Speak tapped before/while connecting)
  const micWantedRef = useRef(false);

  useEffect(() => {
    setAnalyticsSessionId(roomNameRef.current);
  }, []);

  // A conversation from earlier in this tab (another page, a goodbye, sleep): the first session picks it up
  useEffect(() => {
    const stored = loadConversation();
    if (!stored.length || linesRef.current.length) return;
    linesRef.current = stored.map((l) => ({ id: `stored-${++lineSeqRef.current}`, role: l.role, text: l.text, final: true }));
    resumeHistoryRef.current = stored;
    setHasConversation(true);
  }, []);

  const touch = useCallback(() => setLastActivityAt(Date.now()), []);

  const setAvatarVideoRef = useCallback((el: HTMLVideoElement | null) => {
    videoElRef.current = el;
  }, []);

  const setAvatarBackdropRef = useCallback((el: HTMLVideoElement | null) => {
    backdropElRef.current = el;
  }, []);

  // ── Audio ──────────────────────────────────────────────────────────────────
  const playAudioTrack = useCallback((track: RemoteTrack) => {
    const audioEl = audioPoolRef.current.pop() ?? document.createElement("audio");
    audioEl.autoplay = true;
    audioEl.muted = speakerMutedRef.current;
    track.attach(audioEl);
    audioElsRef.current.push(audioEl);
  }, []);

  /**
   * Inside a tap, start a couple of silent audio elements so tracks that arrive later (a room
   * that is still connecting) can play without another tap. One shared AudioContext per page.
   */
  const primeAudioElements = useCallback(() => {
    if (audioPoolRef.current.length + audioElsRef.current.length >= PRIMED_AUDIO_ELEMENTS) return;
    try {
      const AudioCtx =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      primeCtxRef.current ??= new AudioCtx();
      void primeCtxRef.current.resume().catch(() => {});
      while (audioPoolRef.current.length + audioElsRef.current.length < PRIMED_AUDIO_ELEMENTS) {
        const el = document.createElement("audio");
        el.autoplay = true;
        el.srcObject = primeCtxRef.current.createMediaStreamDestination().stream;
        el.play().catch(() => {});
        audioPoolRef.current.push(el);
      }
    } catch {
      // Not supported: the "Tap for sound" button still covers it
    }
  }, []);

  const unlockAudio = useCallback(() => {
    audioUnlockedRef.current = true;
    primeAudioElements();
    const pending = pendingAudioRef.current;
    pendingAudioRef.current = [];
    pending.forEach(playAudioTrack);
    roomRef.current?.startAudio().catch(() => {});
    audioElsRef.current.forEach((el) => {
      el.muted = speakerMutedRef.current;
      el.play().catch(() => {});
    });
  }, [playAudioTrack, primeAudioElements]);

  const attachTrack = useCallback(
    (publication: RemoteTrackPublication) => {
      const track = publication.track;
      if (!track) return;

      if (publication.kind === Track.Kind.Video) {
        const videoEl = videoElRef.current;
        if (videoEl) {
          track.attach(videoEl);
          setHasVideoTrack(true);
        }
        if (backdropElRef.current) {
          track.attach(backdropElRef.current);
        }
      }

      if (publication.kind === Track.Kind.Audio) {
        if (!audioUnlockedRef.current) {
          pendingAudioRef.current.push(track);
          return;
        }
        playAudioTrack(track);
      }
    },
    [playAudioTrack]
  );

  // ── Microphone ─────────────────────────────────────────────────────────────
  const setMic = useCallback(async (enabling: boolean) => {
    const room = roomRef.current;
    if (!room || room.state !== "connected") return;
    try {
      await room.localParticipant.setMicrophoneEnabled(enabling, {
        noiseSuppression: false,
        echoCancellation: true,
        autoGainControl: true,
      });
      setIsMicEnabled(enabling);
      setMicError(null);
      trackAilanaEvent("mic_toggled", { enabled: enabling });
    } catch (e) {
      console.warn("[WebsiteAilana] Failed to toggle microphone:", e);
      const name = e instanceof Error ? e.name : "";
      const reason: MicError =
        name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable";
      setMicError(reason);
      trackAilanaEvent("mic_failed", { reason });
    }
  }, []);

  // ── Sending to the agent ───────────────────────────────────────────────────
  const publish = useCallback((body: object) => {
    const room = roomRef.current;
    if (!room || room.state !== "connected") return;
    room.localParticipant
      .publishData(new TextEncoder().encode(JSON.stringify(body)), { topic: LK_CHAT_TOPIC, reliable: true })
      .catch((e) => console.warn("[WebsiteAilana] Failed to send to Ailana:", e));
  }, []);

  // No answer from Ailana to a panel email request (asleep, reconnecting) → "couldn't send", not "Sending..." forever
  const emailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendToAgent = useCallback(
    (body: object) => {
      if (agentReadyRef.current) publish(body);
      else outboxRef.current.push(body);
    },
    [publish]
  );

  const markAgentReady = useCallback(() => {
    if (agentReadyRef.current) return;
    agentReadyRef.current = true;
    setAgentReady(true);
    // Earlier conversation first, then anything the visitor did while she was joining
    const history = resumeHistoryRef.current;
    resumeHistoryRef.current = null;
    if (history?.length) publish({ message: "SYSTEM_RESUME", history });
    const queued = outboxRef.current;
    outboxRef.current = [];
    queued.forEach(publish);
    if (micWantedRef.current) {
      micWantedRef.current = false;
      void setMic(true);
    }
  }, [publish, setMic]);

  const buildResumeHistory = useCallback(() => {
    const history: { role: "user" | "assistant"; text: string }[] = [];
    let size = 0;
    const said = linesRef.current.filter((l) => l.final && l.text.trim());
    for (const line of said.slice(-MAX_RESUME_LINES).reverse()) {
      size += line.text.length + 30;
      if (size > MAX_RESUME_CHARS) break;
      history.unshift({ role: line.role, text: line.text });
    }
    return history;
  }, []);

  // ── Transcriptions (kept for resuming; nothing is displayed) ───────────────
  const storeConversation = useCallback(() => {
    saveConversation(linesRef.current.filter((l) => l.final && l.text.trim()).map((l) => ({ role: l.role, text: l.text })));
  }, []);

  const upsertLine = useCallback((id: string, role: SpokenLine["role"], text: string, final: boolean) => {
    const lines = linesRef.current;
    const existing = lines.find((l) => l.id === id);
    if (existing) {
      existing.text = text;
      existing.final = final;
    } else if (text.trim()) {
      lines.push({ id, role, text, final });
    }
    if (role === "assistant" && text.trim()) setCaptionText(text);
    if (final && text.trim()) storeConversation();
  }, [storeConversation]);

  const handleTranscription = useCallback(
    async (
      reader: AsyncIterable<string> & { info: { attributes?: Record<string, string> } },
      participantInfo: { identity: string }
    ) => {
      const room = roomRef.current;
      const attributes = reader.info.attributes ?? {};
      const segmentId = attributes["lk.segment_id"] ?? `seg-${++lineSeqRef.current}`;
      const isVisitor = !!room && participantInfo.identity === room.localParticipant.identity;
      const role: SpokenLine["role"] = isVisitor ? "user" : "assistant";
      const isFinal = attributes["lk.transcription_final"] === "true";
      const id = `${role}-${segmentId}`;

      // Visitor speech: each stream is a fresh guess at the whole segment, so it replaces the last.
      // Ailana's speech: streams are deltas, so a later stream for the same segment adds to it.
      let text = isVisitor ? "" : linesRef.current.find((l) => l.id === id)?.text ?? "";
      try {
        for await (const chunk of reader) {
          text += chunk;
          upsertLine(id, role, stripMarkup(text).trimStart(), false);
          touch();
        }
      } catch {
        // Stream cut off (room closed) — keep what arrived
      }
      const finalText = stripMarkup(text).trim();
      upsertLine(id, role, finalText, isFinal || !isVisitor);
      if (isVisitor && isFinal && finalText) setHasConversation(true);
    },
    [upsertLine, touch]
  );

  const handleDataReceived = useCallback(
    (payload: Uint8Array) => {
      let parsed: { type?: string; state?: string; status?: string; ids?: string[]; resources?: PanelResource[] };
      try {
        parsed = JSON.parse(new TextDecoder().decode(payload));
      } catch {
        return;
      }
      if (parsed.type === "agent_ready") markAgentReady();
      if (parsed.type === "session_end") setEndedByAilana(Date.now());
      if (parsed.type === "live_call") {
        const active = parsed.state === "dialing" || parsed.state === "connected";
        setInLiveCall(active);
        touch(); // the quiet-conversation timer starts again from the end of the call
        if (parsed.state === "connected") trackAilanaEvent("live_call_connected");
      }
      if (parsed.type === "resources_panel" && Array.isArray(parsed.resources)) {
        setPanelResources(parsed.resources);
      }
      if (parsed.type === "resources_email") {
        if (emailTimerRef.current) clearTimeout(emailTimerRef.current);
        const ids = Array.isArray(parsed.ids) ? parsed.ids.filter((id) => typeof id === "string") : [];
        const status: ResourceEmailStatus =
          parsed.status === "sent" ? "sent" : parsed.status === "needs_email" ? "needs_email" : parsed.status === "failed" ? "failed" : "idle";
        setResourceEmail((prev) => ({
          status,
          ids,
          sentIds: status === "sent" ? [...new Set([...prev.sentIds, ...ids])] : prev.sentIds,
        }));
        if (status === "sent") trackAilanaEvent("resource_emailed", { count: ids.length });
      }
    },
    [markAgentReady, touch]
  );

  const fetchToken = useCallback(async () => {
    const backendUrl = getBackendUrl();
    const response = await fetch(`${backendUrl}/api/get-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomName: roomNameRef.current,
        participantName: participantIdRef.current,
        mode: "website-ailana",
        // Browser context for team alerts and meeting times; resumed = fresh room after sleep/reconnect
        metadata: { ...getVisitContext(), resumed: resumeHistoryRef.current !== null },
      }),
    });

    if (!response.ok) {
      throw new Error(`Token fetch failed: ${response.status}`);
    }

    const data = await response.json();
    return { token: data.token as string, serverUrl: data.serverUrl as string };
  }, []);

  const clearRoomState = useCallback(() => {
    audioElsRef.current.forEach((el) => {
      el.pause();
      el.srcObject = null;
    });
    audioPoolRef.current.push(...audioElsRef.current);
    audioElsRef.current = [];
    pendingAudioRef.current = [];
    agentReadyRef.current = false;
    setAgentReady(false);
    setInLiveCall(false);
    setHasVideoTrack(false);
    setIsSpeaking(false);
    setIsMicEnabled(false);
  }, []);

  const connect = useCallback(async () => {
    if (connectingRef.current || roomRef.current) return;
    connectingRef.current = true;
    intentionalCloseRef.current = false;
    setStatus("connecting");
    setError(null);
    trackAilanaEvent("session_started");

    try {
      const { token, serverUrl } = await fetchToken();

      const room = new Room({
        adaptiveStream: false,
        dynacast: true,
      });

      room.on(RoomEvent.TrackSubscribed, (_track: RemoteTrack, publication: RemoteTrackPublication) => {
        attachTrack(publication);
        // The avatar's video only arrives after the agent registered its message handler
        if (publication.kind === Track.Kind.Video) markAgentReady();
      });

      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Video) setHasVideoTrack(false);
        pendingAudioRef.current = pendingAudioRef.current.filter((t) => t !== track);
        track.detach().forEach((el) => {
          if (el instanceof HTMLAudioElement && audioElsRef.current.includes(el)) {
            audioElsRef.current = audioElsRef.current.filter((a) => a !== el);
            audioPoolRef.current.push(el); // keep it unlocked for the next track
          }
        });
      });

      room.on(RoomEvent.ParticipantConnected, () => {
        setStatus("ready");
        trackAilanaEvent("session_ready");
      });

      room.on(RoomEvent.ParticipantAttributesChanged, (changed: Record<string, string>, participant: Participant) => {
        if (participant.isLocal || !("lk.agent.state" in changed)) return;
        const speaking = changed["lk.agent.state"] === "speaking";
        setIsSpeaking(speaking);
        if (speaking) touch();
      });

      room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
        // A room opened after the visitor's tap (wake-up, reconnect) starts with its audio engine
        // suspended. The page already has the visitor's permission, so try to start it once
        // before asking for another tap.
        if (!room.canPlaybackAudio && audioUnlockedRef.current) {
          room
            .startAudio()
            .then(() => setCanPlayAudio(room.canPlaybackAudio))
            .catch(() => setCanPlayAudio(false));
          return;
        }
        setCanPlayAudio(room.canPlaybackAudio);
      });

      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current !== room) return;
        roomRef.current = null;
        clearRoomState();
        if (intentionalCloseRef.current) return;
        setStatus("disconnected");
        trackAilanaEvent("session_ended", { unexpected: true });
      });

      room.on(RoomEvent.DataReceived, handleDataReceived);
      room.registerTextStreamHandler(TRANSCRIPTION_TOPIC, (reader, participantInfo) => {
        void handleTranscription(reader, participantInfo);
      });

      roomRef.current = room;
      await room.connect(serverUrl, token);
      intentionalCloseRef.current = false;
      markVisitAnnounced();
      // Each room has its own audio state; don't carry over "blocked" from an earlier room
      setCanPlayAudio(room.canPlaybackAudio);
      setRetryCount(0);

      setStatus("waiting-for-agent");

      if (room.remoteParticipants.size > 0) {
        setStatus("ready");
        trackAilanaEvent("session_ready");
        room.remoteParticipants.forEach((participant) => {
          participant.trackPublications.forEach((publication) => {
            if (publication.isSubscribed) {
              attachTrack(publication as RemoteTrackPublication);
            }
          });
        });
      }
    } catch (err) {
      roomRef.current?.disconnect();
      roomRef.current = null;
      const message = err instanceof Error ? err.message : "Connection failed";
      setError(message);
      setStatus("error");
      trackAilanaEvent("session_error", { error: message });

      setRetryCount((prev) => {
        const next = prev + 1;
        if (next <= MAX_AUTO_RETRIES) {
          const delay = RETRY_DELAYS[Math.min(next - 1, RETRY_DELAYS.length - 1)];
          retryTimerRef.current = setTimeout(() => {
            connectingRef.current = false;
            setStatus("idle");
            setError(null);
          }, delay);
        }
        return next;
      });
    } finally {
      connectingRef.current = false;
    }
  }, [fetchToken, attachTrack, handleDataReceived, handleTranscription, markAgentReady, clearRoomState, touch]);

  const closeRoom = useCallback(() => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    intentionalCloseRef.current = true;
    const room = roomRef.current;
    roomRef.current = null;
    room?.disconnect();
    clearRoomState();
  }, [clearRoomState]);

  /** Fresh room (new name, new agent) that picks up the conversation so far. */
  const retry = useCallback(() => {
    closeRoom();
    connectingRef.current = false;
    resumeHistoryRef.current = buildResumeHistory();
    setEndedByAilana(null);
    roomNameRef.current = newRoomName();
    setAnalyticsSessionId(roomNameRef.current);
    setRetryCount(0);
    setError(null);
    void connect();
  }, [closeRoom, connect, buildResumeHistory]);

  const disconnect = useCallback(() => {
    closeRoom();
    setStatus("idle");
    setError(null);
    trackAilanaEvent("session_ended");
  }, [closeRoom]);

  const sleep = useCallback(() => {
    closeRoom();
    setStatus("sleeping");
    trackAilanaEvent("session_slept");
  }, [closeRoom]);

  const restart = useCallback(() => {
    touch();
    trackAilanaEvent("session_woken");
    retry();
  }, [retry, touch]);

  const engage = useCallback(() => {
    touch();
    unlockAudio(); // must run inside the tap
    trackAilanaEvent("engaged_voice");
    markVisitEngaged();
    sendToAgent({ message: "SYSTEM_ENGAGED" });
    if (agentReadyRef.current) void setMic(true);
    else micWantedRef.current = true;
  }, [unlockAudio, sendToAgent, setMic, touch]);

  const toggleMic = useCallback(async () => {
    touch();
    unlockAudio();
    await setMic(!isMicEnabled);
  }, [isMicEnabled, setMic, unlockAudio, touch]);

  const toggleSpeaker = useCallback(() => {
    const nextMuted = !speakerMutedRef.current;
    speakerMutedRef.current = nextMuted;
    setIsSpeakerMuted(nextMuted);
    trackAilanaEvent("speaker_toggled", { muted: nextMuted });
    if (nextMuted) audioElsRef.current.forEach((el) => (el.muted = true));
    else unlockAudio();
  }, [unlockAudio]);

  const emailResources = useCallback(
    (ids: string[], email?: string) => {
      if (!ids.length) return;
      touch();
      setResourceEmail((prev) => ({ ...prev, status: "sending", ids }));
      sendToAgent({ message: "SYSTEM_EMAIL_RESOURCES", ids, ...(email ? { email } : {}) });
      if (emailTimerRef.current) clearTimeout(emailTimerRef.current);
      emailTimerRef.current = setTimeout(() => {
        setResourceEmail((prev) => (prev.status === "sending" ? { ...prev, status: "failed" } : prev));
      }, 15_000);
    },
    [sendToAgent, touch]
  );

  const sendTextMessage = useCallback(
    (text: string) => {
      touch();
      unlockAudio(); // sending is a gesture too: she answers out loud
      trackAilanaEvent("message_sent", { length: text.length });
      linesRef.current.push({ id: `typed-${++lineSeqRef.current}`, role: "user", text, final: true });
      storeConversation();
      markVisitEngaged();
      setHasConversation(true);
      sendToAgent({ message: text });
    },
    [unlockAudio, sendToAgent, touch, storeConversation]
  );

  // Speaking counts as engaging too (for the once-per-visit team alerts)
  useEffect(() => {
    if (hasConversation) markVisitEngaged();
  }, [hasConversation]);

  // Auto-retry: when status resets to idle after a retry delay, re-attempt connect
  useEffect(() => {
    if (status === "idle" && retryCount > 0 && retryCount <= MAX_AUTO_RETRIES) {
      connect();
    }
  }, [status, retryCount, connect]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      intentionalCloseRef.current = true;
      roomRef.current?.disconnect();
      roomRef.current = null;
      audioElsRef.current.forEach((el) => el.remove());
      audioElsRef.current = [];
      audioPoolRef.current = [];
      void primeCtxRef.current?.close().catch(() => {});
    };
  }, []);

  return {
    status,
    error,
    retryCount,
    agentReady,
    isMicEnabled,
    micError,
    isSpeakerMuted,
    canPlayAudio,
    captionText,
    isSpeaking,
    hasVideoTrack,
    panelResources,
    resourceEmail,
    emailResources,
    hasConversation,
    lastActivityAt,
    inLiveCall,
    endedByAilana,
    connect,
    retry,
    disconnect,
    sleep,
    restart,
    engage,
    toggleMic,
    toggleSpeaker,
    unlockAudio,
    sendTextMessage,
    setAvatarVideoRef,
    setAvatarBackdropRef,
  };
}
