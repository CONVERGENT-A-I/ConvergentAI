"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import {
  Room,
  RoomEvent,
  Track,
  RemoteTrackPublication,
  LocalAudioTrack,
  DataPacket_Kind,
} from "livekit-client";
import {
  trackAilanaEvent,
  setAnalyticsSessionId,
} from "@/lib/website-ailana-analytics";

export type SessionStatus = "idle" | "connecting" | "waiting-for-agent" | "ready" | "error";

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

interface WebsiteAilanaSession {
  status: SessionStatus;
  room: Room | null;
  error: string | null;
  retryCount: number;
  isMicEnabled: boolean;
  micError: MicError | null;
  isSpeakerMuted: boolean;
  captionText: string;
  isSpeaking: boolean;
  hasVideoTrack: boolean;
  panelResources: PanelResource[];
  connect: () => Promise<void>;
  retry: () => void;
  disconnect: () => void;
  toggleMic: () => Promise<void>;
  toggleSpeaker: () => void;
  sendTextMessage: (text: string) => void;
  setAvatarVideoRef: (el: HTMLVideoElement | null) => void;
  setAvatarBackdropRef: (el: HTMLVideoElement | null) => void;
}

const MAX_AUTO_RETRIES = 2;
const RETRY_DELAYS = [2000, 5000, 10000];

function getBackendUrl() {
  // Same as CTA Ailana: call the backend directly. On AWS the frontend and backend run in
  // separate containers, so the same-origin proxy (which forwards to localhost:3001) can't reach it.
  // With no backend URL configured, fall back to the same-origin proxy route.
  return (
    process.env.NEXT_PUBLIC_BACKEND_URL ||
    (process.env.NODE_ENV === "development" ? "http://localhost:3001" : "")
  );
}

const LK_CHAT_TOPIC = "lk-chat";

