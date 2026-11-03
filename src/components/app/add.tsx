// Search + add dialog. One search hits MangaDex, AniList and Kitsu at once
// (the same merged /api/search path as everything else — cross-source dedupe
// happens server-side); every signed-in reader adds to their own shelf (the
// owner's adds also land on the home shelf). Guests get pointed at signup.
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { BookCheck, Loader2, Plus, Search, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { api, mineKeys, norm, sameTitle } from "./api";
import { useApp } from "./ctx";
import { Cover } from "./bits";
import { STATUS_LABEL, type SearchCard } from "./types";

export function AddDialog() {
  const { user, addOpen, setAddOpen, addPrefill, setAddPrefill, setAuthOpen, my, addToMy } = useApp();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchCard[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [srcError, setSrcError] = useState("");

  // "Not on your shelf? Search all manga" hand-off: the shelf-search empty
  // state opens this dialog with the query already typed — run it right away.
  useEffect(() => {
    if (addOpen && addPrefill) {
      setQ(addPrefill);
      setAddPrefill("");
      void runSearch(addPrefill);
    }
  }, [addOpen, addPrefill]);

  // Duplicate guard: a title counts as already on the shelf when the exact
  // source id matches OR the normalised title (+ year, when both sides know
  // it) matches — the same manga can arrive under MangaDex / AniList / Kitsu ids.
  const owned = mineKeys(my);
  const hasIt = (m: SearchCard) =>
    owned.has(m.id) || owned.has(norm(m.title)) ||
    my.some(i => sameTitle(i, { title: m.title, year: m.year ?? null }));

  const runSearch = async (query?: string) => {
    const needle = (query ?? q).trim();
    if (needle.length < 2) return;
    setBusy(true);
    setSrcError("");
    try {
      const r = await api(`/api/search?q=${encodeURIComponent(needle)}`);
      const d = await r.json();
      if (!r.ok) {
        setSrcError(String(d.error || "Search failed — try again"));
        setResults(null);
        return;
      }
      setResults(Array.isArray(d.results) ? d.results : []);
    } catch {
      setSrcError("Network hiccup — check your connection and retry");
    } finally {
      setBusy(false);
    }
  };

  const search = (e: FormEvent) => {
    e.preventDefault();
    void runSearch();
  };

  const add = (m: SearchCard) => {
    if (hasIt(m)) return; // guarded — the button is disabled, this is belt & braces
    if (!user) {
      setAddOpen(false);
      setAuthOpen(true);
      toast("Create a free account to build your own shelf — no email needed.");
      return;
    }
    setAdding(m.id);
    const ok = addToMy({ id: m.id, title: m.title, cover: m.cover, year: m.year ?? null, status: m.status ?? null });
    setAdding(null);
    if (ok) {
      setAdded(prev => new Set(prev).add(m.id));
      toast.success(`Added "${m.title}" to Reading — change its status or rate it anytime`);
    }
  };

  return (
    <Dialog open={addOpen} onOpenChange={setAddOpen}>
      <DialogContent className="max-h-[85vh] overflow-y-auto border-zinc-800 bg-zinc-950 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{user?.isAdmin ? "Add manga to your shelf" : "Find manga to add"}</DialogTitle>
          <DialogDescription className="text-zinc-500">
            Your shelf is personal — what you add here shows up on your public profile. One search hits MangaDex, AniList and Kitsu at once; covers and details stream from the cloud, so almost nothing is stored here.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={search} className="flex gap-2">
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Find manga to add…"
            aria-label="Find manga to add"
            className="border-zinc-800 bg-zinc-900 focus-visible:ring-orange-500/30"
          />
          <Button type="submit" disabled={busy} className="bg-orange-500 text-zinc-950 hover:bg-orange-400" aria-label="Search all sources">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
          </Button>
        </form>
        <div className="scroll-thin mt-2 max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {busy && [1, 2, 3].map(i => <Skeleton key={i} className="h-[5.25rem] w-full bg-zinc-900" />)}
          {!busy && srcError && (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <p className="max-w-sm text-sm text-zinc-400">{srcError}</p>
              <Button variant="outline" size="sm" onClick={() => void runSearch()}>Try again</Button>
            </div>
          )}
          {!busy && !srcError && results?.length === 0 && (
            <p className="py-8 text-center text-sm text-zinc-500">{`No matches on MangaDex, AniList or Kitsu for \u201C${q.trim()}\u201D — try the romaji or English title.`}</p>
          )}
          {!busy && !srcError && results?.map(m => {
            const mine = owned.has(m.id) || added.has(m.id) || hasIt(m);
            return (
              <div key={m.id} className={cn(
                "flex items-center gap-3 rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-2 transition-colors",
                !mine && "hover:border-zinc-700",
              )}>
                <Cover src={m.cover} alt="" className="h-16 w-12 shrink-0 rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-medium leading-snug">{m.title}</p>
                  <p className="mt-0.5 truncate text-xs text-zinc-500">
                    {/* source rides in the meta line on phones; as a chip on sm+ */}
                    <span className="sm:hidden">{m.source} · </span>
                    {[m.year, STATUS_LABEL[m.status || ""] || m.status].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span className="hidden shrink-0 rounded border border-zinc-700 bg-zinc-800/80 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400 sm:inline">
                  {m.source}
                </span>
                {mine ? (
                  <span
                    title={hasIt(m) && !owned.has(m.id) && !added.has(m.id) ? "Already on your shelf under another source" : undefined}
                    className="flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-400"
                  >
                    <BookCheck className="size-3.5" aria-hidden /> Already in your shelf
                  </span>
                ) : user ? (
                  <Button size="sm" variant="secondary" disabled={adding === m.id} onClick={() => add(m)} className="shrink-0">
                    {adding === m.id ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Add
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => add(m)} className="shrink-0">
                    <UserPlus className="size-4" /> Sign in
                  </Button>
                )}
              </div>
            );
          })}
          {!busy && !srcError && !results && (
            <p className="py-8 text-center text-sm text-zinc-500">Type at least 2 characters — results come from all three sources.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
