"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import { useSearchParams } from "next/navigation";
import friendlyAvatar from "../../../public/friendly_ai_avatar_v2.png";
import { LiveKitRoom, RoomAudioRenderer } from "@livekit/components-react";
import {
  X,
  Phone,
  MessageCircle,
  Circle,
  Lock,
  ShieldAlert,
  RefreshCw,
  Bot,
  Video,
  Headset,
  ArrowRight,
  Clock,
  Sparkles,
  Check,
  SlidersHorizontal,
  Minus,
} from "lucide-react";
import "@livekit/components-styles";

// Extracted children components
import { FlowPhase, PendingMode } from "./types";
import { ActionButton } from "./action-button";
import { ComplianceGate } from "./compliance-gate";
import { ChannelCards, Section0Footer, type Section0Lender } from "./channel-cards";
import { RoomControls } from "./room-controls";
import { InRoomChatPanel } from "./in-room-chat-panel";
import { TranscriptOverlay } from "./transcript-overlay";
import { SuggestedCommands } from "./suggested-commands";
import { ContextualHelp } from "./contextual-help";
import { ActivityTracker } from "./activity-tracker";
import { MloDetector, EMPTY_LIVE_AGENT_INFO, type LiveAgentTransferInfo } from "./mlo-detector";
import { MloFailureListener } from "./mlo-failure-listener";
import { GoogleCalendarScheduler } from "./google-calendar-scheduler";
import { AgentReadinessCheck } from "./agent-readiness-check";
import { AvatarStatusListener, type AvatarStatus } from "./avatar-status-listener";
import { ChannelStartTrigger } from "./channel-start-trigger";
import { MloRequestBridge } from "./mlo-request-bridge";
import { ChatTranscriptRecorder } from "./chat-transcript-recorder";
import { MediaGuard } from "./media-guard";
import { LoanOfficerLiveUI, LoanOfficerQueueUI, parseLoanOfficerQueueDisplay } from "./loan-officer-queue";
import { NetworkQualityBanner } from "./network-quality-banner";
import { NetworkStrengthBars } from "./network-strength-bars";
import { LogoLoader } from "./logo-loader";
import { playConnectingSound, stopConnectingSound } from "../../utils/ui-sounds";

import { StageListener } from "./stage-listener";
import {
  AffordabilityPanelNew,
  type DataMode as AffordabilityDataMode,
  type TransactionType,
  type PanelValuesPayload,
} from "../affordability-panel-new";
import { AffordabilityPanelV2 } from "../affordability-panel-v2";
import { OtpVerificationModal } from "./otp-verification-modal";
import { ContactConfirmCard } from "./contact-confirm-card";
import VideoStage from "../video-stage";
import {
  saveSession,
  loadSession,
  clearSession,
  clearStaleOnRefresh,
  markTabAlive,
  isSessionRecoverable,
  type ChatEntry,
  type AilanaSessionSnapshot,
} from "../../lib/session-storage";
import { SessionRecoveryBanner } from "./session-recovery-banner";