export function useWebsiteAilanaSession(): WebsiteAilanaSession {
  const [status, setStatus] = useState<SessionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [isMicEnabled, setIsMicEnabled] = useState(false);
  const [micError, setMicError] = useState<MicError | null>(null);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [captionText, setCaptionText] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [panelResources, setPanelResources] = useState<PanelResource[]>([]);
  const [hasVideoTrack, setHasVideoTrack] = useState(false);

  const roomRef = useRef<Room | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const backdropElRef = useRef<HTMLVideoElement | null>(null);
  const audioElsRef = useRef<HTMLAudioElement[]>([]);
  const participantIdRef = useRef<string>(`web_${Math.random().toString(36).slice(2, 9)}`);
  const roomNameRef = useRef<string>(`website-ailana-${Math.random().toString(36).slice(2, 11)}`);
  const connectingRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setAnalyticsSessionId(roomNameRef.current);
  }, []);

  const setAvatarVideoRef = useCallback((el: HTMLVideoElement | null) => {
    videoElRef.current = el;
  }, []);

  const setAvatarBackdropRef = useCallback((el: HTMLVideoElement | null) => {
    backdropElRef.current = el;
  }, []);

  const attachTrack = useCallback((publication: RemoteTrackPublication) => {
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
      const audioEl = document.createElement("audio");
      audioEl.autoplay = true;
      track.attach(audioEl);
      audioElsRef.current.push(audioEl);
    }
  }, []);

  const handleDataReceived = useCallback((payload: Uint8Array) => {
    try {
      const text = new TextDecoder().decode(payload);
      const parsed = JSON.parse(text);

      if (parsed.type === "agent_ready") {
        setStatus("ready");
      }

      // Caption/transcript messages from the agent
      if (parsed.type === "transcript" || parsed.type === "agent_transcript") {
        setCaptionText(parsed.text || parsed.message || "");
      }

      // Agent speaking state
      if (parsed.type === "avatar_state") {
        setIsSpeaking(parsed.state === "speaking");
      }

      // Resources panel update from backend
      if (parsed.type === "resources_panel" && Array.isArray(parsed.resources)) {
        setPanelResources(parsed.resources);
      }

      // LK chat messages (the standard chat protocol)
      if (parsed.message && typeof parsed.message === "string" && !parsed.message.startsWith("SYSTEM_")) {
        setCaptionText(parsed.message);
      }
    } catch {
      // Non-JSON data — might be raw transcript text
      const text = new TextDecoder().decode(payload);
      if (text.length > 0 && text.length < 500) {
        setCaptionText(text);
      }
    }
  }, []);

  const fetchToken = useCallback(async () => {
    const backendUrl = getBackendUrl();
    const response = await fetch(`${backendUrl}/api/get-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomName: roomNameRef.current,
        participantName: participantIdRef.current,
        mode: "website-ailana",
        metadata: JSON.stringify({ mode: "website-ailana" }),
      }),
    });

    if (!response.ok) {
      throw new Error(`Token fetch failed: ${response.status}`);
    }

    const data = await response.json();
    return { token: data.token as string, serverUrl: data.serverUrl as string };
  }, []);

  const connect = useCallback(async () => {
    if (connectingRef.current || roomRef.current) return;
    connectingRef.current = true;
    setStatus("connecting");
    setError(null);
    trackAilanaEvent("session_started");

    try {
      const { token, serverUrl } = await fetchToken();

      const room = new Room({
        adaptiveStream: false,
        dynacast: true,
      });

      room.on(RoomEvent.TrackSubscribed, (_track, publication) => {
        attachTrack(publication);
      });

      room.on(RoomEvent.ParticipantConnected, () => {
        setStatus("ready");
        trackAilanaEvent("session_ready");
      });

      room.on(RoomEvent.Disconnected, () => {
        setStatus("idle");
        trackAilanaEvent("session_ended");
      });

      room.on(RoomEvent.DataReceived, handleDataReceived);

      await room.connect(serverUrl, token);
      roomRef.current = room;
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
            roomRef.current = null;
            setStatus("idle");
            setError(null);
          }, delay);
        }
        return next;
      });
    } finally {
      connectingRef.current = false;
    }
  }, [fetchToken, attachTrack, handleDataReceived]);

  const retry = useCallback(() => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    connectingRef.current = false;
    roomRef.current = null;
    setStatus("idle");
    setError(null);
  }, []);

  const disconnect = useCallback(() => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    if (roomRef.current) {
      roomRef.current.disconnect();
      roomRef.current = null;
    }
    audioElsRef.current.forEach((el) => el.remove());
    audioElsRef.current = [];
    setStatus("idle");
    setError(null);
    setIsMicEnabled(false);
    trackAilanaEvent("session_ended");
  }, []);

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room || room.state !== "connected") return;

    const lp = room.localParticipant;
    const enabling = !isMicEnabled;

    try {
      await lp.setMicrophoneEnabled(enabling, {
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
  }, [isMicEnabled]);

  const toggleSpeaker = useCallback(() => {
    const nextMuted = !isSpeakerMuted;
    setIsSpeakerMuted(nextMuted);
    trackAilanaEvent("speaker_toggled", { muted: nextMuted });

    audioElsRef.current.forEach((el) => {
      el.muted = nextMuted;
    });
  }, [isSpeakerMuted]);

  const sendTextMessage = useCallback((text: string) => {
    const room = roomRef.current;
    if (!room || room.state !== "connected") return;

    trackAilanaEvent("message_sent", { length: text.length });

    const payload = new TextEncoder().encode(
      JSON.stringify({ message: text })
    );
    room.localParticipant
      .publishData(payload, { topic: LK_CHAT_TOPIC, reliable: true })
      .catch((e) => console.warn("[WebsiteAilana] Failed to send text:", e));
  }, []);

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
      if (roomRef.current) {
        roomRef.current.disconnect();
        roomRef.current = null;
      }
      audioElsRef.current.forEach((el) => el.remove());
      audioElsRef.current = [];
    };
  }, []);

  return {
    status,
    room: roomRef.current,
    error,
    retryCount,
    isMicEnabled,
    micError,
    isSpeakerMuted,
    captionText,
    isSpeaking,
    hasVideoTrack,
    panelResources,
    connect,
    retry,
    disconnect,
    toggleMic,
    toggleSpeaker,
    sendTextMessage,
    setAvatarVideoRef,
    setAvatarBackdropRef,
  };
}
