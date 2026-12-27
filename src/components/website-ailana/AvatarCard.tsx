"use client";

import { useState, useRef, useEffect, useCallback, lazy, Suspense } from "react";
import { Calendar, Mic, Video, Volume2 } from "lucide-react";
import { LiveBadge } from "./LiveBadge";
import { AvatarInput } from "./AvatarInput";
import { LogoLoader } from "./LogoLoader";
import { BrandPlaceholder } from "./BrandPlaceholder";
import {
  TEXT_HOOK,
  AI_DISCLOSURE,
  VOICE_FALLBACK_MESSAGE,
  VIDEO_RECOVERED_MESSAGE,
  SCHEDULE_FALLBACK_MESSAGE,
  VIDEO_LOST_MESSAGE,
  SCHEDULE_URL,
  ABSORB_MS,
  JOIN_GRACE_MS,
  GIVE_UP_MS,
  VIDEO_RECOVERY_WINDOW_MS,
  NO_ENGAGEMENT_SLEEP_MS,
  QUIET_CONVERSATION_SLEEP_MS,
  REJOIN_HOLD_MS,
} from "./greeting";
import { useWebsiteAilanaSession } from "@/hooks/useWebsiteAilanaSession";
import { trackAilanaEvent } from "@/lib/website-ailana-analytics";

const ExpandedModal = lazy(() =>
  import("./ExpandedModal").then((m) => ({ default: m.ExpandedModal }))
);
const ResourcesPanel = lazy(() =>
  import("./ResourcesPanel").then((m) => ({ default: m.ResourcesPanel }))
);

/**
 * absorb      — first 10 s: logo loader while Ailana connects in the background
 * joining     — she isn't ready yet: logo loader, "Ailana is joining..."
 * live        — live avatar (silent with the text hook until the visitor engages)
 * voice       — no avatar video, but Ailana is connected and talks by voice
 * unavailable — nothing real-time works: offer to schedule
 * sleeping    — stopped by a sleep timer to save cost; "Speak to Ailana" brings her back
 */
type CardPhase = "absorb" | "joining" | "live" | "voice" | "unavailable" | "sleeping";

interface Notice {
  text: string;
  switchToVideo?: boolean;
}

const RECONNECT_DELAYS = [1000, 2000, 4000];

