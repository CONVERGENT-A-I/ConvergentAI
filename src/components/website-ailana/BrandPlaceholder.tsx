"use client";

import Image from "next/image";

/**
 * Static ConvergentAI placeholder for the avatar space when there is no live video
 * (asleep, voice-only fallback, unavailable). David: never show a still photo of Ailana.
 */
export function BrandPlaceholder() {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[#030712]" aria-hidden="true">
      <div className="absolute w-48 h-48 rounded-full bg-gradient-to-tr from-[#2435F3] via-[#5F43D9] to-[#22C5CC] opacity-40 blur-3xl" />
      <div className="relative w-24 h-24 rounded-full border border-white/15 bg-[#030712]/95 shadow-[0_0_30px_rgba(36,53,243,0.35)] flex items-center justify-center">
        <div className="relative w-14 h-14">
          <Image
            src="/newassets/ConvergentAI_logo_package/ConvergentAI_icon_mark_reverse.svg"
            alt=""
            fill
            className="object-contain"
            sizes="56px"
          />
        </div>
      </div>
    </div>
  );
}
