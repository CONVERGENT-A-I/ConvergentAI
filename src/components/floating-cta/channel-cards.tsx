"use client";

/**
 * Section 0 first screen (S0-24 / S0-25 / S0-26) — shown only when the backend runs with SECTION_0_ENABLED.
 *
 * - Consent bar with "Got it" dismiss button (visual only; consent is recorded on channel tap).
 * - "SWITCH TO:" pill buttons: Avatar · Voice · Text · Loan Officer.
 * - The microphone stays off until a pill is tapped. The tap is the consent: two consent events
 *   (AI engagement + recording) are recorded through POST /api/consent, and the backend is told the
 *   channel (`SYSTEM_CHANNEL_CHOSEN:<mode>`) so Ailana asks the intent question once.
 */
import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useChat, useRoomContext } from "@livekit/components-react";
import { RoomEvent } from "livekit-client";
import { Video, Phone, MessageCircle, Headset, X, Info, Home } from "lucide-react";
import type { PendingMode } from "./types";

export interface Section0Lender {
  name: string | null;
  nmls: string | null;
  phone: string | null;
  branchUrl: string | null;
  hours: string | null;
}

/** Approved by David (Nov 2026) — word for word. */
export const ON_SCREEN_CONSENT_LINE =
  "Ailana is an AI assistant, not a person. By choosing an option, you agree to talk with Ailana and that this conversation, including video, voice and chat, is recorded for quality and compliance.";

type CardId = "video" | "voice" | "text" | "loan-officer";

const CARDS: Array<{ id: CardId; mode: PendingMode; label: string; icon: React.ReactNode; isLoanOfficer?: boolean }> = [
  { id: "video", mode: "video", label: "Avatar", icon: <Video className="h-3.5 w-3.5" /> },
  { id: "voice", mode: "voice", label: "Voice", icon: <Phone className="h-3.5 w-3.5" /> },
  { id: "text", mode: "avatar-chat", label: "Text", icon: <MessageCircle className="h-3.5 w-3.5" /> },
  { id: "loan-officer", mode: "loan-officer", label: "Loan Officer", icon: <Headset className="h-3.5 w-3.5" />, isLoanOfficer: true },
];

const CALLBACK_MESSAGE = "I'd like to request a call back from a loan officer.";

function backendUrl(): string {
  return (
    process.env.NEXT_PUBLIC_BACKEND_URL ||
    (process.env.NODE_ENV === "development" ? "http://localhost:3001" : "")
  );
}

/** Tell the backend which card was tapped and record the two consents. Never blocks the borrower. */
async function announceChannel(room: ReturnType<typeof useRoomContext>, mode: PendingMode): Promise<void> {
  try {
    const payload = new TextEncoder().encode(JSON.stringify({ message: `SYSTEM_CHANNEL_CHOSEN:${mode}` }));
    await room.localParticipant.publishData(payload, { topic: "lk-chat", reliable: true });
  } catch (e) {
    console.warn("[section0-ui] Failed to send SYSTEM_CHANNEL_CHOSEN:", e);
  }
  try {
    await fetch(`${backendUrl()}/api/consent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomName: room.name, channel: mode }),
    });
    console.log(`[section0-ui] consent recorded (channel=${mode})`);
  } catch (e) {
    console.warn("[section0-ui] Failed to record consent:", e);
  }
}

/** The card the greeting is naming right now (backend SYSTEM_CARD_HIGHLIGHT). */
function useCardHighlight(): CardId | null {
  const room = useRoomContext();
  const [card, setCard] = useState<CardId | null>(null);
  useEffect(() => {
    const onData = (payload: Uint8Array) => {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(payload));
        if (parsed?.message === "SYSTEM_CARD_HIGHLIGHT") setCard((parsed.card as CardId | null) ?? null);
      } catch {
        /* not JSON */
      }
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => {
      room.off(RoomEvent.DataReceived, onData);
    };
  }, [room]);
  return card;
}

interface ChannelCardsProps {
  lender: Section0Lender | null;
  /** Called after the tap was announced; the parent switches the channel (and the mic for voice / video). */
  onChosen: (mode: PendingMode) => void;
}

export function ChannelCards({ lender: _lender, onChosen }: ChannelCardsProps) {
  const room = useRoomContext();
  const highlighted = useCardHighlight();
  const chosenRef = useRef(false);
  const [consentDismissed, setConsentDismissed] = useState(false);

  const choose = (mode: PendingMode, then?: () => void) => {
    if (chosenRef.current) return;
    chosenRef.current = true;
    void announceChannel(room, mode).then(() => then?.());
    onChosen(mode);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16 }}
      className="absolute inset-x-0 bottom-0 z-40 px-4 pb-4 pt-10 bg-gradient-to-t from-black via-black/90 to-transparent"
    >
      {/* Consent bar — dismissed by "Got it"; channel tap still records consent on the backend */}
      <AnimatePresence>
        {!consentDismissed && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="flex items-center gap-3 mb-3 px-3 py-2.5 rounded-xl bg-[#141922] border border-white/10 max-w-2xl mx-auto"
          >
            <Info className="h-4 w-4 text-gray-400 shrink-0" />
            <p className="flex-1 text-xs text-gray-300 leading-snug">
              This conversation is recorded for quality and compliance.{" "}
              <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline text-[#00b4d8] hover:text-white">
                Privacy policy
              </a>
            </p>
            <button
              type="button"
              onClick={() => setConsentDismissed(true)}
              className="shrink-0 px-4 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-600 text-white text-xs font-semibold transition-colors"
            >
              Got it
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* SWITCH TO: pills */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className="text-[9px] sm:text-[10px] font-bold tracking-[0.15em] text-gray-400 uppercase mr-1">
          Switch to:
        </span>
        {CARDS.map((c) => {
          const lit = highlighted === c.id;
          return (
            <motion.button
              key={c.id}
              type="button"
              onClick={() => choose(c.mode)}
              animate={{ scale: lit ? 1.05 : 1 }}
              transition={{ type: "spring", stiffness: 300, damping: 20 }}
              aria-label={c.label}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors ${
                lit
                  ? c.isLoanOfficer
                    ? "border-emerald-500 bg-emerald-600/80 text-white shadow-[0_0_16px_rgba(16,185,129,0.4)]"
                    : "border-blue-500 bg-blue-500 text-white shadow-[0_0_16px_rgba(59,130,246,0.4)]"
                  : c.isLoanOfficer
                    ? "border-emerald-600/40 bg-emerald-900/20 text-emerald-400 hover:bg-emerald-800/30 hover:border-emerald-500/60"
                    : "border-white/15 bg-white/5 text-gray-300 hover:bg-white/10 hover:border-white/30"
              }`}
            >
              <span className={c.isLoanOfficer && !lit ? "text-emerald-400" : ""}>{c.icon}</span>
              {c.label}
            </motion.button>
          );
        })}
      </div>
    </motion.div>
  );
}

