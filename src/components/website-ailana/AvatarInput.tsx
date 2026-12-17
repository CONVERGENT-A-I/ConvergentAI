"use client";

import { useState, useRef, useCallback } from "react";
import { Mic, Volume2, VolumeX, FileText } from "lucide-react";
import type { MicError } from "@/hooks/useWebsiteAilanaSession";

interface AvatarInputProps {
  onSend?: (message: string) => void;
  onMicToggle?: () => void;
  onSpeakerToggle?: () => void;
  onExpand?: () => void;
  onResources?: () => void;
  isMicActive?: boolean;
  /** False while the intro plays / Ailana connects: the mic can't do anything yet. */
  micReady?: boolean;
  micError?: MicError | null;
  isSpeakerMuted?: boolean;
  resourceCount?: number;
  disabled?: boolean;
}

const MIC_ERROR_TEXT: Record<MicError, string> = {
  denied:
    "Your browser blocked the microphone. Allow it from the icon in the address bar, then tap Speak to Ailana again, or type your question instead.",
  unavailable: "We couldn't find a working microphone. You can type your question instead.",
};

export function AvatarInput({
  onSend,
  onMicToggle,
  onSpeakerToggle,
  onExpand,
  onResources,
  isMicActive = false,
  micReady = true,
  micError = null,
  isSpeakerMuted = false,
  resourceCount = 0,
  disabled = false,
}: AvatarInputProps) {
  const [text, setText] = useState("");
  // Gentle pulse on the speak button until the visitor has tapped it once
  const [hasTappedMic, setHasTappedMic] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleMicClick = useCallback(() => {
    setHasTappedMic(true);
    onMicToggle?.();
  }, [onMicToggle]);

  const micDisabled = disabled || !micReady;

  const handleSubmit = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    onSend?.(trimmed);
    setText("");
    inputRef.current?.focus();
  }, [text, disabled, onSend]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSubmit();
      }
    },
    [handleSubmit]
  );

  return (
    <div className="px-2 sm:px-3 py-2">
    <div className="flex items-center gap-1.5 sm:gap-2">
      <input
        ref={inputRef}
        type="text"
        placeholder="Or type your question..."
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        className="flex-1 min-w-0 bg-white/[0.06] border border-white/10 rounded-full px-4 py-2.5 text-sm text-white placeholder:text-text-muted focus:outline-none focus:border-brand-blue/50 focus:ring-1 focus:ring-brand-blue/30 transition-all disabled:opacity-50 cursor-text"
      />

      {/* Speak button — labeled so visitors know to tap it to talk; the browser then asks for mic access */}
      <button
        type="button"
        onClick={handleMicClick}
        disabled={micDisabled}
        title={micReady ? undefined : "Ailana is getting ready..."}
        className={`relative shrink-0 flex items-center gap-1.5 px-3.5 py-2.5 rounded-full text-sm font-semibold whitespace-nowrap transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          isMicActive
            ? "bg-brand-blue text-white shadow-[0_0_12px_rgba(36,53,243,0.4)] hover:bg-brand-blue/85"
            : "bg-brand-teal text-[#04121a] hover:brightness-110 shadow-[0_0_14px_rgba(34,197,204,0.35)]"
        }`}
        aria-label={isMicActive ? "Listening. Tap to mute your microphone" : "Speak to Ailana"}
      >
        {!isMicActive && !hasTappedMic && !micDisabled && (
          <span className="absolute inset-0 rounded-full bg-brand-teal/60 animate-ping [animation-duration:2s] pointer-events-none" aria-hidden="true" />
        )}
        {isMicActive ? (
          <>
            <span className="relative w-2 h-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
            <span className="relative">Listening</span>
          </>
        ) : (
          <>
            <Mic className="relative w-4 h-4" aria-hidden="true" />
            <span className="relative">
              Speak<span className="hidden sm:inline"> to Ailana</span>
            </span>
          </>
        )}
      </button>

      {/* Speaker toggle */}
      <button
        type="button"
        onClick={onSpeakerToggle}
        disabled={disabled}
        className="p-2.5 rounded-full bg-white/[0.06] text-text-secondary hover:bg-white/[0.12] hover:text-white transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        aria-label={isSpeakerMuted ? "Unmute speaker" : "Mute speaker"}
      >
        {isSpeakerMuted ? (
          <VolumeX className="w-4 h-4" />
        ) : (
          <Volume2 className="w-4 h-4" />
        )}
      </button>

      {/* Resources button */}
      {resourceCount > 0 && (
        <button
          type="button"
          onClick={onResources}
          disabled={disabled}
          className="relative p-2.5 rounded-full bg-white/[0.06] text-text-secondary hover:bg-white/[0.12] hover:text-white transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          aria-label="Open resources panel"
        >
          <FileText className="w-4 h-4" />
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-brand-blue text-[10px] font-bold text-white px-1">
            {resourceCount}
          </span>
        </button>
      )}

      {/* Expand button — disabled until full-screen modal is implemented
      <button
        type="button"
        onClick={onExpand}
        disabled={disabled}
        className="p-2.5 rounded-full bg-white/[0.06] text-text-secondary hover:bg-white/[0.12] hover:text-white transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        aria-label="Expand to full screen"
      >
        <Maximize2 className="w-4 h-4" />
      </button>
      */}
    </div>

      {micError && !isMicActive && (
        <p className="mt-2 px-2 text-xs text-amber-200/90 leading-snug" role="alert">
          {MIC_ERROR_TEXT[micError]}
        </p>
      )}
    </div>
  );
}
