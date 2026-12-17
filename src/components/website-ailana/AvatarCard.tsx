"use client";

import { useState, useRef, useEffect, useCallback, lazy, Suspense } from "react";
import Image from "next/image";
import { Calendar } from "lucide-react";
import { LiveBadge } from "./LiveBadge";
import { AvatarInput } from "./AvatarInput";
import { LogoLoader } from "./LogoLoader";
import { GreetingVideo } from "./GreetingVideo";
import { useWebsiteAilanaSession } from "@/hooks/useWebsiteAilanaSession";
import { trackAilanaEvent } from "@/lib/website-ailana-analytics";

const ExpandedModal = lazy(() =>
  import("./ExpandedModal").then((m) => ({ default: m.ExpandedModal }))
);
const ResourcesPanel = lazy(() =>
  import("./ResourcesPanel").then((m) => ({ default: m.ResourcesPanel }))
);

const SCHEDULE_URL =
  "https://convergentai.neetocal.com/meeting-with-david-patten";

type CardPhase = "loading" | "live";
type IntroState = "playing" | "ended" | "failed";

// Live Ailana dissolves in over the intro's last frame; the intro is removed once she fully covers it.
const LIVE_DISSOLVE_MS = 1000;

export function AvatarCard() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isResourcesOpen, setIsResourcesOpen] = useState(false);
  const [phase, setPhase] = useState<CardPhase>("loading");
  const [introState, setIntroState] = useState<IntroState>("playing");
  const [introCovered, setIntroCovered] = useState(false);
  const [liveFrameReady, setLiveFrameReady] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);

  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const backdropVideoRef = useRef<HTMLVideoElement>(null);
  const session = useWebsiteAilanaSession();

  // Start LiveKit connection on mount
  useEffect(() => {
    session.connect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Attach live video element to the session when ref is available
  useEffect(() => {
    if (liveVideoRef.current) {
      session.setAvatarVideoRef(liveVideoRef.current);
    }
    if (backdropVideoRef.current) {
      session.setAvatarBackdropRef(backdropVideoRef.current);
    }
  }, [phase, session]);

  const introOver = introState !== "playing";

  // Go live once the intro is over and live Ailana's video has drawn its first frame
  useEffect(() => {
    if (
      phase === "loading" &&
      introOver &&
      session.status === "ready" &&
      session.hasVideoTrack &&
      liveFrameReady
    ) {
      setPhase("live");
    }
  }, [phase, introOver, session.status, session.hasVideoTrack, liveFrameReady]);

  // Keep the intro's last frame underneath until live Ailana has fully dissolved in over it
  useEffect(() => {
    if (phase !== "live") return;
    const timer = setTimeout(() => setIntroCovered(true), LIVE_DISSOLVE_MS + 100);
    return () => clearTimeout(timer);
  }, [phase]);

  // Fallback: if session is ready but video track never arrives, go live after timeout
  useEffect(() => {
    if (phase !== "loading" || !introOver || session.status !== "ready") return;
    const timer = setTimeout(() => setPhase("live"), 8000);
    return () => clearTimeout(timer);
  }, [phase, introOver, session.status]);
  // Mark first interaction for consent/recording purposes
  const markInteracted = useCallback(() => {
    if (!hasInteracted) setHasInteracted(true);
  }, [hasInteracted]);

  const handleSend = useCallback(
    (message: string) => {
      markInteracted();
      session.sendTextMessage(message);
    },
    [session, markInteracted]
  );

  const handleMicToggle = useCallback(() => {
    markInteracted();
    session.toggleMic();
  }, [session, markInteracted]);

  const handleSpeakerToggle = useCallback(() => {
    session.toggleSpeaker();
  }, [session]);

  const isLive = phase === "live";
  const isLoading = phase === "loading";
  const isError = session.status === "error";
  const isAutoRetrying = isError && session.retryCount <= 2;

  const handleExpandOpen = useCallback(() => {
    setIsExpanded(true);
    trackAilanaEvent("modal_opened");
  }, []);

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
            session.isSpeaking && isLive
              ? "ring-2 ring-brand-blue/40 ring-offset-0"
              : ""
          } transition-shadow duration-300`}
        >
          {/* Static fallback image — only if the intro video can't play */}
          {introState === "failed" && !isLive && <Image
            src="/friendly_ai_avatar_v2.png"
            alt="Ailana — ConvergentAI AI Concierge"
            fill
            className="object-cover object-top"
          />}

          {/* Intro video plays while the live avatar connects; its last frame stays put until
              live Ailana has dissolved in over it, so nothing behind it ever shows through */}
          {introState !== "failed" && (
            <GreetingVideo
              src="/ailana_intro.mp4"
              isVisible={!introCovered}
              onEnded={() => setIntroState("ended")}
              onFailed={() => setIntroState("failed")}
            />
          )}

          {/* Intro finished before Ailana is ready: hold the last frame with a quiet status */}
          {isLoading && introState === "ended" && !isError && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/60 text-white/80 text-xs font-medium" role="status">
              <span className="w-1.5 h-1.5 rounded-full bg-brand-teal animate-pulse" />
              Connecting to Ailana...
            </div>
          )}

          {/* Logo loader — only if the intro video can't play */}
          {isLoading && introState === "failed" && !isError && <LogoLoader />}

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

          {/* Live video — dissolves in from soft-focus over the intro's last frame, so her face
              blends from the recording into the live avatar */}
          <video
            ref={liveVideoRef}
            autoPlay
            playsInline
            onLoadedData={() => setLiveFrameReady(true)}
            onPlaying={() => setLiveFrameReady(true)}
            className={`absolute inset-0 w-full h-full object-contain transition-[opacity,filter,transform] duration-1000 ease-in-out ${
              isLive
                ? "opacity-100 [filter:blur(0px)] [transform:scale(1)]"
                : "opacity-0 [filter:blur(8px)] [transform:scale(1.03)]"
            }`}
          />

          {/* Error state — never shown over the intro while it plays */}
          {introOver && isError && !isAutoRetrying && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm z-10 px-6 text-center">
              <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center mb-3">
                <svg className="w-6 h-6 text-white/70" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                </svg>
              </div>
              <p className="text-sm font-medium text-white mb-1">
                Ailana is temporarily unavailable
              </p>
              <p className="text-xs text-white/60 mb-4">
                You can still schedule a demo or try again shortly.
              </p>
              <div className="flex items-center gap-3">
                <a
                  href={SCHEDULE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-teal text-white text-xs font-semibold cursor-pointer hover:brightness-110 transition-all"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Schedule a Demo
                </a>
                <button
                  type="button"
                  onClick={session.retry}
                  className="px-4 py-2 rounded-lg bg-white/10 text-white text-xs font-medium cursor-pointer hover:bg-white/20 transition-all"
                >
                  Try again
                </button>
              </div>
            </div>
          )}

          {/* Auto-retry indicator */}
          {introOver && isError && isAutoRetrying && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 backdrop-blur-[2px] z-10">
              <div className="w-8 h-8 border-2 border-brand-blue/30 border-t-brand-blue rounded-full animate-spin" role="status" aria-label="Reconnecting" />
              <p className="mt-3 text-xs text-white/70 font-medium">
                Reconnecting...
              </p>
            </div>
          )}

          {/* Speaking indicator glow at bottom of video */}
          {isLive && session.isSpeaking && (
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-brand-blue/60 to-transparent animate-pulse" aria-hidden="true" />
          )}

          {/* Live badge */}
          <div className="absolute top-3 left-3 z-20">
            <LiveBadge variant="live" />
          </div>
        </div>

        {/* Input + controls */}
        <div className="border-t border-white/[0.06]">
          <AvatarInput
            onSend={handleSend}
            onMicToggle={handleMicToggle}
            onSpeakerToggle={handleSpeakerToggle}
            onExpand={handleExpandOpen}
            onResources={handleResourcesOpen}
            isMicActive={session.isMicEnabled}
            micReady={isLive && session.status === "ready"}
            micError={session.micError}
            isSpeakerMuted={session.isSpeakerMuted}
            resourceCount={session.panelResources.length}
            disabled={isError && !isAutoRetrying}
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
            onMicToggle={handleMicToggle}
            onSpeakerToggle={handleSpeakerToggle}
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
