// Detail dialog: live details from the source (with a saved-snapshot
// fallback), list status buttons, a 10-star rating picker and copy-title.
"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, ExternalLink, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { api, copyText } from "./api";
import { useApp } from "./ctx";
import { toVocab } from "@/lib/genres";
import { Cover, RatingPicker } from "./bits";
import { fmtCount, LISTS, STATUS_LABEL, STATUS_STYLE, type Detail, type ListKey } from "./types";

type Snap = { id: string; title: string; cover: string | null; year: number | null; status: string | null };

function ListButtons({ id, snap, active }: { id: string; snap: Snap; active: ListKey | null }) {
  const { user, setAuthOpen, setStatus } = useApp();
  const touch = (key: ListKey | null) => {
    if (!user) {
      setAuthOpen(true);
      toast("Create a free account to build your shelf — no email needed.");
      return;
    }
    setStatus(id, key, snap);
  };
  return (
    <div className="mt-5 border-t border-zinc-800 pt-4">
      <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
        My shelf{!user && " · sign in to use"}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {LISTS.map(({ key, label, icon: Icon, cls }) => {
          const on = active === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => touch(on ? null : key)}
              className={cn(
                "flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition-colors",
                on ? cls : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600 hover:text-zinc-100",
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          );
        })}
      </div>
      {!user && <p className="mt-2 text-xs text-zinc-500">Free account, no email — your shelf is saved on this device.</p>}
    </div>
  );
}

