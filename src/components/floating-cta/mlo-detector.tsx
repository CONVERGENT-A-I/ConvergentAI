"use client";

import { useEffect, useState } from "react";
import { useRemoteParticipants, useRoomContext } from "@livekit/components-react";
import { RoomEvent } from "livekit-client";

/**
 * LiveAgent R1 (LA-211) customer states. Only populated when the backend runs with
 * LIVEAGENT_INTEGRATION_ENABLED (it then sends SYSTEM_MLO_RINGING and the officer's name/NMLS);
 * otherwise it stays empty and the screens look exactly as before.
 */
export interface LiveAgentTransferInfo {
  ringing: boolean;
  agentName: string | null;
  agentNmls: string | null;
}

export const EMPTY_LIVE_AGENT_INFO: LiveAgentTransferInfo = { ringing: false, agentName: null, agentNmls: null };

interface MloDetectorProps {
  onMloStatusChange: (joined: boolean, name: string | null) => void;
  onLiveAgentInfo?: (info: LiveAgentTransferInfo) => void;
}

const cleanText = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

export function MloDetector({ onMloStatusChange, onLiveAgentInfo }: MloDetectorProps) {
  const participants = useRemoteParticipants();
  const room = useRoomContext();
  const [humanAnswer, setHumanAnswer] = useState<{ extension?: string; queueName?: string; queueNumber?: string } | null>(null);

  useEffect(() => {
    const handler = (payload: Uint8Array, _participant?: unknown, _kind?: unknown, topic?: string) => {
      if (topic && topic !== "lk-chat") return;
      try {
        const data = JSON.parse(new TextDecoder().decode(payload));
        if (data?.message === "SYSTEM_MLO_RINGING") {
          onLiveAgentInfo?.({ ringing: true, agentName: null, agentNmls: null });
        } else if (data?.message === "SYSTEM_MLO_AGENT_CONNECTED") {
          setHumanAnswer({ extension: data.extension, queueName: data.queueName, queueNumber: data.queueNumber });
          const agentName = cleanText(data.agentName, 80);
          const agentNmls = cleanText(data.agentNmls, 20);
          if (agentName || agentNmls) onLiveAgentInfo?.({ ringing: false, agentName, agentNmls });
        } else if (data?.message === "SYSTEM_MLO_UNSUPPORTED") {
          setHumanAnswer(null);
          onLiveAgentInfo?.(EMPTY_LIVE_AGENT_INFO);
        }
      } catch { /* ignore non-JSON data */ }
    };
    room.on(RoomEvent.DataReceived, handler);
    return () => { room.off(RoomEvent.DataReceived, handler); };
  }, [room, onLiveAgentInfo]);

  useEffect(() => {
    const mloParticipant = participants.find((p) => {
      const isSip = p.identity.startsWith("sip_") || p.identity.includes("sip");
      if (!isSip) return false;

      // FusionPBX answers on behalf of the queue. sip.callStatus=active is not
      // proof that a human answered; require the backend ESL confirmation too.
      return Boolean(humanAnswer) && p.attributes?.["sip.callStatus"] === "active";
    });

    if (mloParticipant) {
      const label = humanAnswer?.queueName
        ? `${humanAnswer.queueName}${humanAnswer.queueNumber ? ` (${humanAnswer.queueNumber})` : ""}`
        : humanAnswer?.extension ? `Loan Officer ${humanAnswer.extension}` : mloParticipant.name || mloParticipant.identity;
      onMloStatusChange(true, label);
    } else {
      onMloStatusChange(false, null);
    }
  }, [participants, humanAnswer, onMloStatusChange]);

  return null;
}
