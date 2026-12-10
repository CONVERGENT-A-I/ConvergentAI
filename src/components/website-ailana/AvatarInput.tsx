"use client";

import { useState, useRef, useCallback } from "react";
import { Mic, Volume2, VolumeX, FileText } from "lucide-react";

interface AvatarInputProps {
  onSend?: (message: string) => void;
  onMicToggle?: () => void;
  onSpeakerToggle?: () => void;
  onExpand?: () => void;
  onResources?: () => void;
  isMicActive?: boolean;
  isSpeakerMuted?: boolean;
  resourceCount?: number;
  disabled?: boolean;
}

export function AvatarInput({
  onSend,
  onMicToggle,
  onSpeakerToggle,
  onExpand,
  onResources,
  isMicActive = false,
  isSpeakerMuted = false,
  resourceCount = 0,
  disabled = false,
}: AvatarInputProps) {
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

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
    <div className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-2">
      <input
        ref={inputRef}
        type="text"
        placeholder="Or type your question..."
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        className="flex-1 bg-white/[0.06] border border-white/10 rounded-full px-4 py-2.5 text-sm text-white placeholder:text-text-muted focus:outline-none focus:border-brand-blue/50 focus:ring-1 focus:ring-brand-blue/30 transition-all disabled:opacity-50 cursor-text"
      />

      {/* Mic button */}
      <button
        type="button"
        onClick={onMicToggle}
        disabled={disabled}
        className={`p-2.5 rounded-full transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          isMicActive
            ? "bg-brand-blue text-white shadow-[0_0_12px_rgba(36,53,243,0.4)]"
            : "bg-white/[0.06] text-text-secondary hover:bg-white/[0.12] hover:text-white"
        }`}
        aria-label={isMicActive ? "Mute microphone" : "Unmute microphone"}
      >
        <Mic className="w-4 h-4" />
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
  );
}
