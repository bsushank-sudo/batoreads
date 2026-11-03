// Moderator experience — deliberately light and separate from the owner
// dashboard: a "Flag profile" action on profile pages, and a small view
// listing the flags this moderator has submitted and their status.
// Moderators cannot delete anything, change roles, or see the dashboard.
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Flag, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { api } from "./api";
import { useApp } from "./ctx";
import { EmptyState, SectionHead } from "./bits";
import { monthYear } from "./types";

// ---------------------------------------------------------- flag a profile
export function FlagProfileDialog({ open, onOpenChange, username }: { open: boolean; onOpenChange: (o: boolean) => void; username: string }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // every close path (submit, cancel, escape, backdrop) flows through here —
  // reset then, so the dialog is always clean the next time it opens
  const handleOpenChange = (o: boolean) => {
    if (!o) { setReason(""); setError(""); }
    onOpenChange(o);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = reason.trim();
    if (r.length < 3) { setError("Say in a few words what's wrong — the owner needs something to go on."); return; }
    setBusy(true);
    setError("");
    const res = await api("/api/mod/flag", { method: "POST", body: JSON.stringify({ username, reason: r }) });
    const d = await res.json().catch(() => ({}) as Record<string, unknown>);
    setBusy(false);
    if (!res.ok) { setError(String(d.error || "Couldn't submit the flag — try again")); return; }
    handleOpenChange(false);
    toast.success(`Flagged @${username} — the site owner will review it`);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="border-zinc-800 bg-zinc-950 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Flag className="size-4 text-orange-400" /> Flag @{username}
          </DialogTitle>
          <DialogDescription className="text-zinc-500">
            Send this profile to the site owner for review. A short reason is required; the reader is never told who flagged them or why.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Textarea
              value={reason}
              onChange={e => setReason(e.target.value)}
              maxLength={300}
              rows={3}
              autoFocus
              placeholder="e.g. shelf content breaks the community rules"
              aria-label="Reason"
              className="scroll-thin min-h-20 border-zinc-800 bg-zinc-900 focus-visible:ring-orange-500/30"
            />
            <p className="text-right text-[11px] text-zinc-600">{reason.length}/300</p>
          </div>
          {error && <p className="text-sm text-red-400">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || reason.trim().length < 3} className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400">
              {busy && <Loader2 className="size-4 animate-spin" />} Send to owner
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------- my flags (mod view)
type MyFlag = { id: number; target: string; reason: string; status: string; createdAt: string };

const FLAG_STATUS: Record<string, { label: string; cls: string }> = {
  open: { label: "Open", cls: "border-amber-400/40 bg-amber-400/10 text-amber-200" },
  resolved: { label: "Resolved", cls: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300" },
  dismissed: { label: "Dismissed", cls: "border-zinc-700 bg-zinc-900 text-zinc-400" },
};

export function ModerationView() {
  const { user, setView } = useApp();
  const [flags, setFlags] = useState<MyFlag[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api("/api/mod/flag")
      .then(async r => {
        if (!alive) return;
        if (!r.ok) { setError("Couldn't load your flags right now"); return; }
        const d = await r.json();
        if (alive) setFlags(d.flags ?? []);
      })
      .catch(() => { if (alive) setError("Couldn't load your flags right now"); });
    return () => { alive = false; };
  }, []);

  // non-moderators (or a stale session) never see content here
  if (!user || user.isAdmin || user.role !== "moderator") {
    return (
      <EmptyState icon={ShieldCheck} title="Moderators only" sub="This view is for BatoReads moderators.">
        <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => setView({ name: "home" })}>
          Back to The Shelf
        </Button>
      </EmptyState>
    );
  }

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Moderation"
        title="Your flags"
        sub={<>You help keep BatoReads tidy: flag profiles that break the community rules and the site owner reviews them. You can&apos;t remove anything yourself — flagging is reporting, not acting. The reader is never told who flagged them.</>}
      />

      {error && <EmptyState icon={ShieldCheck} title={error} />}

      {flags === null && !error && (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-lg bg-zinc-900" />)}
        </div>
      )}

      {flags !== null && flags.length === 0 && (
        <EmptyState
          icon={Flag}
          title="No flags yet"
          sub="Open a reader's profile and use the flag button when something breaks the community rules."
        />
      )}

      {flags !== null && flags.length > 0 && (
        <ul className="space-y-2.5">
          {flags.map(f => {
            const s = FLAG_STATUS[f.status] ?? FLAG_STATUS.open;
            return (
              <li key={f.id} className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-4">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                  <button
                    type="button"
                    onClick={() => setView({ name: "profile", username: f.target, from: "discover" })}
                    className="text-sm font-semibold text-orange-300 hover:underline"
                  >
                    @{f.target}
                  </button>
                  <span className={cn("rounded-full border px-2 py-px text-[10px] font-semibold uppercase tracking-wide", s.cls)}>{s.label}</span>
                  <span className="ms-auto text-[11px] text-zinc-600">{monthYear(f.createdAt)}</span>
                </div>
                <p className="mt-1.5 line-clamp-3 text-[13px] leading-relaxed text-zinc-400">{f.reason}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
