"use client";

import { useRef, useState, useEffect } from "react";
import { Volume2 } from "lucide-react";
import { trackAilanaEvent } from "@/lib/website-ailana-analytics";

interface GreetingVideoProps {
  src: string;
  isVisible: boolean;
  onEnded: () => void;
  onFailed: () => void;
}

// The intro file is portrait (9:16). object-contain shows all of it at full card height on every
// screen size, and a blurred copy fills the sides, matching how the live avatar is shown.
export function GreetingVideo({ src, isVisible, onEnded, onFailed }: GreetingVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const backdropRef = useRef<HTMLVideoElement>(null);
  const [isMuted, setIsMuted] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;

    const start = async () => {
      backdropRef.current?.play().catch(() => {});
      try {
        video.muted = false;
        await video.play();
      } catch {
        // Browsers block autoplay with sound until the visitor interacts with the page.
        try {
          video.muted = true;
          await video.play();
          if (!cancelled) setIsMuted(true);
        } catch {
          if (!cancelled) onFailed();
          return;
        }
      }
      trackAilanaEvent("greeting_started", { muted: video.muted });
    };

    start();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUnmute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    setIsMuted(false);
  };

  const handleEnded = () => {
    setIsMuted(false); // nothing left to unmute — hide the "Tap for sound" button
    trackAilanaEvent("greeting_ended");
    onEnded();
  };

  return (
    <div
      className={`absolute inset-0 transition-opacity duration-700 ${
        isVisible ? "opacity-100" : "opacity-0 pointer-events-none"
      }`}
    >
      <div className="absolute inset-0 bg-[#0a0f1e]" aria-hidden="true" />
      <video
        ref={backdropRef}
        src={src}
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl brightness-75"
      />
      <div className="absolute inset-0 bg-black/30" aria-hidden="true" />
      <video
        ref={videoRef}
        src={src}
        playsInline
        preload="auto"
        onEnded={handleEnded}
        onError={onFailed}
        className="absolute inset-0 w-full h-full object-contain"
      />

      {isMuted && isVisible && (
        <button
          type="button"
          onClick={handleUnmute}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-4 py-2 rounded-full bg-black/60 backdrop-blur-sm text-white text-xs font-semibold cursor-pointer hover:bg-black/75 transition-all"
        >
          <Volume2 className="w-4 h-4" />
          Tap for sound
        </button>
      )}
    </div>
  );
}
