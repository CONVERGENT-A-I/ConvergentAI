"use client";

import { useEffect, type MutableRefObject } from "react";
import { useRoomContext } from "@livekit/components-react";

/**
 * Stage 6: lets the in-session Loan Officer button ask Ailana to confirm the ZIP before anything rings.
 * Ailana switches the screen to the loan officer view herself once the transfer really starts.
 */
export function MloRequestBridge({
  requestRef,
}: {
  requestRef: MutableRefObject<(() => Promise<boolean>) | null>;
}) {
  const room = useRoomContext();
  useEffect(() => {
    requestRef.current = async () => {
      if (room.state !== "connected") return false;
      try {
        await room.localParticipant.publishData(
          new TextEncoder().encode(JSON.stringify({ message: "SYSTEM_REQUEST_MLO_TRANSFER" })),
          { topic: "lk-chat", reliable: true }
        );
        return true;
      } catch (error) {
        console.warn("[ui-loan-officer]: could not ask Ailana to start the transfer.", error);
        return false;
      }
    };
    return () => {
      requestRef.current = null;
    };
  }, [room, requestRef]);
  return null;
}
