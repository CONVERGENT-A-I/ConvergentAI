"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import { trackAilanaEvent } from "@/lib/website-ailana-analytics";

interface GreetingVideoProps {
  src: string;
  onEnded: () => void;
  isVisible: boolean;
  className?: string;
}

export function GreetingVideo({ src, onEnded, isVisible, className = "" }: GreetingVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [needsInteraction, setNeedsInteraction] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVisible) return;

    const tryAutoplay = async () => {
      try {
        video.muted = true;
        await video.play();
        setHasStarted(true);
        trackAilanaEvent("greeting_started");
      } catch {
        setNeedsInteraction(true);
      }
    };

    tryAutoplay();
  }, [isVisible]);

  const handleInteractionPlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    video.play().then(() => {
      setHasStarted(true);
      setNeedsInteraction(false);
      trackAilanaEvent("greeting_started");
    }).catch(() => {
      video.muted = true;
      video.play().then(() => {
        setHasStarted(true);
        setNeedsInteraction(false);
        trackAilanaEvent("greeting_started");
      });
    });
  }, []);

  const handleEnded = useCallback(() => {
    onEnded();
  }, [onEnded]);

  return (
    <div className={`absolute inset-0 ${className}`}>
      <video
        ref={videoRef}
        src={src}
        playsInline
        preload="auto"
        onEnded={handleEnded}
        className={`w-full h-full object-cover transition-opacity duration-500 ${
          isVisible ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      />

      {/* Click-to-play fallback if autoplay is blocked */}
      {needsInteraction && !hasStarted && (
        <button
          type="button"
          onClick={handleInteractionPlay}
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/60 backdrop-blur-sm cursor-pointer transition-all hover:bg-black/50"
          aria-label="Play greeting video"
        >
          <div className="w-14 h-14 rounded-full bg-brand-blue/90 flex items-center justify-center shadow-lg shadow-brand-blue/30">
            <svg className="w-6 h-6 text-white ml-1" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
          </div>
          <span className="text-sm font-medium text-white/90">Click to meet Ailana</span>
        </button>
      )}
    </div>
  );
}