export function AvatarCard() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isResourcesOpen, setIsResourcesOpen] = useState(false);
  const [phase, setPhase] = useState<CardPhase>("absorb");
  const [engagedByCard, setEngagedByCard] = useState(false);
  const [liveFrameReady, setLiveFrameReady] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Timing for the current connection attempt (page load, wake-up or reconnect)
  const [attempt, setAttempt] = useState(() => {
    const t = Date.now();
    return { startedAt: t, holdUntil: t + ABSORB_MS };
  });

  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const backdropVideoRef = useRef<HTMLVideoElement>(null);
  const shownAtRef = useRef<number | null>(null);
  const voiceSinceRef = useRef<number | null>(null);
  const recoveryHandledRef = useRef(false);
  const hookShownRef = useRef(false);
  const reconnectsRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const session = useWebsiteAilanaSession();
  const { status, agentReady, hasVideoTrack, retryCount, lastActivityAt, isSpeaking, inLiveCall, restart, sleep } = session;
  const engaged = engagedByCard || session.hasConversation;

  // Connect at page load so she's ready by the end of the absorb window
  useEffect(() => {
    if (liveVideoRef.current) session.setAvatarVideoRef(liveVideoRef.current);
    if (backdropVideoRef.current) session.setAvatarBackdropRef(backdropVideoRef.current);
    session.connect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    },
    []
  );

  // A new video track has to draw a frame before she's shown
  useEffect(() => {
    if (!hasVideoTrack) setLiveFrameReady(false);
  }, [hasVideoTrack]);

  // Clock for the timing model and the sleep timers
  useEffect(() => {
    if (phase === "sleeping" || phase === "unavailable") return;
    const fast = phase === "absorb" || phase === "joining";
    const timer = setInterval(() => setNow(Date.now()), fast ? 500 : 5000);
    return () => clearInterval(timer);
  }, [phase]);

  const videoReady = hasVideoTrack && liveFrameReady;
  const connectionFailed = status === "error" && retryCount > 2;

  const beginAttempt = useCallback((holdMs: number) => {
    const t = Date.now();
    setAttempt({ startedAt: t, holdUntil: t + holdMs });
    setNow(t);
  }, []);

  const showVoice = useCallback((text: string) => {
    voiceSinceRef.current = Date.now();
    recoveryHandledRef.current = false;
    setNotice({ text });
    setPhase("voice");
  }, []);

  const goLive = useCallback(() => {
    setNotice(null);
    setPhase("live");
  }, []);

  // ── Phase transitions (code decides; nothing here depends on what was said) ──
  useEffect(() => {
    // The room closed on its own: reconnect to a fresh room with the conversation so far
    if (status === "disconnected" && phase !== "sleeping" && phase !== "unavailable") {
      if (reconnectTimerRef.current) return;
      if (reconnectsRef.current >= RECONNECT_DELAYS.length) {
        trackAilanaEvent("fallback_schedule", { reason: "reconnect_failed" });
        setPhase("unavailable");
        return;
      }
      const delay = RECONNECT_DELAYS[reconnectsRef.current++];
      if (phase === "live") trackAilanaEvent("video_lost", { reason: "room_closed" });
      setNotice(null);
      setPhase("joining");
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        beginAttempt(REJOIN_HOLD_MS);
        restart();
      }, delay);
      return;
    }

    switch (phase) {
      case "absorb":
        if (now >= attempt.holdUntil) setPhase(videoReady ? "live" : "joining");
        break;

      case "joining":
        if (videoReady) {
          goLive();
        } else if (connectionFailed || now - attempt.startedAt >= GIVE_UP_MS) {
          trackAilanaEvent("fallback_schedule", { reason: connectionFailed ? "connect_failed" : "timeout" });
          setPhase("unavailable");
        } else if (agentReady && now >= attempt.holdUntil + JOIN_GRACE_MS) {
          trackAilanaEvent("fallback_voice");
          showVoice(engaged ? VIDEO_LOST_MESSAGE : VOICE_FALLBACK_MESSAGE);
        }
        break;

      case "voice":
        if (videoReady && !recoveryHandledRef.current) {
          recoveryHandledRef.current = true;
          const since = voiceSinceRef.current ?? now;
          if (!engaged) {
            goLive(); // nothing said yet: just show her
          } else if (Date.now() - since <= VIDEO_RECOVERY_WINDOW_MS) {
            trackAilanaEvent("video_recovered");
            setNotice({ text: VIDEO_RECOVERED_MESSAGE, switchToVideo: true });
          }
        }
        break;

      case "live":
        // On a live call with the team the avatar may time out; keep the layout until the call ends
        if (!hasVideoTrack && status === "ready" && !inLiveCall) {
          // Avatar gone but Ailana still connected: carry on by voice
          trackAilanaEvent("video_lost", { reason: "avatar_left" });
          showVoice(engaged ? VIDEO_LOST_MESSAGE : VOICE_FALLBACK_MESSAGE);
        }
        break;
    }
  }, [phase, now, attempt, videoReady, hasVideoTrack, status, agentReady, connectionFailed, engaged, inLiveCall, showVoice, goLive, beginAttempt, restart]);

  // Once she's live and connected, a later drop gets a fresh set of reconnect tries
  useEffect(() => {
    if (phase === "live" && status === "ready") reconnectsRef.current = 0;
  }, [phase, status]);

  // When she first appears in this attempt (for the no-engagement timer and analytics)
  useEffect(() => {
    if (phase === "live" || phase === "voice") {
      if (shownAtRef.current === null) shownAtRef.current = Date.now();
      if (phase === "live" && !engaged && !hookShownRef.current) {
        hookShownRef.current = true;
        trackAilanaEvent("hook_shown");
      }
    } else if (phase === "sleeping" || phase === "unavailable") {
      shownAtRef.current = null;
    }
  }, [phase, engaged]);

  // Cost safeguards: sleep after 2 min with no engagement, or 3 min of quiet in a conversation
  useEffect(() => {
    if (phase !== "live" && phase !== "voice") return;
    if (inLiveCall) return; // never close the room while the visitor is talking with the team
    const shownAt = shownAtRef.current ?? now;
    const idleTooLong = engaged
      ? !isSpeaking && now - lastActivityAt >= QUIET_CONVERSATION_SLEEP_MS
      : now - shownAt >= NO_ENGAGEMENT_SLEEP_MS;
    if (!idleTooLong) return;
    sleep();
    setNotice(null);
    setPhase("sleeping");
  }, [phase, now, engaged, isSpeaking, lastActivityAt, inLiveCall, sleep]);

  /** Fresh session after sleep. A Speak tap also counts as engaging (greeting if none yet). */
  const wake = useCallback(
    (viaSpeak: boolean) => {
      reconnectsRef.current = 0;
      beginAttempt(REJOIN_HOLD_MS);
      setNotice(null);
      setPhase("joining");
      restart();
      if (viaSpeak) {
        setEngagedByCard(true);
        session.engage();
      } else {
        session.unlockAudio();
      }
    },
    [beginAttempt, restart, session]
  );

  const handleSpeak = useCallback(() => {
    if (phase === "sleeping") return wake(true);
    if (!engagedByCard) {
      setEngagedByCard(true);
      session.engage();
      return;
    }
    void session.toggleMic();
  }, [phase, engagedByCard, wake, session]);

  const handleSend = useCallback(
    (message: string) => {
      if (!engaged) trackAilanaEvent("engaged_text");
      setEngagedByCard(true);
      if (phase === "sleeping") wake(false);
      session.sendTextMessage(message);
    },
    [engaged, phase, wake, session]
  );

  const handleTryAgain = useCallback(() => {
    reconnectsRef.current = 0;
    beginAttempt(REJOIN_HOLD_MS);
    setPhase("joining");
    session.retry();
  }, [session, beginAttempt]);

  const isLive = phase === "live";
  const ailanaShown = phase !== "absorb" && phase !== "joining";
  const showPlaceholder = phase === "voice" || phase === "unavailable" || phase === "sleeping";
  const isAutoRetrying = status === "error" && retryCount <= 2 && ailanaShown && phase !== "sleeping";

  const handleExpandClose = useCallback(() => {
    setIsExpanded(false);
    trackAilanaEvent("modal_closed");
  }, []);

  const handleResourcesOpen = useCallback(() => {
    setIsResourcesOpen(true);
    trackAilanaEvent("resource_panel_opened");
  }, []);

  const handleResourcesClose = useCallback(() => {
    setIsResourcesOpen(false);
    trackAilanaEvent("resource_panel_closed");
  }, []);

  return (
    <>
      <div
        className="relative w-full max-w-[520px] lg:max-w-none rounded-2xl overflow-hidden bg-bg-card border border-white/[0.08] shadow-2xl shadow-black/40"
        role="region"
        aria-label="Ailana AI Concierge"
      >
        {/* Video / Avatar area — square aspect matches LemonSlice output */}
        <div
          className={`relative aspect-square overflow-hidden bg-black ${
            isSpeaking && isLive ? "ring-2 ring-brand-blue/40 ring-offset-0" : ""
          } transition-shadow duration-300`}
        >
          {/* Solid background behind the live avatar */}
          <div
            className={`absolute inset-0 bg-[#0a0f1e] transition-opacity duration-1000 ease-in-out ${
              isLive ? "opacity-100" : "opacity-0"
            }`}
            aria-hidden="true"
          />

          {/* Blurred, zoomed copy of the live video fills the side bars around the portrait avatar */}
          <video
            ref={backdropVideoRef}
            autoPlay
            playsInline
            muted
            aria-hidden="true"
            className={`absolute inset-0 w-full h-full object-cover scale-125 blur-2xl brightness-75 transition-opacity duration-1000 ease-in-out ${
              isLive ? "opacity-100" : "opacity-0"
            }`}
          />
          <div
            className={`absolute inset-0 bg-black/30 transition-opacity duration-1000 ease-in-out ${
              isLive ? "opacity-100" : "opacity-0"
            }`}
            aria-hidden="true"
          />

          {/* Live video — her voice plays through separate audio elements */}
          <video
            ref={liveVideoRef}
            autoPlay
            playsInline
            muted
            onLoadedData={() => setLiveFrameReady(true)}
            onPlaying={() => setLiveFrameReady(true)}
            className={`absolute inset-0 w-full h-full object-contain transition-[opacity,filter,transform] duration-1000 ease-in-out ${
              isLive
                ? "opacity-100 [filter:blur(0px)] [transform:scale(1)]"
                : "opacity-0 [filter:blur(8px)] [transform:scale(1.03)]"
            }`}
          />

          {/* No live video: ConvergentAI placeholder (never a photo of Ailana) */}
          {showPlaceholder && <BrandPlaceholder />}

          {/* First 10 seconds, and whenever she's still on her way */}
          {phase === "absorb" && <LogoLoader />}
          {phase === "joining" && <LogoLoader title="Ailana is joining..." />}

          {/* Text hook next to the silent avatar, until the visitor engages */}
          {isLive && !engaged && (
            <div className="absolute inset-x-0 bottom-0 z-10 px-4 pb-4 pt-12 bg-gradient-to-t from-black/85 via-black/55 to-transparent pointer-events-none">
              <p className="text-white text-sm sm:text-base font-semibold leading-snug text-center drop-shadow">
                {TEXT_HOOK}
              </p>
            </div>
          )}

          {/* Voice-only notices (video failed, lost, or back) */}
          {phase === "voice" && notice && (
            <div className="absolute inset-x-3 bottom-3 z-10 rounded-xl bg-black/70 backdrop-blur-sm border border-white/10 px-4 py-3 text-center" role="status">
              <p className="text-white/90 text-xs sm:text-sm leading-snug">{notice.text}</p>
              {notice.switchToVideo && (
                <button
                  type="button"
                  onClick={goLive}
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-teal text-[#04121a] text-xs font-semibold hover:brightness-110 transition-all cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5" aria-hidden="true" />
                  Switch to video
                </button>
              )}
            </div>
          )}

          {/* Asleep: tap to bring her back */}
          {phase === "sleeping" && (
            <div className="absolute inset-x-0 bottom-6 z-10 flex justify-center">
              <button
                type="button"
                onClick={() => wake(true)}
                className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-brand-teal text-[#04121a] text-sm font-semibold shadow-[0_0_14px_rgba(34,197,204,0.35)] hover:brightness-110 transition-all cursor-pointer"
              >
                <Mic className="w-4 h-4" aria-hidden="true" />
                Speak to Ailana
              </button>
            </div>
          )}

          {/* Nothing real-time works: offer to schedule */}
          {phase === "unavailable" && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm px-6 text-center">
              <p className="text-sm font-medium text-white mb-4 max-w-xs leading-snug">
                {SCHEDULE_FALLBACK_MESSAGE}
              </p>
              <div className="flex items-center gap-3">
                <a
                  href={SCHEDULE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackAilanaEvent("demo_scheduled", { source: "fallback" })}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-teal text-white text-xs font-semibold cursor-pointer hover:brightness-110 transition-all"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Schedule a Demo
                </a>
                <button
                  type="button"
                  onClick={handleTryAgain}
                  className="px-4 py-2 rounded-lg bg-white/10 text-white text-xs font-medium cursor-pointer hover:bg-white/20 transition-all"
                >
                  Try again
                </button>
              </div>
            </div>
          )}

          {/* Auto-retry indicator */}
          {isAutoRetrying && phase !== "unavailable" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 backdrop-blur-[2px] z-20">
              <div className="w-8 h-8 border-2 border-brand-blue/30 border-t-brand-blue rounded-full animate-spin" role="status" aria-label="Reconnecting" />
              <p className="mt-3 text-xs text-white/70 font-medium">
                Reconnecting...
              </p>
            </div>
          )}

          {/* Browser blocked her audio: one tap fixes it */}
          {engaged && !session.canPlayAudio && (isLive || phase === "voice") && (
            <button
              type="button"
              onClick={session.unlockAudio}
              className="absolute top-3 right-3 z-20 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 text-white text-xs font-semibold cursor-pointer hover:bg-black/80"
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              Tap for sound
            </button>
          )}

          {/* Speaking indicator glow at bottom of video */}
          {isLive && isSpeaking && (
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-brand-blue/60 to-transparent animate-pulse" aria-hidden="true" />
          )}

          {/* Live badge — only while the live video is showing */}
          {isLive && (
            <div className="absolute top-3 left-3 z-20">
              <LiveBadge variant="live" />
            </div>
          )}
        </div>

        {/* AI disclosure (David A4). Space is kept from the start so nothing shifts at T+10 */}
        {/* Input + controls */}
        <div className="border-t border-white/[0.06]">
          <p
            className={`px-3 pt-2 text-[11px] text-text-muted text-center transition-opacity duration-700 ${
              ailanaShown ? "opacity-100" : "opacity-0"
            }`}
            aria-hidden={!ailanaShown}
          >
            {AI_DISCLOSURE}
          </p>
          <AvatarInput
            onSend={handleSend}
            onMicToggle={handleSpeak}
            onSpeakerToggle={session.toggleSpeaker}
            onResources={handleResourcesOpen}
            isMicActive={session.isMicEnabled}
            micReady={phase === "sleeping" || ((isLive || phase === "voice") && agentReady)}
            micError={session.micError}
            isSpeakerMuted={session.isSpeakerMuted}
            resourceCount={session.panelResources.length}
            disabled={!ailanaShown || phase === "unavailable"}
          />
        </div>
      </div>

      {/* Lazy-loaded expanded modal */}
      {isExpanded && (
        <Suspense fallback={null}>
          <ExpandedModal
            isOpen={isExpanded}
            onClose={handleExpandClose}
            captionText={session.captionText}
            isMicActive={session.isMicEnabled}
            isSpeakerMuted={session.isSpeakerMuted}
            onMicToggle={handleSpeak}
            onSpeakerToggle={session.toggleSpeaker}
            onSend={handleSend}
          />
        </Suspense>
      )}

      {/* Lazy-loaded resources panel */}
      {isResourcesOpen && (
        <Suspense fallback={null}>
          <ResourcesPanel
            isOpen={isResourcesOpen}
            onClose={handleResourcesClose}
            resources={session.panelResources}
            visitorEmail={null}
            onEmailCapture={() => {
              console.log("[website-ailana] Email capture requested — not yet implemented");
            }}
            onEmailResource={(id) => {
              console.log(`[website-ailana] Email resource ${id} — not yet implemented`);
              trackAilanaEvent("resource_emailed", { resourceId: id });
            }}
            onEmailAll={() => {
              console.log("[website-ailana] Email all resources — not yet implemented");
            }}
          />
        </Suspense>
      )}
    </>
  );
}