export default function FloatingCTA() {
  const [isOpen, setIsOpen] = useState(false);
  const [hasAgreed, setHasAgreed] = useState(true);
  const [flowPhase, setFlowPhase] = useState<FlowPhase>("idle");
  const [isIntroComplete, setIsIntroComplete] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [lkUrl, setLkUrl] = useState<string | null>(null);
  const [isLkConnected, setIsLkConnected] = useState(false);
  const [isAgentReady, setIsAgentReady] = useState(false);
  const [pendingMode, setPendingMode] = useState<PendingMode>("video");
  // Section 0 first screen (S0-24/25/26) — set only when the backend runs with SECTION_0_ENABLED (from /api/get-token).
  const [section0Ui, setSection0Ui] = useState<{ lender: Section0Lender | null } | null>(null);
  // Stage 6 Phase 1 — set only when the backend runs with STAGE_6_ENABLED (from /api/get-token).
  const [stage6Ui, setStage6Ui] = useState(false);
  const [awaitingChannel, setAwaitingChannel] = useState(false); // channel cards showing, mic off
  const [micOnAfterCard, setMicOnAfterCard] = useState(false); // Voice / Video card tapped → mic on
  const freshStartRef = useRef(false); // a brand-new conversation (Ailana button / Start fresh), not a restore
  const awaitingChannelRef = useRef(false);
  useEffect(() => {
    awaitingChannelRef.current = awaitingChannel;
  }, [awaitingChannel]);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [roomName, setRoomName] = useState<string>("");
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [isIntroBlurring, setIsIntroBlurring] = useState(true);
  const [complianceChecked, setComplianceChecked] = useState(false);
  // Incremented each time a brand-new session starts — forces LiveKitRoom to fully remount
  const [sessionKey, setSessionKey] = useState(0);
  const [activeStage, setActiveStage] = useState<string>("1");
  const [borrowerProfile, setBorrowerProfile] = useState<any>(null);
  const [isAffordabilityPanelOpen, setIsAffordabilityPanelOpen] = useState<boolean>(false);
  const [hasSubmittedAus, setHasSubmittedAus] = useState<boolean>(false);
  const [isOtpModalOpen, setIsOtpModalOpen] = useState<boolean>(false);
  const [isContactConfirmVisible, setIsContactConfirmVisible] = useState<boolean>(false);
  const [panelClosedByUser, setPanelClosedByUser] = useState<boolean>(false);
  const isSubmittingAfterOtpRef = useRef<boolean>(false);

  // ── Session Persistence ──
  // hasRecoverableSession: shows the "Continue Session" banner when the user reopens the CTA
  const [hasRecoverableSession, setHasRecoverableSession] = useState<boolean>(false);
  const [recoverySnapshot, setRecoverySnapshot] = useState<AilanaSessionSnapshot | null>(null);
  const [activeRestoreSnapshot, setActiveRestoreSnapshot] = useState<AilanaSessionSnapshot | null>(null);
  const [restoredTranscript, setRestoredTranscript] = useState<ChatEntry[]>([]);
  // Accumulates all live chat turns so they can be saved with each snapshot
  const chatTranscriptRef = useRef<ChatEntry[]>([]);

  // ── Stable Affordability Panel Program Selections (PUR, REF, HEL) ──
  const apEligiblePrograms = useMemo<('conventional' | 'fha' | 'va' | 'usda')[]>(() => {
    const progs: ('conventional' | 'fha' | 'va' | 'usda')[] = ['conventional', 'fha'];
    const mr = borrowerProfile?.military_rural || borrowerProfile?.militaryRural;
    if (mr === 'military' || mr === 'both') progs.push('va');
    if (mr === 'rural' || mr === 'both') progs.push('usda');

    const mortgageType = (
      borrowerProfile?.current_mortgage_type ||
      borrowerProfile?.currentMortgageType ||
      borrowerProfile?.preferred_program ||
      ''
    ).toLowerCase();

    if (mortgageType.includes('va') && !progs.includes('va')) progs.push('va');
    if (mortgageType.includes('usda') && !progs.includes('usda')) progs.push('usda');
    return progs;
  }, [
    borrowerProfile?.military_rural,
    borrowerProfile?.militaryRural,
    borrowerProfile?.current_mortgage_type,
    borrowerProfile?.currentMortgageType,
    borrowerProfile?.preferred_program,
  ]);

  const apDefaultProgram = useMemo<'conventional' | 'fha' | 'va' | 'usda'>(() => {
    const mortgageType = (
      borrowerProfile?.current_mortgage_type ||
      borrowerProfile?.currentMortgageType ||
      borrowerProfile?.preferred_program ||
      ''
    ).toLowerCase();

    if (mortgageType.includes('fha')) return 'fha';
    if (mortgageType.includes('va')) return 'va';
    if (mortgageType.includes('usda')) return 'usda';
    if (mortgageType.includes('conv')) return 'conventional';

    // Never chosen by score, service history or area (Item 34).

    return 'conventional';
  }, [
    borrowerProfile?.current_mortgage_type,
    borrowerProfile?.currentMortgageType,
    borrowerProfile?.preferred_program,
  ]);

  const [isFallbackMode, setIsFallbackMode] = useState(false);
  const [avatarFallbackReason, setAvatarFallbackReason] = useState<"capacity" | "failed" | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<string>("");
  const [isOffline, setIsOffline] = useState(false);
  const [showEndCallConfirm, setShowEndCallConfirm] = useState(false);
  const [showInactivityPrompt, setShowInactivityPrompt] = useState(false);
  const [inactivityCountdown, setInactivityCountdown] = useState(10);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showLoanOfficerComingSoon, setShowLoanOfficerComingSoon] =
    useState(false);

  // --- Loan Officer zip routing + early-alert ---
  const [loanOfficerZip, setLoanOfficerZip] = useState<string>("");
  const [loanOfficerCity, setLoanOfficerCity] = useState<string>("");
  const [zipDetecting, setZipDetecting] = useState(false);
  const [zipAutoFailed, setZipAutoFailed] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
  const [zipChecking, setZipChecking] = useState(false);
  const [zipStatus, setZipStatus] = useState<{ ok: boolean; state: string | null; count: number; location: string | null } | null>(null);
  const [mloUnsupported, setMloUnsupported] = useState(false);
  const [showCalendarScheduler, setShowCalendarScheduler] = useState(false);
  const [scheduleQueue, setScheduleQueue] = useState<{ queueName: string | null; queueNumber: string | null } | null>(null);
  const [showScheduleNotice, setShowScheduleNotice] = useState(false);
  const [mloAvailabilityChecking, setMloAvailabilityChecking] = useState(false);
  const [conversationalScheduling, setConversationalScheduling] = useState(false);

  const autoDetectedZipRef = useRef<string>("");
  // Stage 6: set by MloRequestBridge (inside the room) — asks Ailana to confirm the ZIP before a transfer.
  const mloRequestRef = useRef<(() => Promise<boolean>) | null>(null);
  const lastManualZipAlertRef = useRef<string>("");
  const zipWasManuallyEditedRef = useRef<boolean>(false);
  const introVideoRef = useRef<HTMLVideoElement>(null);
  const connectionTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const inactivityTimerRef = useRef<NodeJS.Timeout | null>(null);
  const inactivityWatchdogRef = useRef<NodeJS.Timeout | null>(null);
  const inactivityCountdownIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastActivityAtRef = useRef<number>(Date.now());
  const hasOpenedRef = useRef(false);
  const searchParams = useSearchParams();

  // Suppress harmless internal LiveKit warnings that cause Next.js error overlays in dev mode during widget lifecycle
  useEffect(() => {
    if (typeof window === "undefined") return;
    const originalError = console.error;
    console.error = (...args: any[]) => {
      if (
        typeof args[0] === "string" &&
        (args[0].includes("Tried to add a track for a participant, that's not present") ||
          args[0].includes("Unknown DataChannel error"))
      ) {
        return; // Ignore
      }
      originalError.apply(console, args);
    };
    return () => {
      console.error = originalError;
    };
  }, []);

  // Handle avatar status messages from the backend
  const handleAvatarStatus = useCallback((status: AvatarStatus, detail?: string) => {
    if (status === "connected") {
      // Avatar connected — clear any fallback state
      setIsFallbackMode(false);
      setAvatarFallbackReason(null);
      setConnectionStatus("");
    } else if (status === "capacity") {
      // Avatar at concurrent capacity — show fallback banner
      setIsFallbackMode(true);
      setAvatarFallbackReason("capacity");
      setConnectionStatus("Avatar at capacity — using voice mode");
      // Auto-dismiss the banner after 8 seconds
      setTimeout(() => setIsFallbackMode(false), 8000);
    } else if (status === "failed") {
      // Avatar connection failed after retries — brief informational toast
      setIsFallbackMode(true);
      setAvatarFallbackReason("failed");
      setConnectionStatus("Avatar couldn't connect — continuing with voice");
      // Auto-dismiss the banner after 5 seconds
      setTimeout(() => setIsFallbackMode(false), 5000);
    }
  }, []);

  const isFetchingRef = useRef(false);
  const participantIdentityRef = useRef<string | null>(null);
  // Track current phase in a ref so async callbacks (fetchToken) always read the latest value
  const flowPhaseRef = useRef<FlowPhase>("idle");
  const pendingRestoreRef = useRef<AilanaSessionSnapshot | null>(null);

  const [mloClosingCountdown, setMloClosingCountdown] = useState<number | null>(
    null
  );

  const [mloParticipantJoined, setMloParticipantJoined] = useState(false);
  const [mloParticipantName, setMloParticipantName] = useState<string | null>(null);
  const [mloCallSeconds, setMloCallSeconds] = useState(0);
  const hasMloJoinedRef = useRef(false);
  const unavailableQueueDisplay = parseLoanOfficerQueueDisplay(
    scheduleQueue?.queueNumber
      ? `${scheduleQueue.queueName || "Assigned Loan Officer Queue"} (${scheduleQueue.queueNumber})`
      : scheduleQueue?.queueName || null,
  );

  useEffect(() => {
    if (mloParticipantJoined) {
      hasMloJoinedRef.current = true;
    } else if (hasMloJoinedRef.current && pendingMode === "loan-officer" && flowPhase === "live") {
      console.log("[ui-loan-officer]: SIP participant left. Ending call.");
      setToken(null);
      setLkUrl(null);
      setIsLkConnected(false);
      setFlowPhase("closing-mlo");
      setMloClosingCountdown(10);
      hasMloJoinedRef.current = false;
    }
  }, [mloParticipantJoined, pendingMode, flowPhase]);

  const handleMloStatusChange = useCallback((joined: boolean, name: string | null) => {
    setMloParticipantJoined(joined);
    if (name) {
      setMloParticipantName(name);
    }
  }, []);

  // LiveAgent R1 (LA-211): ringing / officer name + NMLS. Stays empty unless the backend flag is on.
  const [liveAgentInfo, setLiveAgentInfo] = useState<LiveAgentTransferInfo>(EMPTY_LIVE_AGENT_INFO);
  const handleLiveAgentInfo = useCallback((info: LiveAgentTransferInfo) => setLiveAgentInfo(info), []);
  useEffect(() => {
    if (pendingMode !== "loan-officer") setLiveAgentInfo(EMPTY_LIVE_AGENT_INFO);
  }, [pendingMode]);

  // SIP transfer couldn't be routed (zip not served / no agent) — surface a
  // clear error instead of leaving the caller stuck on the queue screen.
  const handleMloFailure = useCallback((reason: string) => {
    console.warn(`[ui-loan-officer]: MLO transfer failed (${reason}).`);
    setMloParticipantJoined(false);
    hasMloJoinedRef.current = false;
    const isSchedulingRecovery =
      reason === "no_agent_available" ||
      reason === "queue_timeout" ||
      reason === "transfer_failed";
    if (isSchedulingRecovery) {
      // Backend restored the same avatar and started voice-first scheduling.
      // This is an expected business flow, not an avatar/provider failure.
      setMloUnsupported(false);
      setConversationalScheduling(true);
      setPendingMode("video");
      setFlowPhase("live");
      flowPhaseRef.current = "live";
      setIsOpen(true);
      setShowEndCallConfirm(false);
      setIsFallbackMode(false);
      setAvatarFallbackReason(null);
      setConnectionStatus(
        reason === "no_agent_available"
          ? "No Loan Officer is currently available. Ailana can schedule a callback now."
          : "No Loan Officer answered. Ailana can schedule a callback now."
      );
      setTimeout(() => setConnectionStatus(""), 6000);
      return;
    } else {
      setPendingMode("loan-officer");
      setMloUnsupported(true);
    }
    setConnectionStatus(
      reason === "unsupported_area"
        ? "We don't currently have a Loan Officer available for your area. Please try again shortly."
        : reason === "sip_forbidden"
          ? "The Loan Officer phone system rejected the call. The avatar session has ended."
          : "We couldn't connect you with a Loan Officer. The avatar session has ended."
    );
    setTimeout(() => setConnectionStatus(""), 7000);
  }, []);

  const detectZip = async (): Promise<string> => {
    zipWasManuallyEditedRef.current = false;
    setZipDetecting(true);
    setZipAutoFailed(false);
    setZipError(null);
    setLoanOfficerZip("");
    setLoanOfficerCity("");
    let gotZip = false;
    let chosenZip = "";

    const setCityLabel = (city: string, state: string) => {
      const label = city ? (state ? `${city}, ${state}` : city) : state || "";
      if (label) setLoanOfficerCity(label);
    };
    const setZipIfValid = (zipRaw: string) => {
      const zip = String(zipRaw || "").replace(/\D/g, "").slice(0, 5);
      if (/^\d{5}$/.test(zip)) {
        setLoanOfficerZip(zip);
        gotZip = true;
        return true;
      }
      return false;
    };

    const fetchJson = async (url: string, ms: number, opts?: RequestInit) => {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), ms);
      try {
        const r = await fetch(url, { ...(opts || {}), signal: ctrl.signal });
        clearTimeout(to);
        return await r.json();
      } catch {
        clearTimeout(to);
        return null;
      }
    };

    const backendUrl =
      process.env.NEXT_PUBLIC_BACKEND_URL ||
      (process.env.NODE_ENV === "development"
        ? "http://localhost:3001"
        : "https://lab-be.convergentai.tech");

    const ipProviders: Array<() => Promise<{ zip: string; city: string; state: string } | null>> = [
      async () => {
        const d = await fetchJson(`${backendUrl}/api/detect-zip`, 6000);
        return d?.ok ? { zip: d.zip, city: d.city || "", state: d.region || "" } : null;
      },
      async () => {
        const d = await fetchJson("https://ipwho.is/", 6000);
        return d && d.success !== false
          ? { zip: d.postal || "", city: d.city || "", state: d.region || "" }
          : null;
      },
    ];

    try {
      let chosen: { zip: string; city: string; state: string } | null = null;
      try {
        chosen = await Promise.any(
          ipProviders.map(async (fn) => {
            const result = await fn();
            const zip = String(result?.zip || "").replace(/\D/g, "").slice(0, 5);
            if (!result || !/^\d{5}$/.test(zip)) throw new Error("no_valid_zip");
            return { ...result, zip };
          })
        );
      } catch {
        chosen = null;
      }
      if (chosen) setCityLabel(chosen.city, chosen.state);
      if (chosen) {
        setZipIfValid(chosen.zip);
        chosenZip = String(chosen.zip || "").replace(/\D/g, "").slice(0, 5);
        autoDetectedZipRef.current = chosenZip;
      }
      if (!gotZip) setZipAutoFailed(true);
    } finally {
      setZipDetecting(false);
    }
    return chosenZip;
  };

  const fireEarlyQueueAlert = async (zipArg?: string): Promise<boolean> => {
    try {
      const zip = (zipArg ?? loanOfficerZip ?? "").replace(/\D/g, "").slice(0, 5);
      if (!/^\d{5}$/.test(zip)) return false;
      const backendUrl =
        process.env.NEXT_PUBLIC_BACKEND_URL ||
        (process.env.NODE_ENV === "development"
          ? "http://localhost:3001"
          : "https://lab-be.convergentai.tech");
      const response = await fetch(`${backendUrl}/api/early-alert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zip: zip || "" }),
      });
      return response.ok;
    } catch {
      return false;
    }
  };

  const fireManualZipAlert = async (zip: string): Promise<boolean> => {
    try {
      const backendUrl =
        process.env.NEXT_PUBLIC_BACKEND_URL ||
        (process.env.NODE_ENV === "development"
          ? "http://localhost:3001"
          : "https://lab-be.convergentai.tech");
      const response = await fetch(`${backendUrl}/api/early-alert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zip, alertType: "manual_zip_change" }),
      });
      return response.ok;
    } catch {
      return false;
    }
  };

  // Auto-detect property zip on initial mount and send early alert
  useEffect(() => {
    void (async () => {
      const detected = await detectZip();
      if (detected) {
        void fireEarlyQueueAlert(detected);
      }
    })();
  }, []);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (flowPhase === "live" && pendingMode === "loan-officer" && mloParticipantJoined) {
      interval = setInterval(() => {
        setMloCallSeconds((prev) => prev + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [flowPhase, pendingMode, mloParticipantJoined]);

  useEffect(() => {
    if (mloClosingCountdown === null) return;
    if (mloClosingCountdown <= 0) {
      setIsOpen(false);
      setMloClosingCountdown(null);
      return;
    }
    const timer = setTimeout(() => {
      setMloClosingCountdown(mloClosingCountdown - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [mloClosingCountdown]);

  const fetchToken = async (
    mode?: PendingMode,
    forceNewRoom = false,
    roomOverride?: string
  ) => {
    // Prevent concurrent duplicate calls (e.g. compliance agree + mode button)
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    // Arm connection timeout (15 seconds) to catch slow/failed connection attempts
    if (connectionTimeoutRef.current) {
      clearTimeout(connectionTimeoutRef.current);
    }
    connectionTimeoutRef.current = setTimeout(() => {
      console.warn("[fetchToken] Connection attempt timed out after 15 seconds.");
      connectionTimeoutRef.current = null;
      setFlowPhase("error");
      flowPhaseRef.current = "error";
      setConnectionStatus("Connection timed out. Please try again.");
      isFetchingRef.current = false;
    }, 15000);

    try {
      // Only show 'connecting' if we aren't already in a meaningful phase
      // Don't override intro phase — the CTA already set it to 'intro'
      const currentPhase = flowPhaseRef.current;
      if (currentPhase === "idle" && mode !== "intro-avatar") {
        setFlowPhase("connecting");
        flowPhaseRef.current = "connecting";
      }

      if (mode === "intro-avatar") {
        setIsIntroComplete(false);
      }

      const urlRoom = searchParams.get("room");
      const activeMode = mode ?? pendingMode;
      const effectiveRoom = roomOverride || (!forceNewRoom ? roomName : null);
      const generatedRoomName =
        urlRoom ||
        effectiveRoom ||
        `room-${Math.random().toString(36).substring(2, 11)}`;

      if (!roomName || roomName !== generatedRoomName) {
        setRoomName(generatedRoomName);
      }

      if (!participantIdentityRef.current) {
        participantIdentityRef.current = `guest_${Math.floor(Math.random() * 10000)}`;
      }

      const backendUrl =
        process.env.NEXT_PUBLIC_BACKEND_URL ||
        (process.env.NODE_ENV === "development"
          ? "http://localhost:3001"
          : "");//"https://be.convergentai.tech");
      const response = await fetch(`${backendUrl}/api/get-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomName: generatedRoomName,
          participantName: participantIdentityRef.current,
          metadata: JSON.stringify({
            mode: activeMode,
            isRestore: Boolean(pendingRestoreRef.current),
          }),
          mode: activeMode,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (response.status === 503) {
          console.error(
            "[fetchToken]: Server configuration error:",
            errorData.details
          );
          setConnectionStatus("Server Error: Missing Config");
        }
        throw new Error("Failed to fetch LiveKit token");
      }

      const data = await response.json();

      if (connectionTimeoutRef.current) {
        clearTimeout(connectionTimeoutRef.current);
        connectionTimeoutRef.current = null;
      }

      tokenFetchedAtRef.current = Date.now();
      setStage6Ui(Boolean(data.stage6?.enabled));
      // Section 0: only a brand-new conversation shows the channel cards (never a restore or a retry).
      if (data.section0?.enabled) {
        setSection0Ui({ lender: data.section0.lender ?? null });
        setAwaitingChannel(freshStartRef.current && activeMode !== "loan-officer");
      } else {
        setSection0Ui(null);
        setAwaitingChannel(false);
      }
      freshStartRef.current = false;
      setToken(data.token);
      setLkUrl(data.serverUrl);

      setIsFallbackMode(false);
      setConnectionStatus("");

      // Use the ref to read the phase at the time the async call resolves (avoids stale closure)
      if (flowPhaseRef.current !== "intro") {
        const nextPhase = mode === "intro-avatar" ? "intro" : "live";
        setFlowPhase(nextPhase);
        flowPhaseRef.current = nextPhase;
      }
    } catch (err) {
      if (connectionTimeoutRef.current) {
        clearTimeout(connectionTimeoutRef.current);
        connectionTimeoutRef.current = null;
      }
      stopConnectingSound();
      console.error("Error connecting to LiveKit:", err);
      setFlowPhase("error");
      flowPhaseRef.current = "error";
      setIsIntroComplete(false);
      setIsFallbackMode(false);
    } finally {
      isFetchingRef.current = false;
    }
  };


  const confirmLoanOfficerTransfer = async () => {
    const zip = (loanOfficerZip || "").trim();
    // Skip the browser-side zip precheck when already in a live session —
    // the backend performs the authoritative ESL routing regardless of zip.
    const alreadyLive = isLkConnected && flowPhase === "live";
    if (!alreadyLive) {
      if (!/^\d{5}$/.test(zip)) {
        setZipError("Please enter a valid 5-digit zip code.");
        return;
      }
      if (!zipStatus?.ok) {
        setZipError("We don't serve this area yet.");
        return;
      }
    }
    setMloAvailabilityChecking(true);
    try {
      const backendUrl =
        process.env.NEXT_PUBLIC_BACKEND_URL ||
        (process.env.NODE_ENV === "development"
          ? "http://localhost:3001"
          : "https://lab-be.convergentai.tech");
      const response = await fetch(
        `${backendUrl}/api/mlo-availability?zip=${encodeURIComponent(zip)}`,
        { cache: "no-store" },
      );
      const availability = await response.json().catch(() => ({}));
      if (!response.ok || !availability.available) {
        setScheduleQueue({
          queueName: typeof availability.queueName === "string" ? availability.queueName : null,
          queueNumber: availability.queueNumber ? String(availability.queueNumber) : null,
        });
        // Continue into the existing room. The backend performs the
        // authoritative ESL check and starts conversational scheduling.
      }
    } catch {
      // A browser-side precheck failure must not bypass backend ESL handling.
    } finally {
      setMloAvailabilityChecking(false);
    }
    const mode = "loan-officer";
    setIsOpen(true);
    setPendingMode(mode);
    setIsAffordabilityPanelOpen(false);
    setPanelClosedByUser(true);
    if (!hasAgreed) {
      console.log(
        `[ui-loan-officer]: 📝 User hasn't agreed to terms yet. Showing compliance gate.`
      );
      setFlowPhase("intro");
      setIsIntroComplete(true); // Skip intro video, show compliance directly
    } else {
      if (isLkConnected || flowPhase === "intro" || flowPhase === "live") {
        console.log(
          `[ui-loan-officer]: ✅ User agreed, already connected (or in intro/live). Transitioning to live mode.`
        );
        if (!token) {
          fetchToken(mode);
        }
        setFlowPhase("live");
        return;
      }
      console.log(
        `[ui-loan-officer]: 🔄 Not connected yet, fetching LiveKit token for mode...`
      );
      fetchToken(mode);
    }
  };

  // Track when the token was fetched to identify if it is stale
  const tokenFetchedAtRef = useRef<number | null>(null);

  const handleAIAction = (mode: PendingMode) => {
    if (mode === "loan-officer") {
      console.log(
        `[ui-loan-officer]: 🔘 Loan Officer transfer triggered. Current mode: ${pendingMode}, flowPhase: ${flowPhase}`
      );
      if (pendingMode !== "loan-officer") {
        // Skip modal — transfer directly to the Loan Officer channel
        console.log("[ui-loan-officer]: ⚡ Auto-transferring to Loan Officer (no confirmation modal).");
        confirmLoanOfficerTransfer();
        return;
      }
    }
    setIsOpen(true);
    if (flowPhase === "live" && pendingMode === mode) {
      if (mode === "loan-officer")
        console.log(
          `[ui-loan-officer]: ⚠️ Already in 'live' phase with 'loan-officer' mode. Ignoring click.`
        );
      return;
    }

    setPendingMode(mode);
    if (!hasAgreed) {
      if (mode === "loan-officer")
        console.log(
          `[ui-loan-officer]: 📝 User hasn't agreed to terms yet. Showing compliance gate.`
        );
      setFlowPhase("intro");
      setIsIntroComplete(true); // Skip intro video, show compliance directly
    } else {
      if (isLkConnected && flowPhase === "live") {
        // Already connected — just switch the visual mode, no reconnect needed.
        // This handles Video ↔ Voice ↔ Chat ↔ Loan Officer channel switching seamlessly.
        if (mode === "loan-officer")
          console.log(
            `[ui-loan-officer]: ✅ Already live. Switching to loan-officer mode.`
          );
        else
          console.log(`[ui] Switching channel mode to ${mode} without reconnect.`);
        setPendingMode(mode);
        saveSessionSnapshot({ mode });
        return;
      }
      if (mode === "loan-officer")
        console.log(
          `[ui-loan-officer]: 🔄 Not connected yet, fetching LiveKit token for mode...`
        );

      // Not connected — always fetch a fresh token + room for a new session.
      console.log("[ui] Fetching fresh token and room session.");
      playConnectingSound();
      setToken(null);
      setLkUrl(null);
      setRoomName("");
      fetchToken(mode, true);
    }
  };

  useEffect(() => {
    const sharedRoom = searchParams.get("room");
    if (sharedRoom) {
      setRoomName(sharedRoom);
      setIsOpen(true);
    }
  }, [searchParams]);

  // Do NOT pre-fetch on mount anymore. Pre-fetching causes tokens to sit in memory
  // and expire when users idle on the page. We will fetch tokens cleanly when the user clicks the CTA.
  useEffect(() => {
    // Left empty intentionally to prevent pre-fetch timeouts/expiration
  }, []);

  // ── Session Persistence: mount-time setup ────────────────────────────────────
  useEffect(() => {
    if (typeof window === "undefined") return;
    // 1. Clear localStorage if this is a page refresh (sessionStorage flag absent)
    clearStaleOnRefresh();
    // 2. Mark this tab as alive so future reconnects know it wasn't a refresh
    markTabAlive();
    // 3. Check for a recoverable session and surface the banner on next CTA open
    if (isSessionRecoverable()) {
      const snap = loadSession();
      if (snap) {
        setHasRecoverableSession(true);
        setRecoverySnapshot(snap);
      }
    }
    // 4. Clear session when the user closes the browser tab / window
    const handleTabClose = () => clearSession();
    window.addEventListener("beforeunload", handleTabClose);
    return () => window.removeEventListener("beforeunload", handleTabClose);
  }, []);

  /**
   * Build and persist a full session snapshot to localStorage.
   * Called after every meaningful state change (stage update, AUS submit, etc.)
   * Uses closure over current state — must be called inside a React event or effect.
   */
  const saveSessionSnapshot = useCallback((
    overrides: Partial<{
      stage: string;
      profile: any;
      flowPh: string;
      mode: string;
      panelOpen: boolean;
      ausSubmitted: boolean;
      panelClosed: boolean;
    }> = {}
  ) => {
    const rn = roomName;
    if (!rn) return; // Don't save until we have a room
    // Section 0: nothing to resume before a channel card is tapped (no consent yet) — a refresh starts over.
    if (awaitingChannelRef.current && !overrides.mode) return;
    const snap: AilanaSessionSnapshot = {
      sessionId: rn,
      roomName: rn,
      activeStage: overrides.stage ?? activeStage,
      flowPhase: overrides.flowPh ?? (flowPhaseRef.current === "idle" ? "live" : flowPhaseRef.current),
      pendingMode: overrides.mode ?? pendingMode,
      borrowerProfile: overrides.profile !== undefined ? overrides.profile : borrowerProfile,
      isAffordabilityPanelOpen: overrides.panelOpen ?? isAffordabilityPanelOpen,
      hasSubmittedAus: overrides.ausSubmitted ?? hasSubmittedAus,
      panelClosedByUser: overrides.panelClosed ?? panelClosedByUser,
      chatTranscript: chatTranscriptRef.current,
      timestamp: Date.now(),
    };
    saveSession(snap);
  }, [roomName, activeStage, flowPhaseRef, pendingMode, borrowerProfile, isAffordabilityPanelOpen, hasSubmittedAus, panelClosedByUser]);

  /**
   * Restore a session snapshot: hydrate all UI state from the stored snapshot
   * and reconnect to the same LiveKit room.
   */
  const restoreSessionSnapshot = useCallback((snap: AilanaSessionSnapshot) => {
    console.log("[session-restore]: ♻️ Restoring session from localStorage", snap);
    playConnectingSound();
    setActiveStage(snap.activeStage);
    setBorrowerProfile(snap.borrowerProfile);
    setIsAffordabilityPanelOpen(snap.isAffordabilityPanelOpen);
    setHasSubmittedAus(snap.hasSubmittedAus);
    setPanelClosedByUser(snap.panelClosedByUser);
    setRestoredTranscript(snap.chatTranscript || []);
    chatTranscriptRef.current = snap.chatTranscript || [];
    pendingRestoreRef.current = snap;
    setActiveRestoreSnapshot(snap);
    setHasRecoverableSession(false);
    setRecoverySnapshot(null);

    // Explicitly force-skip intro + compliance (user already completed these)
    setHasAgreed(true);
    setIsIntroComplete(true);
    setComplianceChecked(true);
    setIsIntroBlurring(false);

    // Reset LiveKit connection flags for clean reconnect
    setToken(null);
    setLkUrl(null);
    setIsLkConnected(false);
    setIsAgentReady(false);
    setIsVideoReady(false);
    setIsOffline(false);
    setConnectionStatus("Connection restored. Continuing your session…");
    setFlowPhase("connecting");
    flowPhaseRef.current = "connecting";

    // If the session was left off in Loan Officer mode, force them back to Ailana.
    // We cannot resume a SIP call, and they should speak to Ailana to continue their flow.
    let mode = (snap.pendingMode as PendingMode) ?? "video";
    if (mode === "loan-officer") {
      mode = "video";
    }
    setPendingMode(mode);
    setRoomName("");
    setSessionKey((k) => k + 1);

    setTimeout(() => {
      fetchToken(mode, true);
    }, 50);
  }, []);

  // Centralised session reset — nukes all LiveKit / flow state so the
  // intro → compliance → live flow can replay cleanly.
  // On closing or end call, it clears local storage and recovery state.
  const resetSession = () => {
    // We intentionally DO NOT clearSession() here anymore, 
    // so the user can resume if they simply closed/minimized the widget.
    setHasRecoverableSession(false);
    setRecoverySnapshot(null);
    chatTranscriptRef.current = [];
    setRestoredTranscript([]);

    stopConnectingSound();
    setFlowPhase("idle");
    flowPhaseRef.current = "idle";
    setToken(null);
    setLkUrl(null);
    setIsLkConnected(false);
    setIsAgentReady(false);
    setRoomName("");
    setIsVideoReady(false);
    setIsIntroBlurring(true);
    setHasAgreed(true);
    setIsIntroComplete(true);
    setComplianceChecked(true);
    setPendingMode("video");
    setConnectionStatus("");
    setIsOffline(false);
    setShowEndCallConfirm(false);
    setShowInactivityPrompt(false);
    participantIdentityRef.current = null;
    isFetchingRef.current = false;
    setIsSubmitting(false);
    setMloParticipantJoined(false);
    setMloParticipantName(null);
    setMloCallSeconds(0);
    hasMloJoinedRef.current = false;
    setPanelClosedByUser(false);
    setAwaitingChannel(false);
    setMicOnAfterCard(false);
    // Bump key so LiveKitRoom remounts fresh on next open
    setSessionKey((k) => k + 1);
  };

  /** Explicitly wipes the saved session (Start Fresh / End Session button). */
  const clearSessionAndReset = () => {
    if ((window as any).lkPublishData) {
      const payload = new TextEncoder().encode(JSON.stringify({ message: "SYSTEM_END_SESSION" }));
      (window as any).lkPublishData(payload, { topic: "lk-chat", reliable: true }).catch(() => {});
      console.log("[ui]: 🛑 Sent SYSTEM_END_SESSION to backend to explicitly terminate agent.");
    }
    clearSession();
    setHasRecoverableSession(false);
    setRecoverySnapshot(null);
    setActiveRestoreSnapshot(null);
    pendingRestoreRef.current = null;
    chatTranscriptRef.current = [];
    setRestoredTranscript([]);
    setActiveStage("1");
    setBorrowerProfile(null);
    setIsAffordabilityPanelOpen(false);
    setHasSubmittedAus(false);
    setIsOtpModalOpen(false);
    setIsContactConfirmVisible(false);
    setPanelClosedByUser(false);
    // Section 0: "Start fresh" is a new conversation → channel cards again (video stage behind them).
    freshStartRef.current = true;
    setMicOnAfterCard(false);
    restartSession(section0Ui ? "video" : undefined);
  };

  // Full restart: tear down the broken connection and establish a fresh one.
  // Skips intro + compliance since the user already completed those.
  const restartSession = (modeOverride?: PendingMode) => {
    const mode =
      modeOverride ||
      (pendingMode === "intro-avatar" ? "video" : pendingMode || "video");

    // Reset connection state
    setToken(null);
    setLkUrl(null);
    setIsLkConnected(false);
    setIsAgentReady(false);
    setRoomName("");
    setIsVideoReady(false);
    setConnectionStatus("");
    setIsOffline(false);
    setShowEndCallConfirm(false);
    setShowInactivityPrompt(false);

    participantIdentityRef.current = null;
    isFetchingRef.current = false;
    setMloCallSeconds(0);

    // Explicitly force-skip intro + compliance (user already did these)
    setHasAgreed(true);
    setIsIntroComplete(true);
    setComplianceChecked(true);
    setIsIntroBlurring(false);

    // Set connecting phase and fetch fresh token
    setFlowPhase("connecting");
    flowPhaseRef.current = "connecting";

    setTimeout(() => {
      setIsOpen(true);
      setPendingMode(mode);
      fetchToken(mode, true); // Force a completely new room
    }, 0);
  };

  // Reset ALL session state when modal closes
  useEffect(() => {
    if (isOpen) {
      hasOpenedRef.current = true;
      // Re-check local storage when opening the widget in the same tab
      if (isSessionRecoverable()) {
        const snap = loadSession();
        if (snap) {
          setHasRecoverableSession(true);
          setRecoverySnapshot(snap);
        }
      }
    } else if (!isOpen && hasOpenedRef.current) {
      resetSession();
      hasOpenedRef.current = false;
      // Do NOT pre-fetch here — stale pre-fetched tokens cause the
      // "stuck on Setting up your session" bug when the CTA is reopened
      // (the LiveKitRoom connects but no backend agent is running for it).
    }
  }, [isOpen]);

  // Section 0 (S0-25): a channel card was tapped (consent already announced by the cards).
  const handleChannelChosen = (mode: PendingMode) => {
    setAwaitingChannel(false);
    if (mode === "loan-officer") {
      handleAIAction("loan-officer");
      return;
    }
    if (mode === "video" || mode === "voice") setMicOnAfterCard(true);
    setPendingMode(mode);
    saveSessionSnapshot({ mode });
  };

  const handleTranscriptUpdate = useCallback((entries: ChatEntry[]) => {
    chatTranscriptRef.current = entries;
    saveSessionSnapshot({});
  }, [saveSessionSnapshot]);

  // Browser network state guard: show a clear alert when connectivity drops.
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;

    const handleOffline = () => {
      setIsOffline(true);
      setConnectionStatus(
        "Internet connection lost. Reconnect to continue with Ailana."
      );
      setFlowPhase("error");
      flowPhaseRef.current = "error";
      setIsLkConnected(false);
      setIsAgentReady(false);
    };

    const handleOnline = () => {
      setIsOffline(false);
      if (flowPhaseRef.current === "error") {
        const savedSnap = loadSession();
        if (savedSnap) {
          console.log("[session-restore]: 🌐 Network back online — continuing session from snapshot:", savedSnap);
          setConnectionStatus("Connection restored. Continuing your session…");
          setTimeout(() => {
            restoreSessionSnapshot(savedSnap);
          }, 600);
        } else {
          setConnectionStatus("Connection restored. Restarting session…");
          setTimeout(() => {
            restartSession();
          }, 1200);
        }
      }
    };

    setIsOffline(!window.navigator.onLine);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || flowPhase !== "live" || !isLkConnected) {
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
      if (inactivityWatchdogRef.current) {
        clearInterval(inactivityWatchdogRef.current);
        inactivityWatchdogRef.current = null;
      }
      setShowInactivityPrompt(false);
      if (inactivityCountdownIntervalRef.current) {
        clearInterval(inactivityCountdownIntervalRef.current);
        inactivityCountdownIntervalRef.current = null;
      }
      return;
    }

    const INACTIVITY_MS = 60_000; // 1 minute

    const markActivity = () => {
      lastActivityAtRef.current = Date.now();
      setConnectionStatus("");
    };

    const armTimeout = () => {
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
      }
      inactivityTimerRef.current = setTimeout(() => {
        setShowInactivityPrompt(true);
      }, INACTIVITY_MS);
    };

    const activityEvents: Array<string> = [
      "pointerdown",
      "pointermove",
      "mousemove",
      "keydown",
      "touchstart",
      "wheel",
      "agent_activity",
    ];
    const onActivity = () => {
      // Once the inactivity prompt is visible, ignore activity events so the
      // user can actually click the popup buttons without it vanishing.
      if (showInactivityPrompt) return;
      markActivity();
      armTimeout();
    };

    activityEvents.forEach((evt) => window.addEventListener(evt, onActivity));
    if (!showInactivityPrompt) {
      markActivity();
      armTimeout();
    }

    // Extra watchdog so prompt still appears even if a timeout gets interrupted/reset unexpectedly.
    inactivityWatchdogRef.current = setInterval(() => {
      if (showInactivityPrompt) return; // already showing, don't re-trigger
      const idleFor = Date.now() - lastActivityAtRef.current;
      if (idleFor >= INACTIVITY_MS) {
        setShowInactivityPrompt(true);
      }
    }, 5000);

    return () => {
      activityEvents.forEach((evt) => window.removeEventListener(evt, onActivity));
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
      if (inactivityWatchdogRef.current) {
        clearInterval(inactivityWatchdogRef.current);
        inactivityWatchdogRef.current = null;
      }
    };
  }, [isOpen, flowPhase, isLkConnected, showInactivityPrompt]);

  useEffect(() => {
    if (!showInactivityPrompt) {
      if (inactivityCountdownIntervalRef.current) {
        clearInterval(inactivityCountdownIntervalRef.current);
        inactivityCountdownIntervalRef.current = null;
      }
      setInactivityCountdown(10);
      return;
    }

    setInactivityCountdown(10);
    inactivityCountdownIntervalRef.current = setInterval(() => {
      setInactivityCountdown((prev) => {
        if (prev <= 1) {
          if (inactivityCountdownIntervalRef.current) {
            clearInterval(inactivityCountdownIntervalRef.current);
            inactivityCountdownIntervalRef.current = null;
          }
          setShowInactivityPrompt(false);
          setShowEndCallConfirm(false);
          setIsOpen(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (inactivityCountdownIntervalRef.current) {
        clearInterval(inactivityCountdownIntervalRef.current);
        inactivityCountdownIntervalRef.current = null;
      }
    };
  }, [showInactivityPrompt]);

  const requestEndCall = () => {
    if (flowPhase === "live" && isLkConnected) {
      setShowEndCallConfirm(true);
      return;
    }
    setIsOpen(false);
  };

  const confirmEndCall = () => {
    setShowEndCallConfirm(false);
    setShowInactivityPrompt(false);

    if (pendingMode === "loan-officer") {
      setToken(null);
      setLkUrl(null);
      setIsLkConnected(false);
      setFlowPhase("closing-mlo");
      setMloClosingCountdown(10);
    } else {
      setIsOpen(false);
    }
  };

  // Handle the 2-second blur transition once video is ready
  useEffect(() => {
    if (isVideoReady && flowPhase === "intro") {
      const timer = setTimeout(() => {
        setIsIntroBlurring(false);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [isVideoReady, flowPhase]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  useEffect(() => {
    if (isAgentReady || flowPhase === "error" || flowPhase === "idle") {
      stopConnectingSound();
    }
  }, [isAgentReady, flowPhase]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isLkConnected && flowPhase === "live" && !awaitingChannel) {
      interval = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      setRecordingSeconds(0);
    }
    return () => clearInterval(interval);
  }, [isLkConnected, flowPhase, awaitingChannel]);

  const formatTime = (totalSeconds: number) => {
    const hh = Math.floor(totalSeconds / 3600);
    const mm = Math.floor((totalSeconds % 3600) / 60);
    const ss = totalSeconds % 60;
    return `${hh.toString().padStart(2, "0")}:${mm
      .toString()
      .padStart(2, "0")}:${ss.toString().padStart(2, "0")}`;
  };

  return (
    <>
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={`fixed inset-0 z-[200] font-sans ${
              flowPhase === "live" && !awaitingChannel
                ? ""
                : "flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-sm"
            }`}
          >
            <AnimatePresence mode="wait">
              <motion.div
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className={
                  flowPhase === "live" && !awaitingChannel
                    ? "relative w-full h-full bg-[#0B0F19] flex flex-col overflow-hidden"
                    : "relative w-full max-w-2xl bg-[#0B0F19] flex flex-col overflow-hidden rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.6)] border border-white/10"
                }
                style={
                  flowPhase === "live" && !awaitingChannel
                    ? undefined
                    : { height: "min(90vh, 700px)" }
                }
              >
                {isOffline && (
                  <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[220] px-4 py-2 rounded-full bg-red-500/90 text-white text-xs font-bold tracking-wide border border-white/20 shadow-[0_8px_25px_rgba(239,68,68,0.35)]">
                    Internet connection lost
                  </div>
                )}
                {showInactivityPrompt && (
                  <div className="absolute inset-0 z-[230] flex items-center justify-center bg-black/35 backdrop-blur-[2px] p-4">
                    <div className="w-[92%] max-w-xl bg-[#0d1220]/95 border border-white/20 rounded-2xl p-5 md:p-6 shadow-[0_0_40px_rgba(0,180,216,0.2)] backdrop-blur-xl">
                      <p className="text-white text-sm md:text-base font-semibold text-center">
                        Due to prolonged inactivity, this call with Ailana will
                        close automatically.
                      </p>
                      <p className="text-gray-300 text-xs md:text-sm mt-2 text-center">
                        Your session will end in the next{" "}
                        <span className="text-white font-bold">
                          {inactivityCountdown} second
                          {inactivityCountdown === 1 ? "" : "s"}
                        </span>
                        . Select{" "}
                        <span className="text-white font-semibold">
                          Continue Session
                        </span>{" "}
                        to stay connected.
                      </p>
                      <div className="mt-5 flex items-center justify-center gap-3">
                        <button
                          onClick={() => {
                            lastActivityAtRef.current = Date.now();
                            setShowInactivityPrompt(false);
                          }}
                          className="px-4 py-2 rounded-lg border border-white/20 text-gray-200 text-xs md:text-sm font-semibold hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          Continue Session
                        </button>
                        <button
                          onClick={() => {
                            setShowInactivityPrompt(false);
                            setShowEndCallConfirm(true);
                          }}
                          className="px-4 py-2 rounded-lg bg-red-500 text-white text-xs md:text-sm font-semibold hover:bg-red-600 transition-colors cursor-pointer"
                        >
                          End Call
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {showEndCallConfirm && (
                  <div className="absolute inset-0 z-[240] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
                    <div className="w-full max-w-md rounded-2xl border border-white/20 bg-[#0d1220] p-6 shadow-2xl">
                      <h4 className="text-white text-lg font-bold tracking-tight text-center">
                        End this call?
                      </h4>
                      <p className="text-gray-300 text-sm mt-2 text-center">
                        Are you sure you want to end your session with Ailana?
                        You can continue anytime if you still need assistance.
                      </p>
                      <div className="mt-5 flex items-center justify-center gap-3">
                        <button
                          onClick={() => setShowEndCallConfirm(false)}
                          className="px-4 py-2 rounded-lg border border-white/20 text-gray-200 text-sm font-semibold hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          Continue Call
                        </button>
                        <button
                          onClick={confirmEndCall}
                          className="px-4 py-2 rounded-lg bg-red-500 text-white text-sm font-semibold hover:bg-red-600 transition-colors cursor-pointer"
                        >
                          Yes, End Call
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                <GoogleCalendarScheduler
                  open={showCalendarScheduler}
                  zipCode={loanOfficerZip}
                  roomName={roomName}
                  initialName={String(borrowerProfile?.legal_name || borrowerProfile?.borrower_name || "")}
                  initialEmail={String(borrowerProfile?.contact_email || "")}
                  initialPhone={String(borrowerProfile?.contact_mobile || "")}
                  queueName={scheduleQueue?.queueName || undefined}
                  queueNumber={scheduleQueue?.queueNumber || undefined}
                  onClose={() => setShowCalendarScheduler(false)}
                />
                {showScheduleNotice && (
                  <div className="absolute inset-0 z-[255] flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
                    <motion.div
                      initial={{ scale: 0.95, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="w-full max-w-lg rounded-3xl border border-amber-400/20 bg-[#0A0D18]/95 p-6 shadow-[0_20px_60px_rgba(245,158,11,0.12)]"
                    >
                      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/10 ring-1 ring-amber-400/25">
                        <Clock className="h-7 w-7 text-amber-300" />
                      </div>
                      <h3 className="mt-5 text-center text-xl font-bold text-white">Live Loan Officer Unavailable</h3>
                      <p className="mt-3 text-center text-sm leading-relaxed text-gray-300">
                        The <span className="font-semibold text-white">{unavailableQueueDisplay.queueName}</span>
                        {unavailableQueueDisplay.queueNumber && <> queue (<span className="font-mono text-white">{unavailableQueueDisplay.queueNumber}</span>)</>} currently has no available Loan Officers.
                      </p>
                      <p className="mt-2 text-center text-sm leading-relaxed text-gray-400">
                        We can open the meeting scheduler so you can choose a convenient date and time to discuss your mortgage needs with a licensed Loan Officer.
                      </p>
                      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-center">
                        <button
                          onClick={() => setShowScheduleNotice(false)}
                          className="rounded-xl border border-white/15 px-5 py-2.5 text-sm font-semibold text-gray-300 hover:bg-white/5"
                        >
                          Stay with Ailana
                        </button>
                        <button
                          onClick={() => {
                            setShowScheduleNotice(false);
                            setShowCalendarScheduler(true);
                          }}
                          className="rounded-xl bg-gradient-to-r from-[#00b4d8] to-[#0757ad] px-5 py-2.5 text-sm font-bold text-white"
                        >
                          Choose a Meeting Time
                        </button>
                      </div>
                    </motion.div>
                  </div>
                )}

                <div className="absolute inset-0 flex flex-col overflow-hidden z-0">
                  {/* ── Top Header ── */}
                  <div className="flex items-center justify-between px-3 sm:px-4 md:px-6 py-2.5 md:py-4 relative z-50 shrink-0 bg-[#080c14]/95 backdrop-blur-md border-b border-white/15 gap-2">
                    {/* Logo (Left column with equal width matching right column for perfect centering) */}
                    <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 w-28 sm:w-36 md:w-44">
                      <div className="relative h-6 w-6 sm:h-7 sm:w-7 md:h-8 md:w-8 flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-transparent">
                        <Image
                          src="/newassets/ConvergentAI_logo_package/ConvergentAI_app_icon_navy.svg"
                          alt="ConvergentAI Logo"
                          fill
                          sizes="32px"
                          className="object-contain"
                        />
                      </div>
                      <span className="font-extrabold text-white text-xs sm:text-sm md:text-lg tracking-tight whitespace-nowrap">
                        ConvergentAI
                      </span>
                    </div>

                    {/* Right: Affordability + Close */}
                    <div className="flex items-center justify-end shrink-0 gap-2 ml-auto">
                      {flowPhase === "live" && isLkConnected && isAgentReady && !awaitingChannel && (() => {
                        const isAffordabilityAvailable =
                          activeStage === "2.5" ||
                          Boolean(borrowerProfile?.affordability_panel_rendered) ||
                          Boolean(borrowerProfile?.affordability_mode);
                        return (
                          <button
                            type="button"
                            disabled={!isAffordabilityAvailable}
                            onClick={() => {
                              setIsAffordabilityPanelOpen((prev) => {
                                const next = !prev;
                                setPanelClosedByUser(!next);
                                return next;
                              });
                            }}
                            title={
                              isAffordabilityAvailable
                                ? (isAffordabilityPanelOpen ? "Close Affordability Summary" : "Open Affordability Summary")
                                : "Affordability Summary (Available after Stage 2)"
                            }
                            className={`flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 md:w-9 md:h-9 rounded-full transition-all duration-300 shadow-sm shrink-0 ${!isAffordabilityAvailable
                              ? "opacity-25 text-gray-500 bg-white/5 border border-white/10 cursor-not-allowed"
                              : isAffordabilityPanelOpen
                                ? "bg-gradient-to-r from-[#00b4d8] to-[#023e8a] text-white border border-[#00b4d8]/60 shadow-[0_0_15px_rgba(0,180,216,0.4)] scale-105 cursor-pointer"
                                : "bg-white/5 hover:bg-[#00b4d8]/20 text-[#00b4d8] border border-[#00b4d8]/40 hover:border-[#00b4d8] shadow-[0_0_10px_rgba(0,180,216,0.2)] cursor-pointer"
                              }`}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 sm:h-4 sm:w-4 md:h-4.5 md:w-4.5 shrink-0" />
                          </button>
                        );
                      })()}
                      <button
                        onClick={requestEndCall}
                        className="p-1.5 sm:p-2 rounded-full bg-white/5 text-gray-400 hover:bg-red-500 hover:text-white transition-all cursor-pointer shrink-0"
                        title="Close Session"
                      >
                        <X className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                      </button>
                    </div>
                  </div>

                  {/* ── Main Content — split row when affordability panel is open ── */}
                  <div className="flex-1 min-h-0 relative flex flex-col lg:flex-row overflow-hidden bg-transparent">
                    {/* ── LEFT column: Ailana session (shrinks when panel is open) ── */}
                    <motion.div
                      layout
                      className={`relative flex flex-col items-center justify-center min-h-0 shrink-0 order-1 ${
                        isAffordabilityPanelOpen
                          ? 'w-full h-1/2 lg:flex-1 lg:min-w-0 lg:h-full'
                          : 'w-full h-full'
                      }`}
                      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                    >
                    <AnimatePresence>
                      {flowPhase === "idle" && (
                        <motion.div
                          key="idle-view"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          className="flex flex-col items-center justify-center w-full px-4"
                        >
                          {/* Session Recovery Banner — shown when a saved session exists */}
                          {hasRecoverableSession && recoverySnapshot ? (
                            <div className="w-full max-w-sm">
                              <SessionRecoveryBanner
                                snapshot={recoverySnapshot}
                                onContinue={() => {
                                  restoreSessionSnapshot(recoverySnapshot);
                                }}
                                onStartFresh={() => {
                                  clearSessionAndReset();
                                }}
                              />
                            </div>
                          ) : (
                            <>
                              <motion.div
                                animate={{
                                  y: [0, -8, 0],
                                  rotate: [0, 0, -15, 15, -10, 10, 0, 0],
                                }}
                                transition={{
                                  duration: 4,
                                  repeat: Infinity,
                                  ease: "easeInOut",
                                }}
                                className="origin-bottom relative z-10 w-32 h-32 md:w-44 md:h-44 mb-8 rounded-full overflow-hidden border-[6px] md:border-8 border-[#0B0F19] shadow-[0_0_40px_rgba(0,180,216,0.3)]"
                              >
                                <Image
                                  src={friendlyAvatar}
                                  alt="AI Assistant"
                                  fill
                                  sizes="(max-width: 768px) 128px, 176px"
                                  className="object-cover"
                                />
                              </motion.div>
                              <button
                                onClick={() => { }}
                                className="relative z-10 bg-[#0B0F19]/80 backdrop-blur-sm px-6 md:px-8 py-3 md:py-4 rounded-2xl shadow-lg border border-white/10 transform -translate-y-4 max-w-[280px] md:max-w-sm text-center cursor-pointer hover:bg-white/5 transition-colors"
                              >
                                <p className="text-gray-200 font-medium text-sm md:text-lg">
                                  Get instant answers to your mortgage questions...
                                </p>
                              </button>
                            </>
                          )}
                        </motion.div>
                      )}

                      {/* ── Independent Intro Video Flow (Commented Out) ── */}
                      {/* flowPhase === "intro" && (
                        <motion.div
                          key="intro-video-stage"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          className="absolute inset-0 z-[120] bg-black flex items-center justify-center overflow-hidden"
                        >
                          <video
                            ref={introVideoRef}
                            src="/ailana_intro.mp4"
                            autoPlay
                            playsInline
                            className="w-full h-full object-contain bg-black"
                            onLoadedData={() => setIsVideoReady(true)}
                            onTimeUpdate={(e) => {
                              const video = e.currentTarget;
                              if (
                                video.duration > 0 &&
                                video.currentTime >= video.duration - 1.0
                              ) {
                                setIsIntroComplete(true);
                              }
                            }}
                            onEnded={() => setIsIntroComplete(true)}
                          />

                          <AnimatePresence>
                            {isIntroBlurring && (
                              <motion.div
                                key="intro-loader-logo"
                                initial={{ opacity: 1 }}
                                animate={{ opacity: 1 }}
                                exit={{
                                  opacity: 0,
                                  transition: { duration: 0.5 },
                                }}
                                className="absolute inset-0 z-[160] flex flex-col items-center justify-center pointer-events-none bg-black/70"
                              >
                                <div
                                  className="w-24 h-24 rounded-full bg-[#0a0a0a] border border-white/10 flex items-center justify-center p-5 drop-shadow-[0_0_15px_rgba(0,180,216,0.5)] animate-spin"
                                  style={{ animationDuration: "2s" }}
                                >
                                  <img
                                    src="/newassets/ConvergentAI_logo_package/ConvergentAI_icon_mark_reverse.svg"
                                    alt="Loading..."
                                    className="w-full h-full object-contain"
                                  />
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          <AnimatePresence>
                            {isIntroComplete && !hasAgreed && (
                              <ComplianceGate
                                complianceChecked={complianceChecked}
                                setComplianceChecked={setComplianceChecked}
                                isSubmitting={isSubmitting}
                                onCancel={() => setIsOpen(false)}
                                onAgree={() => {
                                  setIsSubmitting(true);
                                  setPendingMode("video");
                                  setHasAgreed(true);
                                  setFlowPhase("live");
                                }}
                              />
                            )}
                          </AnimatePresence>
                        </motion.div>
                      ) */}

                      {flowPhase === "connecting" && (
                        <motion.div
                          key="connecting-view"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          className="flex flex-col items-center justify-center text-center px-6"
                        >
                          <div className="relative mb-8">
                            <div className="absolute inset-0 rounded-full border-2 border-[#00b4d8]/20 animate-ping" />
                            <RefreshCw className="h-16 w-16 text-[#00b4d8] animate-spin opacity-40" />
                          </div>
                          <h3 className="text-xl font-bold text-white mb-2 tracking-tight">
                            Initializing Session
                          </h3>
                          <p className="text-[#00b4d8]/60 text-[10px] font-bold uppercase tracking-[0.2em]">
                            Establishing Secure Bridge
                          </p>
                        </motion.div>
                      )}

                      {(flowPhase === "live" || flowPhase === "intro") &&
                        token &&
                        lkUrl && (
                          <motion.div
                            key="live-view"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="absolute inset-0 flex flex-col items-center justify-center p-0"
                          >
                            <LiveKitRoom
                              key={`${sessionKey}-${roomName}`}
                              video={false}
                              audio={awaitingChannel ? false : {
                                // noiseSuppression is handled server-side by LiveKit BVC (BackgroundVoiceCancellation)
                                // wired into every session.start() call in agent.ts.
                                // Keeping it on client-side simultaneously causes double-processing artifacts.
                                noiseSuppression: false,
                                echoCancellation: true,
                                autoGainControl: true,
                              }}
                              options={{
                                audioCaptureDefaults: {
                                  echoCancellation: true,
                                  noiseSuppression: false,
                                  autoGainControl: true,
                                },
                              }}
                              token={token || ""}
                              serverUrl={lkUrl || ""}
                              connect={true}
                              data-lk-theme="default"
                              className="w-full h-full"
                              onConnected={() => setIsLkConnected(true)}
                              onDisconnected={() => {
                                // Only transition to error if we're not already restarting
                                if (flowPhaseRef.current === "connecting") return;
                                setConnectionStatus(
                                  typeof window !== "undefined" &&
                                    !window.navigator.onLine
                                    ? "Internet connection lost. Reconnect to continue with Ailana."
                                    : "Connection with Ailana was interrupted. Please retry."
                                );
                                setFlowPhase("error");
                                flowPhaseRef.current = "error";
                                setToken(null);
                                setLkUrl(null);
                                setIsLkConnected(false);
                                setIsAgentReady(false);
                                setRecordingSeconds(0);
                                setRoomName("");
                                setIsVideoReady(false);
                              }}
                            >
                              <AgentReadinessCheck
                                onAgentReady={setIsAgentReady}
                                mode={pendingMode}
                              />
                              <AvatarStatusListener
                                onAvatarStatus={handleAvatarStatus}
                              />
                              <StageListener
                                onStageUpdate={(stage, profile) => {
                                  console.log("[ui-stage]: Stage updated to", stage, profile);
                                  setActiveStage(stage);
                                  if (profile) setBorrowerProfile(profile);
                                  // Stage 6: back from a loan officer call mid-application — the transfer closed the
                                  // affordability panel, but the borrower has not reached it yet, so let it open again.
                                  const resumedAfterCall = Boolean((profile as any)?.stage6_resumed_after_call);
                                  if (resumedAfterCall) setPanelClosedByUser(false);

                                  // Auto-OPEN the panel at Stage 2.5 — only if not already submitted and not closed by user
                                  const isAusSubmitted = Boolean(
                                    hasSubmittedAus ||
                                    profile?.affordability_submitted ||
                                    profile?.affordability_aus_status ||
                                    profile?.aus_status
                                  );

                                  if (
                                    stage === "2.5" &&
                                    pendingMode !== "loan-officer" &&
                                    profile?.affordability_panel_rendered &&
                                    !(profile as any)?.affordability_panel_closed &&
                                    (resumedAfterCall || !panelClosedByUser) &&
                                    !isAusSubmitted
                                  ) {
                                    setIsAffordabilityPanelOpen(true);
                                  }
                                  // Auto-close when transferring to MLO, in stage 5, or after AUS submission completes
                                  if ((isAusSubmitted || stage === "5" || pendingMode === "loan-officer") && isAffordabilityPanelOpen) {
                                    setIsAffordabilityPanelOpen(false);
                                    setPanelClosedByUser(true);
                                  }

                                  // Open OTP modal ONLY when:
                                  // 1. NOT already verified
                                  // 2. BOTH contact_email and contact_mobile exist (prevents modal from opening when mobile is missing)
                                  // 3. otp_sent=true OR current_pending_field='otp_verification'
                                  const otpAlreadyVerified = profile?.otp_verified || profile?.session_login_complete;
                                  const hasBothContacts = Boolean(profile?.contact_email && profile?.contact_mobile);

                                  // Show contact confirmation card (keeps card visible during confirmation and field correction for real-time updates)
                                  const isContactConfirmActive =
                                    profile?.current_pending_field === 'contact_confirm_display' ||
                                    profile?.current_pending_field === 'contact_confirm_correction';
                                  if (isContactConfirmActive && !otpAlreadyVerified) {
                                    setIsContactConfirmVisible(true);
                                  } else {
                                    setIsContactConfirmVisible(false);
                                  }

                                  if (!otpAlreadyVerified && hasBothContacts) {
                                    if (
                                      profile?.otp_sent === true ||
                                      profile?.current_pending_field === 'otp_verification'
                                    ) {
                                      setIsOtpModalOpen(true);
                                    }
                                  }

                                  // Persist the updated state to localStorage on every stage update
                                  // Use setTimeout(0) so state setters above have flushed before we read them
                                  setTimeout(() => {
                                    saveSessionSnapshot({ stage, profile: profile ?? undefined });
                                  }, 0);
                                }}
                                onTriggerMloTransfer={() => {
                                  console.log("[ui-stage]: 📞 Voice-triggered automatic Loan Officer handoff — showing confirmation popup!");
                                  handleAIAction("loan-officer");
                                }}
                              />
                              {/* AffordabilityModal removed — panel is now inline split-screen */}
                              <ContactConfirmCard
                                isVisible={isContactConfirmVisible}
                                isDiscreteMode={pendingMode === 'avatar-chat'}
                                fullName={
                                  borrowerProfile?.contact_name ||
                                  borrowerProfile?.borrowerName ||
                                  borrowerProfile?.legal_name ||
                                  [
                                    (borrowerProfile as any)?.contact_first_name || (borrowerProfile as any)?.contactFirstName,
                                    (borrowerProfile as any)?.contact_last_name || (borrowerProfile as any)?.contactLastName,
                                  ].filter(Boolean).join(' ') ||
                                  ''
                                }
                                email={borrowerProfile?.contact_email}
                                mobile={borrowerProfile?.contact_mobile}
                                onConfirm={async () => {
                                  setIsContactConfirmVisible(false);
                                  console.log('[ui-contact-confirm]: Confirmed — sending contact_info_confirmed to backend.');
                                  try {
                                    const encoder = new TextEncoder();
                                    const payload = encoder.encode(JSON.stringify({ type: 'contact_info_confirmed' }));
                                    if ((window as any).lkPublishData) {
                                      await (window as any).lkPublishData(payload, { topic: 'lk-chat', reliable: true });
                                    }
                                  } catch (err) {
                                    console.warn('[ui-contact-confirm]: Failed to send confirmation:', err);
                                  }
                                }}
                                onCorrect={async () => {
                                  console.log('[ui-contact-confirm]: Correction requested — sending contact_info_needs_correction.');
                                  try {
                                    const encoder = new TextEncoder();
                                    const payload = encoder.encode(JSON.stringify({ type: 'contact_info_needs_correction' }));
                                    if ((window as any).lkPublishData) {
                                      await (window as any).lkPublishData(payload, { topic: 'lk-chat', reliable: true });
                                    }
                                  } catch (err) {
                                    console.warn('[ui-contact-confirm]: Failed to send correction signal:', err);
                                  }
                                }}
                                onFieldCorrect={async (field, newValue) => {
                                  console.log(`[ui-contact-confirm]: Field correction: ${field} = ${newValue}`);
                                  try {
                                    const encoder = new TextEncoder();
                                    const payload = encoder.encode(JSON.stringify({
                                      type: 'contact_ui_field_correction',
                                      field,
                                      value: newValue,
                                    }));
                                    if ((window as any).lkPublishData) {
                                      await (window as any).lkPublishData(payload, { topic: 'lk-chat', reliable: true });
                                    }
                                  } catch (err) {
                                    console.warn('[ui-contact-confirm]: Failed to send field correction:', err);
                                  }
                                }}
                              />
                              <OtpVerificationModal
                                isOpen={isOtpModalOpen}
                                onClose={() => setIsOtpModalOpen(false)}
                                targetDestination={borrowerProfile?.contact_mobile || borrowerProfile?.contact_email || 'your phone'}
                                contactEmail={borrowerProfile?.contact_email}
                                contactMobile={borrowerProfile?.contact_mobile}
                                onVerifySuccess={async (code) => {
                                  setIsOtpModalOpen(false);
                                  console.log('[ui-otp]: OTP Verified with code:', code);
                                  try {
                                    const encoder = new TextEncoder();
                                    const payload = encoder.encode(JSON.stringify({
                                      type: 'otp_submit',
                                      code: code,
                                    }));
                                    if ((window as any).lkPublishData) {
                                      await (window as any).lkPublishData(payload, {
                                        topic: "lk-chat",
                                        reliable: true,
                                      });
                                    }

                                    // If user was submitting review when OTP gate fired, publish submission event & close panel now
                                    if (isSubmittingAfterOtpRef.current) {
                                      isSubmittingAfterOtpRef.current = false;
                                      setIsAffordabilityPanelOpen(false);
                                      setPanelClosedByUser(true);
                                      const startPayload = encoder.encode(JSON.stringify({ message: 'SYSTEM_AUS_SUBMIT_STARTED' }));
                                      if ((window as any).lkPublishData) {
                                        await (window as any).lkPublishData(startPayload, {
                                          topic: "lk-chat",
                                          reliable: true,
                                        });
                                      }
                                      const submitPayload = encoder.encode(JSON.stringify({
                                        message: `SYSTEM_AUS_SUBMITTED:approve_eligible`
                                      }));
                                      if ((window as any).lkPublishData) {
                                        await (window as any).lkPublishData(submitPayload, {
                                          topic: "lk-chat",
                                          reliable: true,
                                        });
                                      }
                                    }
                                  } catch (err) {
                                    console.warn('[ui-otp]: Failed to send OTP verification:', err);
                                  }
                                }}
                              />
                              <ChatTranscriptRecorder
                                initialTranscript={restoredTranscript}
                                onTranscriptUpdate={handleTranscriptUpdate}
                              />
                              <MloDetector onMloStatusChange={handleMloStatusChange} onLiveAgentInfo={handleLiveAgentInfo} />
                              <MloFailureListener onFailure={handleMloFailure} />
                              <MediaGuard
                                mode={pendingMode}
                                loanOfficerConnected={mloParticipantJoined}
                                conversationalScheduling={conversationalScheduling}
                                micOnAfterCard={micOnAfterCard}
                              />
                              <ActivityTracker />
                              <NetworkQualityBanner />
                              {stage6Ui && <MloRequestBridge requestRef={mloRequestRef} />}
                              <ChannelStartTrigger
                                isLivePhase={flowPhase === "live"}
                                mode={pendingMode}
                                awaitingChannel={awaitingChannel}
                                zip={loanOfficerZip}
                                zipPlace={loanOfficerCity}
                                restoreSnapshot={activeRestoreSnapshot}
                                onRestoreSent={() => {
                                  console.log("[session-restore]: ✅ SYSTEM_RESTORE_STATE sent. Clearing active snapshot.");
                                  setActiveRestoreSnapshot(null);
                                  pendingRestoreRef.current = null;
                                }}
                              />

                              {/* Fallback Notification Overlay — shown only for capacity limits or connection failures */}
                              <AnimatePresence>
                                {isFallbackMode && (
                                  <motion.div
                                    initial={{ opacity: 0, y: -20 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -20 }}
                                    className="absolute top-16 left-1/2 -translate-x-1/2 z-[100] w-full max-w-[320px]"
                                  >
                                    <div className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest text-center border border-white/20 ${avatarFallbackReason === "capacity"
                                      ? "bg-amber-500 text-black shadow-[0_0_30px_rgba(245,158,11,0.3)]"
                                      : "bg-blue-500/90 text-white shadow-[0_0_30px_rgba(59,130,246,0.3)]"
                                      }`}>
                                      {connectionStatus ||
                                        "Avatar Unavailable - Using Voice"}
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>

                              {/* ── Google Meet Split Layout ── */}
                              <div
                                className={
                                  flowPhase === "live"
                                    ? "flex-1 flex flex-col min-h-0 absolute inset-0 z-10"
                                    : "opacity-0 pointer-events-none absolute inset-0 -z-10"
                                }
                              >
                                <div className="flex-1 flex min-h-0 p-2 md:p-3 gap-2 md:gap-3 flex-col md:flex-row">
                                  {/* Left: Avatar Area */}
                                  <div
                                    className={`relative rounded-2xl overflow-hidden bg-black shadow-xl ${pendingMode === "avatar-chat"
                                      ? "h-[42%] md:h-auto md:flex-1"
                                      : "flex-1"
                                      }`}
                                  >
                                    {/* LIVE badge on welcome screen, REC+timer once in session */}
                                    {isLkConnected && isAgentReady && (
                                      <div className="absolute top-3 left-3 z-50 flex items-center gap-2">
                                        {awaitingChannel ? (
                                          <div className="flex items-center gap-1.5 sm:gap-2 bg-black/50 backdrop-blur-md p-1.5 sm:px-2.5 sm:py-1 rounded-full border border-green-500/30">
                                            <motion.div animate={{ opacity: [1, 0.4, 1] }} transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut" }}>
                                              <Circle className="h-2.5 w-2.5 fill-green-500 text-green-500" />
                                            </motion.div>
                                            <span className="hidden sm:inline text-[9px] font-black text-white uppercase tracking-widest">Live</span>
                                          </div>
                                        ) : (
                                          <div className="flex items-center gap-1.5 sm:gap-2 bg-black/50 backdrop-blur-md p-1.5 sm:px-2.5 sm:py-1 rounded-full border border-red-500/30">
                                            <motion.div animate={{ opacity: [1, 0.4, 1] }} transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut" }}>
                                              <Circle className="h-2.5 w-2.5 fill-red-500 text-red-500" />
                                            </motion.div>
                                            <span className="hidden sm:inline text-[9px] font-black text-white uppercase tracking-widest">Rec</span>
                                            <span className="hidden sm:inline text-[9px] font-mono text-white/70">{formatTime(recordingSeconds)}</span>
                                          </div>
                                        )}
                                        {/* Network strength signal bars */}
                                        <div className="flex items-center bg-black/50 backdrop-blur-md px-2 py-1.5 rounded-full border border-white/10">
                                          <NetworkStrengthBars />
                                        </div>
                                      </div>
                                    )}

                                    {/* CC badge (replaces contextual help ? button on all screens) */}
                                    {isLkConnected && isAgentReady && pendingMode !== "loan-officer" && (
                                      <div className="absolute top-3 right-3 z-50 w-8 h-8 rounded-full bg-black/50 backdrop-blur-md border border-white/20 flex items-center justify-center text-white/70 text-[10px] font-bold tracking-tight select-none">
                                        CC
                                      </div>
                                    )}

                                    {/* Suggested commands — hidden on greeting screen */}
                                    {isLkConnected && isAgentReady && pendingMode !== "loan-officer" && !awaitingChannel && (
                                      <SuggestedCommands />
                                    )}

                                    {/* Subtle connecting indicator (non-blocking) */}
                                    {(!isLkConnected || !isAgentReady) && (
                                      <LogoLoader
                                        title="Setting up your session..."
                                        subtitle="This usually takes a few seconds"
                                      />
                                    )}

                                    <div className="absolute inset-0">
                                      {pendingMode === "loan-officer" ? (
                                        mloParticipantJoined ? (
                                          <LoanOfficerLiveUI
                                            mloName={mloParticipantName}
                                            callSeconds={mloCallSeconds}
                                            agentName={liveAgentInfo.agentName}
                                            agentNmls={liveAgentInfo.agentNmls}
                                          />
                                        ) : (
                                          <LoanOfficerQueueUI stage6={stage6Ui} ringing={liveAgentInfo.ringing} />
                                        )
                                      ) : (
                                        <VideoStage
                                          mode={pendingMode}
                                          hideControls
                                          hideYouPip={awaitingChannel}
                                        />
                                      )}
                                    </div>

                                    {/* Real-time transcript subtitles */}
                                    {isLkConnected && isAgentReady && pendingMode !== "loan-officer" && (
                                      <TranscriptOverlay />
                                    )}

                                    {/* Section 0 first screen: channel cards + consent line (mic off until a tap) */}
                                    <AnimatePresence>
                                      {awaitingChannel && isLkConnected && isAgentReady && (
                                        <ChannelCards
                                          lender={section0Ui?.lender ?? null}
                                          onChosen={handleChannelChosen}
                                        />
                                      )}
                                    </AnimatePresence>

                                  </div>

                                  {/* Right: Chat Panel — always mounted so useChat() & transcripts survive channel switches.
                                     Hidden via inline style (not conditional render) so messages persist. */}
                                  <div
                                    className="flex-col rounded-2xl overflow-hidden border border-white/10 shadow-[0_0_30px_rgba(0,180,216,0.1)] bg-[#050505] transition-all duration-300 min-h-0 flex-1 md:flex-none md:w-[320px] lg:w-[360px] md:shrink-0"
                                    style={{
                                      display:
                                        pendingMode === "avatar-chat"
                                          ? "flex"
                                          : "none",
                                    }}
                                  >
                                    <InRoomChatPanel
                                      section0={!!section0Ui}
                                      isActive={pendingMode === "avatar-chat"}
                                      onTriggerLoanOfficer={() => handleAIAction("loan-officer")}
                                      initialTranscript={restoredTranscript.length > 0 ? restoredTranscript : undefined}
                                      onNewMessage={(entry) => {
                                        chatTranscriptRef.current = [...chatTranscriptRef.current, entry];
                                        // Persist updated transcript with current state
                                        saveSessionSnapshot({});
                                      }}
                                    />
                                  </div>
                                </div>

                                {/* ── Below-video: Controls + SWITCH TO + MLO bar (hidden only on welcome screen) ── */}
                                {!awaitingChannel && (
                                  <div className="shrink-0 flex flex-col items-center gap-2 py-2.5 sm:py-3 px-3 sm:px-4 bg-[#080c14]/60 border-t border-white/5">
                                    <RoomControls onEnd={requestEndCall} mode={pendingMode} />

                                    {/* SWITCH TO — mobile: icon-only (active shows label), desktop: full text */}
                                    <div className="flex items-center justify-center gap-1.5 sm:gap-2">
                                      <span className="text-[9px] font-bold tracking-[0.15em] text-gray-400 uppercase shrink-0">
                                        <span className="sm:hidden">Switch:</span>
                                        <span className="hidden sm:inline">Switch to:</span>
                                      </span>
                                      {([
                                        { m: "video" as PendingMode, icon: <Video className="h-3.5 w-3.5" />, label: "Avatar" },
                                        { m: "voice" as PendingMode, icon: <Phone className="h-3.5 w-3.5" />, label: "Voice" },
                                        { m: "avatar-chat" as PendingMode, icon: <MessageCircle className="h-3.5 w-3.5" />, label: "Text" },
                                        { m: "loan-officer" as PendingMode, icon: <Headset className="h-3.5 w-3.5" />, label: "Loan Officer", isLoanOfficer: true },
                                      ] as Array<{ m: PendingMode; icon: React.ReactNode; label: string; isLoanOfficer?: boolean }>).map(({ m, icon, label, isLoanOfficer }) => {
                                        const isActive = pendingMode === m;
                                        const isDisabled = pendingMode === "loan-officer" && m !== "loan-officer";
                                        return (
                                          <button
                                            key={m}
                                            type="button"
                                            disabled={isDisabled}
                                            onClick={() => {
                                              // Stage 6: mid-session, Ailana confirms the ZIP before the transfer rings.
                                              const askAilana = isLoanOfficer && stage6Ui && flowPhase === "live" && pendingMode !== "loan-officer" && mloRequestRef.current;
                                              if (askAilana) {
                                                void askAilana().then((sent) => { if (!sent) handleAIAction(m); });
                                                return;
                                              }
                                              handleAIAction(m);
                                            }}
                                            className={`flex items-center gap-1 sm:gap-1.5 rounded-full border font-semibold transition-colors
                                              px-2 py-1.5 sm:px-3 sm:py-1.5 text-[10px] sm:text-xs
                                              ${isDisabled
                                                ? "opacity-30 cursor-not-allowed border-white/10 bg-transparent text-gray-500"
                                                : isActive
                                                  ? isLoanOfficer
                                                    ? "border-emerald-500 bg-emerald-600/80 text-white shadow-[0_0_16px_rgba(16,185,129,0.4)]"
                                                    : "border-blue-500 bg-blue-500 text-white shadow-[0_0_16px_rgba(59,130,246,0.4)]"
                                                  : isLoanOfficer
                                                    ? "border-emerald-600/40 bg-emerald-900/20 text-emerald-400 hover:bg-emerald-800/30 hover:border-emerald-500/60 cursor-pointer"
                                                    : "border-white/15 bg-white/5 text-gray-300 hover:bg-white/10 hover:border-white/30 cursor-pointer"
                                              }`}
                                          >
                                            <span className={isLoanOfficer && !isActive ? "text-emerald-400" : ""}>{icon}</span>
                                            {/* Mobile: show label only when active; Desktop: always */}
                                            <span className={isActive ? "inline" : "hidden sm:inline"}>{label}</span>
                                          </button>
                                        );
                                      })}
                                    </div>

                                    {/* MLO attribution — desktop: inline bar; mobile: compact text line */}
                                    {mloParticipantName && (() => {
                                      const cleanName = mloParticipantName.replace(/^sip_/i, '').replace(/_/g, ' ').trim();
                                      const initials = cleanName.split(' ').map((w: string) => w[0]).filter(Boolean).join('').slice(0, 2).toUpperCase();
                                      return (
                                        <>
                                          {/* Desktop bar */}
                                          <div className="hidden sm:flex items-center gap-2.5 w-full max-w-sm mx-auto px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-gray-200">
                                            <div className="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center text-[10px] font-bold text-white shrink-0">
                                              {initials}
                                            </div>
                                            <span>
                                              Your loan officer: <span className="font-semibold">{cleanName}</span>
                                              {section0Ui?.lender?.nmls && <>, NMLS #{section0Ui.lender.nmls}</>}
                                              {section0Ui?.lender?.phone && (
                                                <> · <a href={`tel:${section0Ui.lender.phone.replace(/[^\d+]/g, '')}`} className="text-[#00b4d8] hover:underline">{section0Ui.lender.phone}</a></>
                                              )}
                                            </span>
                                          </div>
                                          {/* Mobile compact line */}
                                          <p className="sm:hidden text-[9px] text-gray-400 text-center leading-snug">
                                            Your LO: {cleanName}
                                            {section0Ui?.lender?.nmls && `, NMLS #${section0Ui.lender.nmls}`}
                                            {section0Ui?.lender?.phone && ` · ${section0Ui.lender.phone}`}
                                          </p>
                                        </>
                                      );
                                    })()}
                                  </div>
                                )}

                                {/* Trust Footer — Section 0 footer with the flag on, the demo footer otherwise */}
                                {section0Ui ? (
                                  <Section0Footer lender={section0Ui.lender} showOtherWays={!awaitingChannel} />
                                ) : (
                                <div className="shrink-0 px-3 py-1.5 md:py-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[9px] sm:text-[10px] md:text-xs text-gray-400 bg-[#07090f] border-t border-white/15">
                                  <span className="flex items-center gap-1">
                                    <Lock className="h-2.5 w-2.5 sm:h-3 sm:w-3 text-emerald-400" />
                                    <span className="hidden sm:inline">
                                      Your information is secure and never
                                      shared.
                                    </span>
                                    <span className="sm:hidden">
                                      Secure & private.
                                    </span>
                                  </span>
                                  <span className="h-3 w-px bg-white/20 hidden sm:block" />
                                  <span className="flex items-center gap-1">
                                    <Clock className="h-2.5 w-2.5 sm:h-3 sm:w-3 text-[#00b4d8]" />
                                    AI-Powered. Human-Focused. 24/7.
                                  </span>
                                </div>
                                )}
                              </div>

                              <RoomAudioRenderer />
                            </LiveKitRoom>
                          </motion.div>
                        )}
                    </AnimatePresence>

                    {flowPhase === "error" && (
                      <motion.div
                        key="error-view"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="flex flex-col items-center justify-center text-center px-6"
                      >
                        <div className="w-16 h-16 rounded-2xl bg-red-500/10 flex items-center justify-center mb-6">
                          <ShieldAlert className="w-8 h-8 text-red-500" />
                        </div>
                        <h3 className="text-xl font-bold text-white mb-2 tracking-tight">
                          Connection Failed
                        </h3>
                        <p className="text-gray-400 text-sm max-w-[280px] mb-8">
                          {connectionStatus ||
                            "We're having trouble reaching our AI services. Please check your connection and try again."}
                        </p>
                        <button
                          onClick={() => {
                            const saved = loadSession();
                            if (saved) {
                              restoreSessionSnapshot(saved);
                            } else {
                              restartSession();
                            }
                          }}
                          disabled={isOffline}
                          className="flex items-center gap-2 bg-white text-black px-8 py-3 rounded-xl font-bold hover:bg-[#00b4d8] hover:text-white transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <RefreshCw className="h-4 w-4" />
                          {isOffline ? "Waiting for Internet..." : loadSession() ? "Continue Session" : "Start New Session"}
                        </button>
                      </motion.div>
                    )}

                    {flowPhase === "closing-mlo" && (
                      <motion.div
                        key="closing-mlo-view"
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ type: "spring", damping: 20, stiffness: 220 }}
                        className="flex flex-col items-center justify-center px-4 sm:px-6 w-full h-full max-w-md mx-auto overflow-y-auto py-6 relative"
                      >
                        {/* Glowing Checkmark Badge */}
                        <motion.div
                          initial={{ scale: 0 }}
                          animate={{ scale: 1 }}
                          transition={{
                            type: "spring",
                            damping: 15,
                            stiffness: 200,
                            delay: 0.1,
                          }}
                          className="relative mb-3 sm:mb-5"
                        >
                          <div className="absolute inset-0 rounded-full bg-[#00b4d8] blur-xl opacity-30 animate-pulse" />
                          <div className="w-14 h-14 sm:w-18 sm:h-18 md:w-20 md:h-20 rounded-full bg-gradient-to-br from-[#00b4d8] to-[#023e8a] flex items-center justify-center shadow-[0_0_30px_rgba(0,180,216,0.35)] border-4 border-[#0B0F19] relative z-10">
                            <Check className="w-7 h-7 sm:w-9 sm:h-9 md:w-10 md:h-10 text-white stroke-[3px]" />
                          </div>
                        </motion.div>

                        <h3 className="text-2xl sm:text-3xl font-black text-white mb-1 sm:mb-1.5 tracking-tight text-center">
                          Call Complete
                        </h3>
                        <p className="text-gray-400 text-xs sm:text-sm mb-4 sm:mb-6 text-center max-w-xs">
                          Thank you for speaking with our Loan Officer.
                        </p>

                        {/* Call Summary Card */}
                        <div className="w-full bg-[#131b2e]/80 border border-white/10 rounded-2xl p-4 sm:p-5 mb-4 sm:mb-6 backdrop-blur-md shadow-lg">
                          <div className="flex justify-between items-center mb-2.5 sm:mb-3">
                            <span className="text-gray-400 text-[10px] sm:text-xs font-medium uppercase tracking-wider">
                              Duration
                            </span>
                            <span className="text-white font-mono tabular-nums text-sm sm:text-base font-bold text-[#00b4d8]">
                              {formatTime(mloCallSeconds)}
                            </span>
                          </div>
                          <div className="flex justify-between items-center mb-3 sm:mb-4">
                            <span className="text-gray-400 text-[10px] sm:text-xs font-medium uppercase tracking-wider">
                              Officer
                            </span>
                            <span className="text-white text-sm sm:text-base font-semibold">
                              {mloParticipantName
                                ? mloParticipantName.replace("sip_", "")
                                : "Assigned Expert"}
                            </span>
                          </div>
                          <div className="w-full h-px bg-white/10 mb-3 sm:mb-3.5" />
                          <p className="text-[9px] sm:text-[10px] text-gray-500 text-center uppercase tracking-widest font-semibold leading-relaxed">
                            This conversation was recorded
                            <br />
                            for quality and compliance.
                          </p>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex flex-col gap-2.5 sm:gap-3 w-full">
                          <button
                            onClick={async () => {
                              setMloClosingCountdown(null);
                              // Restore session snapshot so Stage 5 profile & panel state are correct
                              const savedSnap = loadSession();
                              if (savedSnap) {
                                console.log("[ui]: ♻️ Hydrating Stage 5 context from localStorage before returning to Ailana.");
                                setActiveStage(savedSnap.activeStage);
                                setBorrowerProfile(savedSnap.borrowerProfile);
                                setIsAffordabilityPanelOpen(savedSnap.isAffordabilityPanelOpen);
                                setHasSubmittedAus(savedSnap.hasSubmittedAus);
                                setPanelClosedByUser(savedSnap.panelClosedByUser);
                              }
                              if (isLkConnected) {
                                console.log("[ui]: ☀️ Returning to Ailana from Loan Officer call. Waking up agent in existing session...");
                                setFlowPhase("live");
                                setPendingMode("video");
                                try {
                                  const payload = new TextEncoder().encode(JSON.stringify({ message: "SYSTEM_RESUME_AGENT" }));
                                  await (window as any).lkPublishData?.(payload, { topic: "lk-chat", reliable: true });
                                } catch (e) {
                                  console.warn("[ui]: Failed to send SYSTEM_RESUME_AGENT", e);
                                }
                              } else {
                                const saved = loadSession();
                                if (saved) {
                                  restoreSessionSnapshot(saved);
                                } else {
                                  restartSession("video");
                                }
                              }
                            }}
                            className="w-full py-2.5 sm:py-3.5 rounded-xl bg-gradient-to-r from-[#00b4d8] to-[#023e8a] text-white text-sm sm:text-base font-bold hover:shadow-[0_0_20px_rgba(0,180,216,0.4)] transition-all flex items-center justify-center gap-2 cursor-pointer relative overflow-hidden group"
                          >
                            <div className="absolute inset-0 bg-white/20 translate-y-full group-hover:translate-y-0 transition-transform" />
                            <Bot className="w-4 h-4 sm:w-5 sm:h-5 relative z-10" />
                            <span className="relative z-10">Return to Ailana</span>
                          </button>

                          <button
                            onClick={() => {
                              setMloClosingCountdown(0);
                              setIsOpen(false);
                            }}
                            className="w-full py-2.5 sm:py-3 rounded-xl border border-white/20 text-gray-300 hover:text-white hover:bg-white/10 text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                            Close Session
                          </button>
                        </div>

                        {/* Circular progress countdown indicator */}
                        {mloClosingCountdown !== null && mloClosingCountdown > 0 && (
                          <div className="absolute top-2 right-2 sm:top-4 sm:right-4 flex items-center gap-1.5 opacity-60 bg-white/5 px-2.5 py-1 rounded-full border border-white/10 backdrop-blur-sm">
                            <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 transform -rotate-90">
                              <circle
                                cx="8"
                                cy="8"
                                r="6"
                                fill="transparent"
                                stroke="currentColor"
                                strokeWidth="2"
                                className="text-white/20"
                              />
                              <circle
                                cx="8"
                                cy="8"
                                r="6"
                                fill="transparent"
                                stroke="currentColor"
                                strokeWidth="2"
                                className="text-[#00b4d8]"
                                strokeDasharray="37.7"
                                strokeDashoffset={
                                  37.7 - (mloClosingCountdown / 10) * 37.7
                                }
                              />
                            </svg>
                            <span className="text-[9px] sm:text-[11px] font-mono font-medium text-white">
                              {mloClosingCountdown}s
                            </span>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </motion.div>

                    {/* ── Affordability Panel: Desktop Inline Split (lg+) ── */}
                    <AnimatePresence>
                      {isAffordabilityPanelOpen && pendingMode !== 'loan-officer' && (() => {
                        // apEligiblePrograms and apDefaultProgram are memoized at component top-level
                        // to prevent unstable references and premature tab reversions


                        // Map borrowerProfile → AffordabilityPanelNew props
                        const apRawMode = borrowerProfile?.affordability_mode ?? 'stated';
                        const apDataMode: AffordabilityDataMode = apRawMode === 'pulled' ? 'pulled' : apRawMode === 'verified' ? 'pulled' : 'stated';
                        const apMonthlyIncome = (() => {
                          const annual = borrowerProfile?.gross_annual_income ?? borrowerProfile?.grossAnnualIncome ?? 120000;
                          return Math.round(annual / 12);
                        })();
                        const apMonthlyDebts = borrowerProfile?.monthly_debt ?? borrowerProfile?.totalMonthlyDebt ?? 500;
                        const apTargetPrice = borrowerProfile?.target_price ?? borrowerProfile?.targetPrice ?? borrowerProfile?.affordability_purchase_price ?? 350000;
                        // The down payment question asks for the cash available for the down payment AND
                        // closing costs, so this is the borrower's total cash — the purchase panel splits it
                        // (down payment = cash minus estimated closing costs). Unknown → program minimum.
                        const apCashAvailable: number | null = borrowerProfile?.down_payment ?? borrowerProfile?.downPayment ?? borrowerProfile?.affordability_down_payment ?? null;

                        const apCreditScore = (() => {
                          if (borrowerProfile?.verified_credit_score) return Number(borrowerProfile.verified_credit_score);
                          if (borrowerProfile?.verifiedCreditScore)   return Number(borrowerProfile.verifiedCreditScore);
                          if (borrowerProfile?.stated_credit_score)   return Number(borrowerProfile.stated_credit_score);
                          if (borrowerProfile?.statedCreditScore)     return Number(borrowerProfile.statedCreditScore);
                          if (borrowerProfile?.credit_score)          return Number(borrowerProfile.credit_score);
                          if (borrowerProfile?.creditScore)           return Number(borrowerProfile.creditScore);
                          const rawRange = borrowerProfile?.credit_range || borrowerProfile?.creditRange;
                          if (rawRange) {
                            const match = String(rawRange).match(/\d+/);
                            if (match) return parseInt(match[0], 10);
                          }
                          return undefined; // panel shows N/A — no fabrication
                        })();

                        // ── Phase 3: Dynamic transaction type derivation ──
                        const apTransactionType: TransactionType =
                          borrowerProfile?.transaction_type ||
                          (borrowerProfile?.mortgage_goal === 'refinance' ? 'TT-REF' :
                           borrowerProfile?.transaction_type === 'TT-HEQ' ? 'TT-HEQ' :
                           borrowerProfile?.mortgage_goal === 'equity' || borrowerProfile?.mortgage_goal === 'heloc' ? 'TT-HEL' :
                           'TT-PUR');
                        const apCashOutIntent = borrowerProfile?.refinance_type === 'cash_out';

                        // ── Phase 3: Build mode-appropriate initial assumptions ──
                        const apInitialAssumptions = (() => {
                          if (apTransactionType === 'TT-REF') {
                            const homeValue = borrowerProfile?.property_value ?? 500000;
                            const payoff = borrowerProfile?.first_mortgage_balance ?? 300000;
                            const currentPayment = borrowerProfile?.current_mortgage_payment ?? 2204;
                            const rate = borrowerProfile?.current_mortgage_rate ?? 6.125;
                            const termYears = borrowerProfile?.remaining_term_years ?? 30;
                            if (apCashOutIntent) {
                              return {
                                refiCO: {
                                  homeValue,
                                  payoff,
                                  cashOut: borrowerProfile?.cash_out_amount ?? 30000,
                                  rate,
                                  term: termYears,
                                  currentPayment,
                                },
                              };
                            }
                            return {
                              refiRT: {
                                homeValue,
                                payoff,
                                rate,
                                term: termYears,
                                currentPayment,
                              },
                            };
                          }
                          if (apTransactionType === 'TT-HEL') {
                            return {
                              heloc: {
                                homeValue: borrowerProfile?.property_value ?? 500000,
                                firstBalance: borrowerProfile?.first_mortgage_balance ?? 300000,
                                lineAmount: borrowerProfile?.heloc_line_amount ?? 50000,
                                drawRate: 8.5,
                              },
                            };
                          }
                          if (apTransactionType === 'TT-HEQ') {
                            return {
                              heq: {
                                homeValue: borrowerProfile?.property_value ?? 500000,
                                firstBalance: borrowerProfile?.first_mortgage_balance ?? 300000,
                                lineAmount: borrowerProfile?.heloc_line_amount ?? 50000,
                                rate: 7.5,
                                term: 15,
                              },
                            };
                          }
                          // Default: Purchase
                          return {
                            purchase: {
                              price: apTargetPrice,
                            },
                          };
                        })();

                        // ── Phase 3: Track-specific header label ──
                        const apHeaderLabel =
                          apTransactionType === 'TT-REF'
                            ? (apCashOutIntent ? 'Cash-Out Refinance Summary' : 'Refinance Summary')
                            : apTransactionType === 'TT-HEL'
                              ? 'HELOC Summary'
                              : apTransactionType === 'TT-HEQ'
                                ? 'Home Equity Loan Summary'
                                : 'Affordability Summary';

                        const apIsSubmitted = !!(
                          hasSubmittedAus ||
                          borrowerProfile?.affordability_submitted ||
                          borrowerProfile?.affordability_aus_status ||
                          borrowerProfile?.stage === '3B' ||
                          borrowerProfile?.stage === '4' ||
                          activeStage === '3B' ||
                          activeStage === '4'
                        );

                        const handleClose = () => {
                          setIsAffordabilityPanelOpen(false);
                          setPanelClosedByUser(true);
                        };

                        const handleSoftPull = async () => {
                          handleClose();
                          if ((window as any).lkPublishData) {
                            const encoder = new TextEncoder();
                            const payload = encoder.encode(JSON.stringify({ message: 'SYSTEM_STAGE_UPDATE_UPGRADE' }));
                            await (window as any).lkPublishData(payload, { topic: 'lk-chat', reliable: true });
                          }
                        };

                        const handleSubmitReview = async () => {
                          setHasSubmittedAus(true);
                          setIsAffordabilityPanelOpen(false);
                          setPanelClosedByUser(true);
                          console.log('[ui-affordability]: Submitted review via new panel');
                          try {
                            const encoder = new TextEncoder();
                            if ((window as any).lkPublishData) {
                              const startPayload = encoder.encode(JSON.stringify({ message: 'SYSTEM_AUS_SUBMIT_STARTED' }));
                              await (window as any).lkPublishData(startPayload, { topic: 'lk-chat', reliable: true });
                            }
                            const payload = encoder.encode(JSON.stringify({ message: 'SYSTEM_AUS_SUBMITTED:approve_eligible' }));
                            if ((window as any).lkPublishData) {
                              await (window as any).lkPublishData(payload, { topic: 'lk-chat', reliable: true });
                            }
                          } catch (err) {
                            console.warn('[ui]: Failed to publish AUS submission event:', err);
                          }
                        };



                        const useV2 = apTransactionType === 'TT-PUR';

                        // Stated mode needs the one-time account setup + soft pull first, which Ailana offers.
                        const handlePanelSubmit = async () => {
                          if (apRawMode !== 'stated') return handleSubmitReview();
                          const payload = new TextEncoder().encode(JSON.stringify({ message: 'SYSTEM_PANEL_SUBMIT_TAPPED' }));
                          await (window as any).lkPublishData?.(payload, { topic: 'lk-chat', reliable: true });
                        };

                        const handleEditData = async () => {
                          if ((window as any).lkPublishData) {
                            const encoder = new TextEncoder();
                            const payload = encoder.encode(JSON.stringify({ message: 'I need to correct my income or monthly debts' }));
                            await (window as any).lkPublishData(payload, { topic: 'lk-chat', reliable: true });
                          }
                        };

                        const panelNode = useV2 ? (
                          <AffordabilityPanelV2
                            transactionType={apTransactionType}
                            defaultProgram={apDefaultProgram}
                            cashAvailable={apCashAvailable}
                            dataMode={apDataMode}
                            income={apMonthlyIncome}
                            monthlyDebts={apMonthlyDebts}
                            eligiblePrograms={apEligiblePrograms}
                            initialAssumptions={apInitialAssumptions}
                            onRequestSoftPull={handleSoftPull}
                            onEditData={handleEditData}
                            onSubmitReview={handlePanelSubmit}
                            showAilanaLine={false}
                            ailanaLine={`Here is what your numbers look like at $${apTargetPrice.toLocaleString('en-US')}.`}
                          />
                        ) : (
                          <AffordabilityPanelNew
                            transactionType={apTransactionType}
                            cashOutIntent={apCashOutIntent}
                            dataMode={apDataMode}
                            income={apMonthlyIncome}
                            monthlyDebts={apMonthlyDebts}
                            creditScore={apCreditScore}
                            statedDownPaymentDollars={apCashAvailable ?? 70000 /* refinance / HELOC panel: unchanged */}
                            lockedMode={true}
                            eligiblePrograms={apEligiblePrograms}
                            defaultProgram={apDefaultProgram}
                            isSubmitted={apIsSubmitted}
                            initialAssumptions={apInitialAssumptions}
                            onRequestSoftPull={handleSoftPull}
                            onSubmitReview={handlePanelSubmit}
                          />
                        );

                        return (
                          <>
                            {/* Desktop: inline split panel (lg+) */}
                            <motion.div
                              key="affordability-panel-inline"
                              layout
                              initial={{ opacity: 0, x: 50 }}
                              animate={{ opacity: 1, x: 0, transition: { delay: 0.08, type: 'spring', stiffness: 280, damping: 26 } }}
                              exit={{ opacity: 0, x: 50, transition: { type: 'spring', stiffness: 300, damping: 30 } }}
                              className={`hidden lg:flex w-[45%] xl:w-[42%] min-w-[390px] max-w-[560px] h-full flex-col shrink-0 border-l z-10 order-2 overflow-hidden ${
                                useV2 ? 'border-gray-200 bg-[#F7F8FC]' : 'border-white/10 bg-[#080c14]/80'
                              }`}
                            >
                              {/* Panel header */}
                              <div className={`flex items-center justify-between px-5 py-3.5 shrink-0 ${
                                useV2 ? 'bg-white border-b border-gray-200' : 'bg-[#131b2e]/90 border-b border-gray-800/80'
                              }`}>
                                <div className="flex items-center gap-2.5">
                                  {!useV2 && <SlidersHorizontal className="w-4 h-4 text-[#00b4d8]" />}
                                  <span className={`text-sm font-bold tracking-wide ${useV2 ? 'text-[#061234]' : 'text-white'}`}>{apHeaderLabel}</span>
                                  {useV2 ? (
                                    <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold border border-gray-300 text-gray-500 bg-gray-50">
                                      {apRawMode === 'stated' ? 'Your estimates' : 'Verified'}
                                    </span>
                                  ) : (
                                    <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                                      apRawMode === 'stated'
                                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    }`}>
                                      {apRawMode === 'stated' ? 'Stated' : 'Verified'}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={handleClose}
                                    title="Minimize"
                                    className={`p-1.5 rounded-lg transition cursor-pointer ${
                                      useV2 ? 'text-gray-400 hover:text-gray-700 hover:bg-gray-100' : 'text-gray-400 hover:text-white hover:bg-white/10'
                                    }`}
                                  >
                                    <Minus className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleClose}
                                    title="Close"
                                    className={`p-1.5 rounded-lg transition cursor-pointer ${
                                      useV2 ? 'text-gray-400 hover:text-gray-700 hover:bg-gray-100' : 'text-gray-400 hover:text-white hover:bg-white/10'
                                    }`}
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                              {/* Panel body */}
                              <div className={`flex-1 overflow-y-auto ${useV2 ? 'p-3 bg-[#F7F8FC]' : ''}`}>
                                {panelNode}
                              </div>
                            </motion.div>

                            {/* Mobile: popup modal (< lg) */}
                            <motion.div
                              key="affordability-panel-mobile-backdrop"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.18 }}
                              className="lg:hidden fixed inset-0 z-[300] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md"
                              onClick={(e) => { if (e.target === e.currentTarget) handleClose(); }}
                            >
                              <motion.div
                                key="affordability-panel-mobile-modal"
                                initial={{ opacity: 0, scale: 0.94, y: 15 }}
                                animate={{ opacity: 1, scale: 1, y: 0, transition: { type: 'spring', stiffness: 340, damping: 28 } }}
                                exit={{ opacity: 0, scale: 0.94, y: 15, transition: { duration: 0.18 } }}
                                className={`relative w-full max-w-lg rounded-2xl overflow-hidden flex flex-col max-h-[90dvh] ${
                                  useV2 ? 'bg-[#F7F8FC] border border-gray-200 shadow-[0_10px_50px_rgba(0,0,0,0.15)]' : 'bg-[#0b0f19]/98 border border-[#00b4d8]/30 shadow-[0_0_60px_rgba(0,180,216,0.25)]'
                                }`}
                              >
                                {/* Modal header */}
                                <div className={`flex items-center justify-between px-5 py-3.5 shrink-0 ${
                                  useV2 ? 'bg-white border-b border-gray-200' : 'bg-[#131b2e]/90 border-b border-gray-800/80'
                                }`}>
                                  <div className="flex items-center gap-2.5">
                                    {!useV2 && <SlidersHorizontal className="w-4 h-4 text-[#00b4d8]" />}
                                    <span className={`text-sm font-bold tracking-wide ${useV2 ? 'text-[#061234]' : 'text-white'}`}>{apHeaderLabel}</span>
                                    {useV2 ? (
                                      <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold border border-gray-300 text-gray-500 bg-gray-50">
                                        {apRawMode === 'stated' ? 'Your estimates' : 'Verified'}
                                      </span>
                                    ) : (
                                      <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                                        apRawMode === 'stated'
                                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                      }`}>
                                        {apRawMode === 'stated' ? 'Stated' : 'Verified'}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={handleClose}
                                      title="Minimize"
                                      className={`p-1.5 rounded-lg transition cursor-pointer ${
                                        useV2 ? 'text-gray-400 hover:text-gray-700 hover:bg-gray-100' : 'text-gray-400 hover:text-white hover:bg-white/10'
                                      }`}
                                    >
                                      <Minus className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={handleClose}
                                      title="Close"
                                      className={`p-1.5 rounded-lg transition cursor-pointer ${
                                        useV2 ? 'text-gray-400 hover:text-gray-700 hover:bg-gray-100' : 'text-gray-400 hover:text-white hover:bg-white/10'
                                      }`}
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                                {/* Modal body — v2 shows Ailana line on mobile */}
                                <div className={`flex-1 overflow-y-auto ${useV2 ? 'p-3 bg-[#F7F8FC]' : ''}`}>
                                  {useV2 ? (
                                    <AffordabilityPanelV2
                                      transactionType={apTransactionType}
                                      defaultProgram={apDefaultProgram}
                                      cashAvailable={apCashAvailable}
                                      dataMode={apDataMode}
                                      income={apMonthlyIncome}
                                      monthlyDebts={apMonthlyDebts}
                                      eligiblePrograms={apEligiblePrograms}
                                      initialAssumptions={apInitialAssumptions}
                                      onRequestSoftPull={handleSoftPull}
                                      onEditData={handleEditData}
                                      onSubmitReview={handlePanelSubmit}
                                      showAilanaLine={true}
                                      ailanaLine={`Here is what your numbers look like at $${apTargetPrice.toLocaleString('en-US')}.`}
                                    />
                                  ) : panelNode}
                                </div>
                              </motion.div>
                            </motion.div>
                          </>
                        );
                      })()}
                    </AnimatePresence>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      <ActionButton
        onClick={() => {
          if (isSessionRecoverable()) {
            const snap = loadSession();
            if (snap) {
              setHasRecoverableSession(true);
              setRecoverySnapshot(snap);
              setFlowPhase("idle");
              flowPhaseRef.current = "idle";
              setIsOpen(true);
              return;
            }
          }

          setIsOpen(true);
          if (flowPhaseRef.current === "idle") {
            playConnectingSound();
            setFlowPhase("connecting");
            flowPhaseRef.current = "connecting";
            setPendingMode("video");
            freshStartRef.current = true;
            fetchToken("video");
          }
        }}
      />
    </>
  );
}