/** "Other ways to reach us": lender phone, branch locator, hours, and a callback request. */
export function OtherWaysToReachUs({
  lender,
  onRequestCallback,
}: {
  lender: Section0Lender | null;
  onRequestCallback: () => void;
}) {
  const [open, setOpen] = useState(false);
  const missing = (label: string) => <span className="italic text-amber-300">[{label} to be added]</span>;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[10px] sm:text-xs underline text-gray-300 hover:text-white"
      >
        Other ways to reach us
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 px-4"
            onClick={() => setOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-sm rounded-2xl border border-white/10 bg-[#0B0F19] p-5 text-left text-sm text-gray-200 shadow-2xl"
              role="dialog"
              aria-label="Other ways to reach us"
            >
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="absolute right-3 top-3 text-gray-400 hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
              <h4 className="mb-3 text-base font-bold text-white">
                Other ways to reach {lender?.name || "us"}
              </h4>
              <dl className="space-y-2">
                <div>
                  <dt className="text-xs text-gray-400">Phone</dt>
                  <dd>
                    {lender?.phone ? (
                      <a href={`tel:${lender.phone.replace(/[^\d+]/g, "")}`} className="text-[#00b4d8] underline">
                        {lender.phone}
                      </a>
                    ) : (
                      missing("phone")
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-400">Branch locator</dt>
                  <dd>
                    {lender?.branchUrl ? (
                      <a href={lender.branchUrl} target="_blank" rel="noopener noreferrer" className="text-[#00b4d8] underline">
                        Find a branch
                      </a>
                    ) : (
                      missing("branch locator link")
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-400">Hours</dt>
                  <dd>{lender?.hours || missing("hours")}</dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onRequestCallback();
                }}
                className="mt-4 w-full rounded-xl bg-[#00b4d8] px-4 py-2.5 text-sm font-bold text-black hover:bg-[#00b4d8]/90"
              >
                Request a call back
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/**
 * Footer for the whole Section 0 session (replaces the demo trust footer only with the flag on).
 * Rendered inside the LiveKit room.
 */
export function Section0Footer({ lender, showOtherWays }: { lender: Section0Lender | null; showOtherWays: boolean }) {
  const { send } = useChat();
  const onRequestCallback = () => void send(CALLBACK_MESSAGE).catch(console.error);
  return (
    <div className="shrink-0 px-3 py-1.5 md:py-2 flex flex-col items-center gap-0.5 text-[9px] sm:text-[10px] text-gray-400 bg-[#07090f] border-t border-white/15">
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
        <span className="flex items-center gap-1">
          <Home className="h-2.5 w-2.5 sm:h-3 sm:w-3 shrink-0" />
          Equal Housing Lender · AI-assisted process · NMLS #
          {lender?.nmls ?? <span className="italic text-amber-300">[number to be added]</span>}
        </span>
        {showOtherWays && (
          <>
            <span className="h-3 w-px bg-white/20 hidden sm:block" />
            <OtherWaysToReachUs lender={lender} onRequestCallback={onRequestCallback} />
          </>
        )}
      </div>
      <div className="flex items-center gap-1">
        <span>Ailana is an AI assistant, not a licensed loan officer</span>
        <span>·</span>
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline hover:text-white transition-colors">
          Privacy policy
        </a>
      </div>
    </div>
  );
}
