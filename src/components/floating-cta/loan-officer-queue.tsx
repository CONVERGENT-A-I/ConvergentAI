import React, { useMemo } from "react";
import { motion } from "framer-motion";
import { Headset, Loader2, Phone } from "lucide-react";

export interface LoanOfficerQueueDisplay {
  queueName: string;
  queueNumber: string | null;
}

/** Split the SIP participant label `queue_name (7005)` into UI fields. */
export function parseLoanOfficerQueueDisplay(
  value: string | null
): LoanOfficerQueueDisplay {
  const cleaned = (value || "")
    .replace(/^sip[_-]*/i, "")
    .trim();
  const match = cleaned.match(/^(.*?)\s*\((\d+)\)\s*$/);
  const rawQueueName = (match?.[1] || cleaned || "Assigned Loan Officer Queue").trim();
  const queueName = rawQueueName
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (lower === "communitymtg") return "Community MTG";
      if (part.length <= 3) return part.toUpperCase();
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(" ");

  return {
    queueName,
    queueNumber: match?.[2] || null,
  };
}

interface LoanOfficerQueueUIProps {
  /**
   * Stage 6 Phase 1: Ailana keeps talking while the loan officers ring, so the screen shows a
   * plain connection status ("Connecting you with a loan officer") instead of a hold-queue look.
   */
  stage6?: boolean;
  /** LiveAgent R1 (LA-211): true once the backend says officers are being rung. Never set with the flag off. */
  ringing?: boolean;
}

export function LoanOfficerQueueUI({ stage6 = false, ringing = false }: LoanOfficerQueueUIProps = {}) {
  const beams = useMemo(() => {
    return Array.from({ length: 5 }, (_, i) => ({
      id: i,
      maxHeight: 20 + Math.random() * 25,
      duration: 0.8 + Math.random() * 0.6,
    }));
  }, []);

  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-gradient-to-br from-[#0B0F19] to-[#01142e]">
      <div className="relative mb-8">
        <div className="absolute inset-0 rounded-full border-2 border-[#00b4d8]/20 animate-[ping_3s_ease-in-out_infinite]" />
        <div className="absolute inset-[-20px] rounded-full border border-[#00b4d8]/10 animate-[ping_4s_ease-in-out_infinite]" />
        <div className="h-24 w-24 rounded-full border-2 border-[#00b4d8]/40 bg-black/60 flex items-center justify-center backdrop-blur-md shadow-[0_0_50px_rgba(0,180,216,0.2)]">
          <Headset className="w-10 h-10 text-[#00b4d8] animate-pulse" />
        </div>
      </div>
      <h3 className="text-xl font-bold text-white mb-2 tracking-tight">
        {stage6 || ringing ? "Connecting you with a loan officer" : "Connecting to Loan Officer"}
      </h3>
      <div className="flex items-center gap-2 mb-8">
        <Loader2 className="w-4 h-4 text-[#00b4d8]/70 animate-spin" />
        {/* LA-211: no countdown or wait-time promise while ringing */}
        {(ringing || !stage6) && (
          <p className="text-[#00b4d8]/70 text-sm max-w-xs text-center font-medium">
            {ringing ? "Ailana is staying with you." : "You're in the queue..."}
          </p>
        )}
      </div>
      {!stage6 && (<>

      {/* Decorative equalizer for hold music */}
      <div className="flex items-center justify-center gap-1.5 opacity-80 mb-12">
        {beams.map((beam) => (
          <motion.div
            key={`eq-${beam.id}`}
            className="w-1.5 bg-[#00b4d8] rounded-full"
            animate={{
              height: [10, beam.maxHeight],
            }}
            transition={{
              duration: beam.duration,
              repeat: Infinity,
              repeatType: "reverse",
              ease: "easeInOut",
            }}
          />
        ))}
      </div>
      <div className="flex justify-center opacity-40">
        <p className="text-[10px] text-[#00b4d8] uppercase tracking-[0.3em] font-bold">
          Your call is important to us
        </p>
      </div>
      </>)}
    </div>
  );
}

interface LoanOfficerLiveUIProps {
  mloName: string | null;
  callSeconds: number;
  /** LiveAgent R1 (LA-207/211): the officer who answered. Only sent with the flag on. */
  agentName?: string | null;
  agentNmls?: string | null;
}

