"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { recordPageView } from "@/lib/website-visit";

/** Records pages viewed this visit for Website Ailana's high-intent alerts. Renders nothing. */
export function VisitTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname) recordPageView(pathname);
  }, [pathname]);
  return null;
}