export function DetailDialog() {
  const { user, my, detail: sel, openDetail, setRating, removeFromMy, tagItems } = useApp();
  const [d, setD] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!sel) return;
    let alive = true;
    api(`/api/manga/${sel.id}`)
      .then(r => r.json())
      .then((x: Detail & { error?: string }) => {
        if (!alive) return;
        if (x.error) setFailed(true);
        else setD(x);
      })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [sel, reload]);

  const mine = sel ? my.find(i => i.id === sel.id) ?? null : null;

  // Tag the shelf copy with the live detail's genres as soon as both exist:
  // the fetch is already paid for, so titles added or viewed through this
  // dialog join the My-shelf genre filter immediately instead of waiting
  // for the quiet backfill. Already-resolved items are never touched.
  useEffect(() => {
    if (!d || !d.tags.length) return;
    const item = my.find(i => i.id === d.id);
    if (!item || Array.isArray(item.genres)) return;
    tagItems({ [d.id]: toVocab(d.tags) });
  }, [d, my, tagItems]);

  const snap: Snap | null = d
    ? { id: d.id, title: d.title, cover: d.cover, year: d.year, status: d.status }
    : sel?.snap
      ? { id: sel.snap.id, title: sel.snap.title, cover: sel.snap.cover, year: sel.snap.year, status: sel.snap.mstatus }
      : null;

  const close = () => openDetail(null);

  const copyTitle = async () => {
    if (!snap) return;
    const ok = await copyText(snap.title);
    if (ok) toast.success("Title copied — paste it anywhere to find where to read");
    else toast.error("Couldn't copy — select the title text manually");
  };

  const rate = (n: number | null) => {
    if (!snap) return;
    if (!user) {
      toast("Sign in to rate what you read");
      return;
    }
    setRating(snap.id, n, snap);
    toast.success(n ? `Rated ${snap.title} ${n}/10` : "Rating cleared");
  };

  return (
    <Dialog open={!!sel} onOpenChange={o => { if (!o) close(); }}>
      <DialogContent className="scroll-thin max-h-[90vh] overflow-y-auto border-zinc-800 bg-zinc-950 p-0 sm:max-w-3xl">
        <DialogTitle className="sr-only">{snap?.title || "Manga details"}</DialogTitle>
        <DialogDescription className="sr-only">Cover, synopsis, tags, your list status and rating for this manga.</DialogDescription>
        {failed && !snap ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="text-sm text-zinc-400">Couldn&apos;t load this title right now.</p>
            <Button variant="outline" size="sm" onClick={() => { setFailed(false); setReload(n => n + 1); }}>Try again</Button>
          </div>
        ) : !snap ? (
          <div className="grid gap-6 p-6 sm:grid-cols-[180px_1fr]">
            <div>
              <Skeleton className="aspect-[2/3] w-full rounded-lg bg-zinc-900" />
              <Skeleton className="mt-3 h-9 w-full bg-zinc-900" />
            </div>
            <div className="space-y-3">
              <Skeleton className="h-8 w-3/4 bg-zinc-900" />
              <Skeleton className="h-4 w-1/2 bg-zinc-900" />
              <Skeleton className="h-4 w-2/3 bg-zinc-900" />
              <Skeleton className="h-24 w-full bg-zinc-900" />
              <Skeleton className="h-16 w-full bg-zinc-900" />
            </div>
          </div>
        ) : (
          <div className="grid gap-6 p-5 sm:grid-cols-[180px_1fr] sm:p-6">
            <div className="mx-auto w-40 sm:mx-0 sm:w-full">
              <Cover src={snap.cover} alt={snap.title} className="aspect-[2/3] w-full rounded-lg border border-zinc-800 object-cover" />
              {d?.readUrl && (
                <Button asChild variant="outline" className="mt-3 w-full border-orange-500/40 bg-orange-500/10 text-orange-300 hover:bg-orange-500/20 hover:text-orange-200">
                  <a href={d.readUrl} target="_blank" rel="noreferrer">
                    {`Read on ${d.source}`} <ExternalLink className="size-4" />
                  </a>
                </Button>
              )}
              <Button variant="secondary" className="mt-2 w-full" onClick={copyTitle}>
                <Copy className="size-4" /> Copy title
              </Button>
              {mine && user && (
                <Button variant="ghost" className="mt-1 w-full text-red-400 hover:bg-red-500/10 hover:text-red-300" onClick={() => { removeFromMy(mine.id); close(); }}>
                  <Trash2 className="size-4" /> Remove from my shelf
                </Button>
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-xl font-bold leading-tight sm:text-2xl">{snap.title}</h2>
              {d && d.alts.length > 0 && <p className="mt-1 line-clamp-2 text-xs italic text-zinc-500">{d.alts.join(" · ")}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-zinc-400">
                {d?.author && <span>by <span className="text-zinc-200">{d.author}</span></span>}
                {(d?.year ?? snap.year) ? <span>· {d?.year ?? snap.year}</span> : null}
                {snap.status && (
                  <span className={cn("font-medium", STATUS_STYLE[snap.status] || "text-zinc-300")}>
                    ● {STATUS_LABEL[snap.status] || snap.status}
                  </span>
                )}
                {!!d?.rating && (
                  <span className="flex items-center gap-1.5 text-amber-300">
                    <Star className="size-4 fill-amber-400 text-amber-400" />
                    {d.rating.toFixed(1)}
                    {!!d.follows && <span className="text-zinc-500">· {fmtCount(d.follows)} follows</span>}
                  </span>
                )}
              </div>
              {d && d.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {d.tags.map(t => (
                    <span key={t} className="rounded-full border border-zinc-700/80 bg-zinc-800/60 px-2.5 py-0.5 text-[11px] text-zinc-300">{t}</span>
                  ))}
                </div>
              )}
              {d?.description && (
                <p className="scroll-thin mt-4 max-h-56 overflow-y-auto whitespace-pre-line pr-2 text-sm leading-relaxed text-zinc-300">
                  {d.description}
                </p>
              )}
              {!d && failed && (
                <p className="mt-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5 text-xs text-zinc-500">
                  Live details are unreachable right now — this is the saved snapshot from the shelf. List actions still work.
                </p>
              )}
              <ListButtons id={snap.id} snap={snap} active={mine?.status ?? null} />
              <div className="mt-4">
                <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  My rating{!user && " · sign in to rate"}
                </p>
                <div className="mt-2">
                  <RatingPicker value={mine?.rating ?? null} onChange={rate} />
                </div>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
