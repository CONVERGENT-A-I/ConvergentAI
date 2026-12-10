"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { X, Mic, Volume2, VolumeX, Send } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { LiveBadge } from "./LiveBadge";

interface ExpandedModalProps {
  isOpen: boolean;
  onClose: () => void;
  captionText?: string;
  isMicActive?: boolean;
  isSpeakerMuted?: boolean;
  onMicToggle?: () => void;
  onSpeakerToggle?: () => void;
  onSend?: (message: string) => void;
}

export function ExpandedModal({
  isOpen,
  onClose,
  captionText,
  isMicActive = false,
  isSpeakerMuted = false,
  onMicToggle,
  onSpeakerToggle,
  onSend,
}: ExpandedModalProps) {
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    },
    [onClose]
  );

  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      document.addEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "hidden";
      setTimeout(() => inputRef.current?.focus(), 100);
    }
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
      previousFocusRef.current?.focus();
    };
  }, [isOpen, handleKeyDown]);

  // Focus trap: Tab cycles within the modal
  const handleFocusTrap = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key !== "Tab" || !modalRef.current) return;
      const focusable = modalRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    []
  );

  const handleSendText = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend?.(trimmed);
    setText("");
    inputRef.current?.focus();
  }, [text, onSend]);

  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSendText();
      }
    },
    [handleSendText]
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={modalRef}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[200] flex flex-col bg-bg-primary/[0.97] backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Ailana conversation"
          onKeyDown={handleFocusTrap}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 sm:px-6 py-4">
            <div className="flex items-center gap-3">
              <LiveBadge variant="live" />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-white/[0.06] text-white hover:bg-white/[0.12] transition-all cursor-pointer"
              aria-label="Close expanded view"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Avatar video area — portrait aspect for LemonSlice avatar */}
          <div className="flex-1 flex items-center justify-center px-4 sm:px-6">
            <div className="relative aspect-[3/4] max-h-[70vh] rounded-2xl overflow-hidden bg-bg-card border border-white/[0.08]">
              <img
                src="/friendly_ai_avatar_v2.png"
                alt="Ailana"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          {/* Bottom: caption + text input + controls */}
          <div className="px-4 sm:px-6 pb-4 sm:pb-6 pt-3 space-y-3 max-w-4xl mx-auto w-full">
            {/* Latest caption */}
            {captionText && (
              <div className="text-center">
                <p className="text-sm text-text-secondary bg-white/[0.04] inline-block px-4 py-2 rounded-lg max-w-[90%]">
                  {captionText}
                </p>
              </div>
            )}

            {/* Text input + controls row */}
            <div className="flex items-center gap-2 sm:gap-3">
              <input
                ref={inputRef}
                type="text"
                placeholder="Type your question..."
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={handleInputKeyDown}
                className="flex-1 bg-white/[0.06] border border-white/10 rounded-full px-4 py-3 text-sm text-white placeholder:text-text-muted focus:outline-none focus:border-brand-blue/50 focus:ring-1 focus:ring-brand-blue/30 transition-all cursor-text"
              />

              <button
                type="button"
                onClick={handleSendText}
                disabled={!text.trim()}
                className="p-3 rounded-full bg-brand-blue text-white hover:bg-brand-blue/80 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                aria-label="Send message"
              >
                <Send className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={onMicToggle}
                className={`p-3 rounded-full transition-all cursor-pointer ${
                  isMicActive
                    ? "bg-brand-blue text-white shadow-[0_0_16px_rgba(36,53,243,0.4)]"
                    : "bg-white/[0.08] text-text-secondary hover:bg-white/[0.15] hover:text-white"
                }`}
                aria-label={isMicActive ? "Mute microphone" : "Unmute microphone"}
              >
                <Mic className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={onSpeakerToggle}
                className="p-3 rounded-full bg-white/[0.08] text-text-secondary hover:bg-white/[0.15] hover:text-white transition-all cursor-pointer"
                aria-label={isSpeakerMuted ? "Unmute speaker" : "Mute speaker"}
              >
                {isSpeakerMuted ? (
                  <VolumeX className="w-5 h-5" />
                ) : (
                  <Volume2 className="w-5 h-5" />
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-3 rounded-full bg-white/[0.08] text-text-secondary hover:bg-white/[0.15] hover:text-white transition-all cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
