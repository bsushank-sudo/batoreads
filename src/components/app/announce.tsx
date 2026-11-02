// Owner announcements: the banner every visitor (guests included) sees at the
// very top of the site, plus the owner-only dialog that publishes, replaces or
// clears it. Only one announcement is ever active — publishing replaces it.
"use client";

import { useState, type FormEvent, type RefCallback } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Loader2, Megaphone, Trash2, X } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ANNOUNCE_DISMISS_KEY, api } from "./api";
import { useApp } from "./ctx";
import { monthYear, type Announcement } from "./types";

// The message renders as a plain React text node — never HTML — so nothing a
// visitor could do with it can inject markup. Dismissal stores the current
// announcement's updatedAt: a replaced announcement shows again automatically.
export function AnnouncementBanner() {
  const { announcement } = useApp();
  // the signature of the announcement this device dismissed (read once at
  // mount; server render + hydration always happen while announcement is
  // still null, so there is no mismatch)
  const [dismissedAt, setDismissedAt] = useState<string | null>(() => {
    try { return localStorage.getItem(ANNOUNCE_DISMISS_KEY); } catch { return null; }
  });
  // On phones the message clamps to three lines so the banner never eats the
  // first screenful (a long notice used to push the whole page down ~127px).
  // The <p> remounts whenever the announcement or clamp state changes, and the
  // ref callback measures — before paint — whether the clamp actually hides
  // text. So the More/Less toggle only appears when it does something (never
  // on desktop, where there is no clamp).
  const [expanded, setExpanded] = useState(false);
  const [clippable, setClippable] = useState(false);
  const attachText: RefCallback<HTMLParagraphElement> = el => {
    if (el) setClippable(el.scrollHeight > el.clientHeight + 2);
  };

  if (!announcement || dismissedAt === announcement.updatedAt) return null;

  const dismiss = () => {
    try { localStorage.setItem(ANNOUNCE_DISMISS_KEY, announcement.updatedAt); } catch { /* ignore */ }
    setDismissedAt(announcement.updatedAt);
  };

  return (
    <div role="status" className="border-b border-orange-500/25 bg-gradient-to-r from-orange-950/60 via-zinc-950 to-zinc-950">
      <div className="mx-auto flex max-w-7xl items-start gap-2.5 px-4 py-2.5">
        <Megaphone className="mt-0.5 size-4 shrink-0 text-orange-400" aria-hidden />
        <p
          key={`${announcement.updatedAt}-${expanded}`}
          ref={attachText}
          className={cn(
            "min-w-0 flex-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-200",
            !expanded && "line-clamp-3 sm:line-clamp-none",
          )}
        >
          {announcement.message}
        </p>
        {(expanded || clippable) && (
          <button
            type="button"
            onClick={() => setExpanded(e => !e)}
            aria-expanded={expanded}
            aria-label={expanded ? "Show less of the announcement" : "Show the whole announcement"}
            className="-m-1 grid size-9 shrink-0 place-items-center rounded-md text-orange-400/90 transition-colors hover:bg-orange-500/10 hover:text-orange-300 active:bg-orange-500/20"
          >
            {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss announcement"
          className="-m-1 grid size-9 shrink-0 place-items-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-800/70 hover:text-zinc-200 active:bg-zinc-800"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function AnnounceDialog() {
  const { user, announcement, setAnnouncement, annOpen, setAnnOpen } = useApp();
  // page.tsx remounts this dialog fresh on every open (key includes the live
  // announcement), so this initial value doubles as the "edit the current
  // announcement" prefill — no syncing effects needed.
  const [text, setText] = useState(announcement?.message ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!user?.isAdmin) return null; // the navbar item is owner-only anyway

  const publish = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) {
      setError("Write a message first — it can't be empty");
      return;
    }
    setBusy(true);
    setError("");
    const r = await api("/api/announcement", { method: "PUT", body: JSON.stringify({ message: text }) });
    const d = await r.json().catch(() => ({}) as Record<string, unknown>);
    setBusy(false);
    if (!r.ok) {
      setError(String(d.error || "Couldn't publish — try again"));
      return;
    }
    setAnnouncement(d.announcement as Announcement);
    setAnnOpen(false);
    toast.success(announcement ? "Announcement replaced — it's live for everyone" : "Announcement published — it's live for everyone");
  };

  const clear = async () => {
    setBusy(true);
    const r = await api("/api/announcement", { method: "DELETE" });
    setBusy(false);
    if (!r.ok) {
      toast.error("Couldn't remove the announcement — try again");
      return;
    }
    setAnnouncement(null);
    setAnnOpen(false);
    toast("Announcement removed — the banner is gone for everyone");
  };

  return (
    <Dialog open={annOpen} onOpenChange={setAnnOpen}>
      <DialogContent className="max-h-[85vh] overflow-y-auto border-zinc-800 bg-zinc-950 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Megaphone className="size-4 text-orange-400" /> Site announcement
          </DialogTitle>
          <DialogDescription className="text-zinc-500">
            A short message shown at the very top of the site to every visitor — welcome notes, updates, maintenance windows, community notices.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={publish} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-zinc-400">Message</p>
              <p className={cn("text-[11px] tabular-nums", text.length > 480 ? "text-amber-400" : "text-zinc-600")}>
                {text.length}/500
              </p>
            </div>
            <Textarea
              value={text}
              onChange={e => setText(e.target.value)}
              maxLength={500}
              rows={4}
              placeholder="e.g. Welcome to BatoReads — new picks land on the shelf every Friday."
              aria-label="Announcement message"
              className="scroll-thin min-h-24 border-zinc-800 bg-zinc-900 focus-visible:ring-orange-500/30"
            />
            <p className="text-[11px] text-zinc-600">
              {announcement
                ? `An announcement is live now (updated ${monthYear(announcement.updatedAt)}) — publishing replaces it.`
                : "No announcement is live — publishing puts the banner up for everyone, guests included."}
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-zinc-400">Live preview</p>
            <div className="overflow-hidden rounded-lg border border-zinc-800">
              <div className="bg-gradient-to-r from-orange-950/60 via-zinc-950 to-zinc-950 px-3 py-2.5">
                <div className="flex items-start gap-2.5">
                  <Megaphone className="mt-0.5 size-4 shrink-0 text-orange-400" aria-hidden />
                  <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-200">
                    {text.trim() || <span className="text-zinc-600">Your announcement will look like this…</span>}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {error && <p className="text-sm text-red-400">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {announcement ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="ghost" disabled={busy} className="text-red-400 hover:bg-red-500/10 hover:text-red-300">
                    <Trash2 className="size-4" /> Remove
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent className="border-zinc-800 bg-zinc-950">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Remove the announcement?</AlertDialogTitle>
                    <AlertDialogDescription className="text-zinc-500">
                      The banner disappears for every visitor. You can publish a new one anytime.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="border-zinc-800 bg-zinc-900 hover:bg-zinc-800">Keep it</AlertDialogCancel>
                    <AlertDialogAction
                      className="bg-red-600 font-semibold text-white hover:bg-red-500"
                      onClick={() => void clear()}
                    >
                      Remove announcement
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : <span />}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setAnnOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={busy || !text.trim()} className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400">
                {busy && <Loader2 className="size-4 animate-spin" />}
                {announcement ? "Publish replacement" : "Publish"}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