export function LoanOfficerLiveUI({ mloName, callSeconds, agentName = null, agentNmls = null }: LoanOfficerLiveUIProps) {
  const formatTime = (totalSeconds: number) => {
    const hh = Math.floor(totalSeconds / 3600);
    const mm = Math.floor((totalSeconds % 3600) / 60);
    const ss = totalSeconds % 60;
    return `${hh > 0 ? hh.toString().padStart(2, "0") + ":" : ""}${mm
      .toString()
      .padStart(2, "0")}:${ss.toString().padStart(2, "0")}`;
  };

  const queue = parseLoanOfficerQueueDisplay(mloName);
  const hasOfficer = Boolean(agentName || agentNmls);
  const initials = agentName
    ? agentName.split(/\s+/).filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase()
    : queue.queueName.substring(0, 2).toUpperCase();

  const beams = useMemo(() => {
    return Array.from({ length: 12 }, (_, i) => ({
      id: i,
      maxHeight: 15 + Math.random() * 30,
      duration: 0.4 + Math.random() * 0.4,
    }));
  }, []);

  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center bg-gradient-to-br from-[#0B0F19] to-[#01142e]">
      <div className="w-full bg-[#00b4d8]/10 border-b border-[#00b4d8]/20 py-2.5 px-4 flex items-center justify-center gap-2 backdrop-blur-sm">
        <div className="w-2 h-2 rounded-full bg-[#00b4d8] animate-pulse shadow-[0_0_8px_rgba(0,180,216,0.8)]" />
        <span className="text-[#00b4d8] text-[11px] font-bold uppercase tracking-[0.2em]">
          Live Call
        </span>
        <span className="text-[#00b4d8]/50 mx-2">•</span>
        <span className="text-[#00b4d8]/90 font-mono text-sm tracking-wide">
          {formatTime(callSeconds)}
        </span>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center w-full px-6 gap-10">
        <div className="flex flex-col items-center gap-4">
          <div className="relative">
            {/* Active rings */}
            <div className="absolute inset-[-10px] rounded-full border border-[#00b4d8]/30 animate-[ping_2s_ease-in-out_infinite]" />
            <div className="absolute inset-[-20px] rounded-full border border-[#00b4d8]/10 animate-[ping_3s_ease-in-out_infinite]" />
            <div className="h-28 w-28 rounded-full bg-gradient-to-br from-[#00b4d8]/20 to-[#023e8a]/20 border-2 border-[#00b4d8]/50 flex items-center justify-center shadow-[0_0_40px_rgba(0,180,216,0.25)] backdrop-blur-md">
              <span className="text-3xl font-black text-[#00b4d8] tracking-tighter">
                {initials}
              </span>
            </div>
            <div className="absolute bottom-0 right-0 w-7 h-7 bg-[#0B0F19] rounded-full flex items-center justify-center">
              <div className="w-5 h-5 bg-[#00b4d8] rounded-full flex items-center justify-center shadow-[0_0_10px_rgba(0,180,216,0.5)]">
                <Phone className="w-3 h-3 text-[#0B0F19]" />
              </div>
            </div>
          </div>
          {hasOfficer ? (
            <div className="text-center">
              <h2 className="text-2xl font-bold text-white tracking-tight">
                {agentName ? `Connected with ${agentName}` : "Connected with your loan officer"}
              </h2>
              <p className="text-[#00b4d8]/80 text-sm font-medium mt-1">
                Licensed Mortgage Loan Officer
              </p>
              {agentNmls && (
                <p className="text-white/60 text-xs font-mono mt-2">
                  NMLS #{agentNmls}
                </p>
              )}
            </div>
          ) : (
            <div className="text-center">
              <h2 className="text-2xl font-bold text-white tracking-tight">
                {queue.queueName}
              </h2>
              <p className="text-[#00b4d8]/80 text-sm font-medium mt-1">
                Licensed Mortgage Loan Officer Queue
              </p>
              {queue.queueNumber && (
                <p className="text-white/60 text-xs font-mono mt-2">
                  Queue number: {queue.queueNumber}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Audio Visualizer */}
        <div className="flex items-center justify-center gap-1.5 h-12 w-full max-w-[200px]">
          {beams.map((beam) => (
            <motion.div
              key={`live-eq-${beam.id}`}
              className="w-1.5 bg-[#00b4d8] rounded-full"
              animate={{
                height: [4, beam.maxHeight],
              }}
              transition={{
                duration: beam.duration,
                repeat: Infinity,
                repeatType: "reverse",
                ease: "easeInOut",
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
