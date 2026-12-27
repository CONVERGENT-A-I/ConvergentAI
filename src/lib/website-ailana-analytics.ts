export type AilanaEvent =
  | "greeting_started"
  | "greeting_ended"
  | "session_started"
  | "session_ready"
  | "session_error"
  | "message_sent"
  | "mic_toggled"
  | "live_call_connected"
  | "mic_failed"
  | "speaker_toggled"
  | "modal_opened"
  | "modal_closed"
  | "resource_panel_opened"
  | "resource_panel_closed"
  | "resource_offered"
  | "resource_accepted"
  | "resource_emailed"
  | "demo_scheduled"
  | "hook_shown"
  | "engaged_voice"
  | "engaged_text"
  | "fallback_voice"
  | "fallback_schedule"
  | "video_recovered"
  | "video_lost"
  | "session_slept"
  | "session_woken"
  | "session_ended";

export interface AilanaEventPayload {
  event: AilanaEvent;
  timestamp: number;
  sessionId?: string;
  metadata?: Record<string, string | number | boolean>;
}

type EventListener = (payload: AilanaEventPayload) => void;

let sessionId: string | null = null;
const listeners: EventListener[] = [];

export function setAnalyticsSessionId(id: string) {
  sessionId = id;
}

export function onAilanaEvent(listener: EventListener): () => void {
  listeners.push(listener);
  return () => {
    const idx = listeners.indexOf(listener);
    if (idx >= 0) listeners.splice(idx, 1);
  };
}

export function trackAilanaEvent(
  event: AilanaEvent,
  metadata?: Record<string, string | number | boolean>,
) {
  const payload: AilanaEventPayload = {
    event,
    timestamp: Date.now(),
    sessionId: sessionId ?? undefined,
    metadata,
  };

  if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
    console.log(`[ailana-analytics] ${event}`, metadata ?? "");
  }

  for (const listener of listeners) {
    try {
      listener(payload);
    } catch {
      // never let a listener break the app
    }
  }

  // Fire custom DOM event for external analytics (GTM, Segment, etc.)
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("ailana:event", { detail: payload }),
    );
  }
}
