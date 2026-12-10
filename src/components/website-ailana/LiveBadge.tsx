"use client";

interface LiveBadgeProps {
  variant: "live" | "recording";
}

export function LiveBadge({ variant }: LiveBadgeProps) {
  if (variant === "live") {
    return (
      <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/50 backdrop-blur-sm text-xs font-semibold text-white">
        <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
        Live
      </span>
    );
  }

  return (
    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/50 backdrop-blur-sm text-xs font-semibold text-white">
      <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
      Recording
    </span>
  );
}
