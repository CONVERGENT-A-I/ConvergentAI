"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X, FileText, Mail, ExternalLink, Send, Check } from "lucide-react";
import type { ResourceEmailState } from "@/hooks/useWebsiteAilanaSession";
import { AnimatePresence, motion } from "framer-motion";

export interface PanelResource {
  id: string;
  title: string;
  description: string;
  format: string;
  status: "available" | "placeholder";
  url: string;
}

interface ResourcesPanelProps {
  isOpen: boolean;
  onClose: () => void;
  resources: PanelResource[];
  emailState: ResourceEmailState;
  /** Email these published resources; `email` when the visitor typed one in the panel. */
  onEmail: (ids: string[], email?: string) => void;
}

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

const FORMAT_LABELS: Record<string, string> = {
  pdf: "PDF",
  "pdf-one-pager": "One-Pager",
  "pdf-whitepaper": "Whitepaper",
  interactive: "Interactive",
  video: "Video",
};

export function ResourcesPanel({
  isOpen,
  onClose,
  resources,
  emailState,
  onEmail,
}: ResourcesPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    },
    [onClose]
  );

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      document.addEventListener("keydown", handleKeyDown);
      setTimeout(() => {
        const closeBtn = panelRef.current?.querySelector<HTMLElement>('button[aria-label="Close resources panel"]');
        closeBtn?.focus();
      }, 100);
    }
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, handleKeyDown]);

  const [typedEmail, setTypedEmail] = useState("");
  const [typedInvalid, setTypedInvalid] = useState(false);
  const published = resources.filter((r) => r.status === "available");
  const { status, ids: pendingIds, sentIds } = emailState;
  const askingForEmail = status === "needs_email" && pendingIds.length > 0;

  // The email box opens in the footer: bring it into view and put the cursor in it
  const emailInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!askingForEmail) return;
    const t = setTimeout(() => {
      emailInputRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      emailInputRef.current?.focus();
    }, 50);
    return () => clearTimeout(t);
  }, [askingForEmail]);

  const submitTypedEmail = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const email = typedEmail.trim();
      if (!EMAIL_RE.test(email)) {
        setTypedInvalid(true);
        return;
      }
      setTypedInvalid(false);
      onEmail(pendingIds, email);
    },
    [typedEmail, pendingIds, onEmail]
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[190] bg-black/30"
            onClick={onClose}
          />

          {/* Panel */}
          <motion.div
            ref={panelRef}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 300 }}
            role="dialog"
            aria-modal="true"
            aria-label="Resources panel"
            className="fixed top-0 right-0 bottom-0 z-[195] w-full max-w-[400px] bg-bg-primary border-l border-white/[0.08] shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Resources
                </h2>
                <p className="text-xs text-text-muted mt-0.5">
                  Personalized for you
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full bg-white/[0.06] text-white hover:bg-white/[0.12] transition-all cursor-pointer"
                aria-label="Close resources panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Resource cards */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
              {resources.length === 0 && (
                <p className="text-sm text-text-muted text-center py-8">
                  No resources available yet.
                </p>
              )}

              {resources.map((resource) => (
                <ResourceCard
                  key={resource.id}
                  resource={resource}
                  sending={status === "sending" && pendingIds.includes(resource.id)}
                  sent={sentIds.includes(resource.id)}
                  waitingForEmail={askingForEmail && pendingIds.includes(resource.id)}
                  onView={() => {
                    if (resource.status === "available" && resource.url) {
                      window.open(resource.url, "_blank", "noopener,noreferrer");
                    }
                  }}
                  onEmail={() => onEmail([resource.id])}
                />
              ))}
            </div>

            {/* Footer: typed email when none is on file, otherwise send everything published */}
            {published.length > 0 && (
              <div className="px-4 py-3 border-t border-white/[0.06]" aria-live="polite">
                {askingForEmail ? (
                  <form onSubmit={submitTypedEmail} className="space-y-2">
                    <label htmlFor="resources-email" className="block text-xs text-text-secondary">
                      Type your email and I&apos;ll send {pendingIds.length > 1 ? "them" : "it"} right over.
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="resources-email"
                        ref={emailInputRef}
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        value={typedEmail}
                        onChange={(e) => {
                          setTypedEmail(e.target.value);
                          setTypedInvalid(false);
                        }}
                        placeholder="you@yourcreditunion.org"
                        className="flex-1 min-w-0 rounded-lg bg-white/[0.06] border border-white/[0.08] px-3 py-2 text-sm text-white placeholder:text-text-muted focus:outline-none focus:border-brand-blue/60"
                      />
                      <button
                        type="submit"
                        className="shrink-0 flex items-center gap-1.5 py-2 px-3 rounded-lg bg-brand-blue text-white text-sm font-medium hover:brightness-110 transition-all cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        Send
                      </button>
                    </div>
                    {typedInvalid && <p className="text-xs text-red-300">That email doesn&apos;t look complete — please check it.</p>}
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onEmail(published.map((r) => r.id))}
                      disabled={status === "sending"}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-brand-blue/10 text-brand-blue text-sm font-medium hover:bg-brand-blue/20 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                    >
                      <Send className="w-4 h-4" />
                      {status === "sending" ? "Sending..." : "Send all to my email"}
                    </button>
                    {status === "sent" && (
                      <p className="mt-2 text-xs text-brand-teal text-center">Sent — check your inbox in a moment.</p>
                    )}
                    {status === "failed" && (
                      <p className="mt-2 text-xs text-red-300 text-center">I couldn&apos;t send that just now. Please try again in a moment.</p>
                    )}
                  </>
                )}
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

// ── Resource card ───────────────────────────────────────────────────────────

function ResourceCard({
  resource,
  sending,
  sent,
  waitingForEmail,
  onView,
  onEmail,
}: {
  resource: PanelResource;
  sending: boolean;
  sent: boolean;
  waitingForEmail: boolean;
  onView: () => void;
  onEmail: () => void;
}) {
  const isPlaceholder = resource.status === "placeholder";
  const formatLabel = FORMAT_LABELS[resource.format] || resource.format.toUpperCase();

  return (
    <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-4 hover:bg-white/[0.05] transition-colors">
      <div className="flex items-start gap-3">
        {/* File icon */}
        <div className="mt-0.5 shrink-0 w-9 h-9 rounded-lg bg-brand-blue/10 flex items-center justify-center">
          <FileText className="w-4 h-4 text-brand-blue" />
        </div>

        <div className="flex-1 min-w-0">
          {/* Title + format badge */}
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium text-white truncate">
              {resource.title}
            </h3>
            <span className="shrink-0 text-[10px] font-medium text-text-muted bg-white/[0.06] px-1.5 py-0.5 rounded">
              {formatLabel}
            </span>
          </div>

          {/* Description */}
          <p className="text-xs text-text-secondary mt-1 line-clamp-2">
            {resource.description}
          </p>

          {/* Actions */}
          <div className="flex items-center gap-2 mt-3">
            <button
              type="button"
              onClick={onView}
              disabled={isPlaceholder}
              className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md transition-all ${
                isPlaceholder
                  ? "text-text-muted bg-white/[0.03] cursor-not-allowed"
                  : "text-brand-blue bg-brand-blue/10 hover:bg-brand-blue/20 cursor-pointer"
              }`}
            >
              <ExternalLink className="w-3 h-3" />
              {isPlaceholder ? "Coming soon" : "View"}
            </button>

            <button
              type="button"
              onClick={onEmail}
              disabled={isPlaceholder || sending}
              className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md transition-all ${
                isPlaceholder
                  ? "text-text-muted bg-white/[0.03] cursor-not-allowed"
                  : "text-text-secondary bg-white/[0.06] hover:bg-white/[0.12] hover:text-white cursor-pointer"
              }`}
            >
              {sent ? <Check className="w-3 h-3" /> : <Mail className="w-3 h-3" />}
              {isPlaceholder ? "Coming soon" : sending ? "Sending..." : sent ? "Sent" : waitingForEmail ? "Type your email below" : "Email to me"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
