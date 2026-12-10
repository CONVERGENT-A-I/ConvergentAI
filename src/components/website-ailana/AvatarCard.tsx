"use client";

import { useState, useRef, useEffect, useCallback, lazy, Suspense } from "react";
import Image from "next/image";
import { Calendar } from "lucide-react";
import { LiveBadge } from "./LiveBadge";
import { AvatarInput } from "./AvatarInput";
import { LogoLoader } from "./LogoLoader";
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

export function AvatarCard() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isResourcesOpen, setIsResourcesOpen] = useState(false);
  const [phase, setPhase] = useState<CardPhase>("loading");
  const [hasInteracted, setHasInteracted] = useState(false);

  const liveVideoRef = useRef<HTMLVideoElement>(null);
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
  }, [phase, session]);

  // Go live once the session is ready and video track is attached
  useEffect(() => {
    if (phase === "loading" && session.status === "ready" && session.hasVideoTrack) {
      setPhase("live");
    }
  }, [phase, session.status, session.hasVideoTrack]);

  // Fallback: if session is ready but video track never arrives, go live after timeout
  useEffect(() => {
    if (phase !== "loading" || session.status !== "ready") return;
    const timer = setTimeout(() => {
      if (phase === "loading") setPhase("live");
    }, 8000);
    return () => clearTimeout(timer);
  }, [phase, session.status]);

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
          {/* Static fallback image (always rendered, behind everything) */}
          <Image
            src="/friendly_ai_avatar_v2.png"
            alt="Ailana — ConvergentAI AI Concierge"
            fill
            className="object-cover object-top"
            priority
          />

          {/* Logo loader — shows until Ailana's live avatar connects */}
          {isLoading && !isError && <LogoLoader />}

          {/* Solid background — hides fallback image behind avatar when live */}
          <div
            className={`absolute inset-0 bg-[#0a0f1e] transition-opacity duration-700 ${
              isLive ? "opacity-100" : "opacity-0"
            }`}
            aria-hidden="true"
          />

          {/* Live video element — object-contain matches CTA LemonSlice rendering */}
          <video
            ref={liveVideoRef}
            autoPlay
            playsInline
            className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-700 ${
              isLive ? "opacity-100" : "opacity-0"
            }`}
          />

          {/* Error state */}
          {isError && !isAutoRetrying && (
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
          {isError && isAutoRetrying && (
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
