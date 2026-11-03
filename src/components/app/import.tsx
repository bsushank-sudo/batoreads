// MAL import: upload a MyAnimeList XML/CSV export (or paste a plain list) and
// every title is matched against the manga databases right here. The file is
// parsed in the browser — it never leaves the device.
//
// Matching happens in two phases:
//   1. MAL ids (every XML export carries them) resolve in exact batches of
//      25 via /api/import — one upstream request per batch, immune to the
//      rate limits that used to stall big imports at ~half matched.
//   2. Anything left (no id, unknown id, plain pasted lists) falls back to
//      per-title /api/search with pacing, an automatic retry pass, and a
//      manual "retry missed" button afterwards.
"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, FileUp, Loader2, RotateCcw, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { api, norm } from "./api";
import { useApp } from "./ctx";
import type { ListKey, SearchCard } from "./types";

type Row = { title: string; status: ListKey; score: number | null; malId?: number };
type Found = { card: SearchCard; status: ListKey; score: number | null };
type Phase = "input" | "run" | "done";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const BATCH = 25; // matches the server's per-request cap in /api/import

function mapStatus(s: string): ListKey {
  const v = s.toLowerCase();
  if (v.includes("plan") || v.includes("ptw") || v.includes("dropp")) return "planned";
  if (v.includes("complete") || v.includes("finish") || v.includes("done")) return "completed";
  return "reading"; // reading, on-hold, anything else
}

/** Parse MAL XML, generic CSV or a plain one-title-per-line list. */
function parseInput(text: string): Row[] {
  const rows: Row[] = [];
  const trimmed = text.trim();
  if (trimmed.startsWith("<")) {
    try {
      const doc = new DOMParser().parseFromString(trimmed, "text/xml");
      const mangas = [...doc.getElementsByTagName("manga")];
      for (const m of mangas) {
        const title = m.getElementsByTagName("manga_title")[0]?.textContent?.trim();
        if (!title) continue;
        const st = m.getElementsByTagName("my_status")[0]?.textContent?.trim() || "";
        const score = parseInt(m.getElementsByTagName("my_score")[0]?.textContent || "0", 10);
        const malId = parseInt(m.getElementsByTagName("manga_mangadb_id")[0]?.textContent || "0", 10);
        rows.push({
          title,
          status: mapStatus(st),
          score: Number.isFinite(score) && score > 0 ? Math.min(10, score) : null,
          malId: Number.isFinite(malId) && malId > 0 ? malId : undefined,
        });
      }
      if (rows.length) return rows;
    } catch { /* fall through to CSV/line parsing */ }
  }
  const lines = trimmed.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const delim = [";", ",", "\t"]
    .map(d => ({ d, n: (lines[0].match(new RegExp(`\\${d}`, "g")) || []).length }))
    .sort((a, b) => b.n - a.n)[0];
  if (delim.n > 0) {
    const header = lines[0].split(delim.d).map(h => h.trim().toLowerCase());
    const tIdx = header.findIndex(h => h.includes("title"));
    const sIdx = header.findIndex(h => h.includes("status") || h.includes("list"));
    const rIdx = header.findIndex(h => h.includes("score") || h.includes("rating"));
    const start = tIdx >= 0 ? 1 : 0;
    for (let i = start; i < lines.length; i++) {
      const cols = lines[i].split(delim.d);
      const title = (tIdx >= 0 ? cols[tIdx] : cols[0])?.trim().replace(/^"|"$/g, "");
      if (!title || title.toLowerCase() === "title") continue;
      const status = sIdx >= 0 ? mapStatus(cols[sIdx] || "") : "reading";
      const score = rIdx >= 0 ? parseInt(cols[rIdx], 10) : NaN;
      rows.push({ title, status, score: Number.isFinite(score) && score > 0 ? Math.min(10, score) : null });
    }
    return rows;
  }
  return lines.filter(l => l.length > 1).map(l => ({ title: l, status: "reading" as const, score: null }));
}

export function ImportDialog() {
  const { user, importOpen, setImportOpen, importMerge, setView } = useApp();
  const [phase, setPhase] = useState<Phase>("input");
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [prog, setProg] = useState({ done: 0, matched: 0, total: 0 });
  const [misses, setMisses] = useState<string[]>([]);
  const [summary, setSummary] = useState({ added: 0, updated: 0, missed: 0 });
  const cancelRef = useRef(false);
  const logRef = useRef<HTMLDivElement>(null);
  // shared run state (survives across the initial run + "retry missed")
  const foundRef = useRef<Found[]>([]);
  const missRowsRef = useRef<Row[]>([]);
  const mergedRef = useRef(0);

  const reset = () => {
    setPhase("input");
    setText("");
    setRows([]);
    setMisses([]);
    setProg({ done: 0, matched: 0, total: 0 });
    cancelRef.current = false;
    foundRef.current = [];
    missRowsRef.current = [];
    mergedRef.current = 0;
  };

  const close = (o: boolean) => {
    if (!o) { cancelRef.current = true; setImportOpen(false); setTimeout(reset, 200); }
    else setImportOpen(true);
  };

  const onFile = (f: File | null) => {
    if (!f) return;
    if (f.size > 4_000_000) { toast.error("That file is too big — under 4 MB please"); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const t = String(reader.result || "");
      setText(t);
      const parsed = parseInput(t);
      setRows(parsed);
      if (!parsed.length) toast.error("Couldn't find any titles in that file — try pasting the text instead");
    };
    reader.readAsText(f);
  };

  const usePaste = () => {
    const parsed = parseInput(text);
    setRows(parsed);
    if (!parsed.length) toast.error("No titles found — paste your MAL export or one title per line");
  };

  /** One per-title search pass over `list`: matched rows go to foundRef,
   *  the rest into missRowsRef. Paced so the public APIs don't throttle us. */
  const searchPass = async (list: Row[], countProgress: boolean) => {
    let idx = 0;
    const workers = Array.from({ length: 3 }, async () => {
      while (!cancelRef.current) {
        const i = idx++;
        if (i >= list.length) break;
        const row = list[i];
        try {
          const r = await api(`/api/search?q=${encodeURIComponent(row.title)}`);
          const d = await r.json();
          const results: SearchCard[] = Array.isArray(d.results) ? d.results : [];
          const nq = norm(row.title);
          // exact title match first; otherwise a close substring match; a
          // random "first result" for a made-up title is worse than a miss.
          const best =
            results.find(x => norm(x.title) === nq) ||
            results.find(x => { const nx = norm(x.title); return nq.length > 3 && nx.length > 3 && (nx.includes(nq) || nq.includes(nx)); }) ||
            null;
          if (best) foundRef.current.push({ card: best, status: row.status, score: row.score });
          else missRowsRef.current.push(row);
        } catch {
          missRowsRef.current.push(row);
        }
        if (countProgress) setProg(p => ({ ...p, done: p.done + 1, matched: foundRef.current.length }));
        setMisses(missRowsRef.current.map(m => m.title));
        logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
        await sleep(200); // pacing — be gentle with the public APIs
      }
    });
    await Promise.all(workers);
  };

  /** Merge everything found since the last merge into the shelf (silent). */
  const mergeNew = () => {
    const batch = foundRef.current.slice(mergedRef.current);
    mergedRef.current = foundRef.current.length;
    // dedupe within the batch itself (two rows can match the same title)
    const seen = new Set<string>();
    const entries = batch
      .filter(f => {
        const k = norm(f.card.title);
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map(f => ({
        id: f.card.id, title: f.card.title, cover: f.card.cover,
        year: f.card.year ?? null, mstatus: f.card.status ?? null,
        status: f.status, rating: f.score,
      }));
    return importMerge(entries);
  };

  const start = async () => {
    if (!rows.length) return;
    cancelRef.current = false;
    foundRef.current = [];
    missRowsRef.current = [];
    mergedRef.current = 0;
    setPhase("run");
    setProg({ done: 0, matched: 0, total: rows.length });

    // ---- Phase 1: exact MAL-id lookups, 25 per request ------------------
    const withIds = rows.filter(r => r.malId);
    const byTitleQueue: Row[] = rows.filter(r => !r.malId);
    for (let i = 0; i < withIds.length && !cancelRef.current; i += BATCH) {
      const batch = withIds.slice(i, i + BATCH);
      let cards: (SearchCard & { malId: number })[] = [];
      try {
        const r = await api("/api/import", { method: "POST", body: JSON.stringify({ ids: batch.map(b => b.malId) }) });
        if (!r.ok) throw new Error();
        const d: { cards?: (SearchCard & { malId: number })[] } = await r.json();
        cards = d.cards ?? [];
      } catch {
        byTitleQueue.push(...batch); // batch failed (network/throttle) → by-name path
      }
      const byMal = new Map(cards.map(c => [c.malId, c] as const));
      let resolved = 0;
      for (const row of batch) {
        const c = row.malId != null ? byMal.get(row.malId) : undefined;
        if (c) { foundRef.current.push({ card: c, status: row.status, score: row.score }); resolved++; }
        else byTitleQueue.push(row); // unknown id → try by name
      }
      setProg(p => ({ ...p, done: p.done + resolved, matched: foundRef.current.length }));
      await sleep(350); // one batch ≈ one AniList request — a beat between them
    }

    // ---- Phase 2: per-title search for everything the ids couldn't solve -
    if (!cancelRef.current) await searchPass(byTitleQueue, true);

    // ---- Phase 3: one automatic retry pass for throttled/transient misses
    if (!cancelRef.current && missRowsRef.current.length) {
      await sleep(2500);
      if (!cancelRef.current && missRowsRef.current.length) {
        const retry = [...missRowsRef.current];
        missRowsRef.current = [];
        await searchPass(retry, false);
      }
    }

    const res = mergeNew();
    setSummary({ added: res.added, updated: res.updated, missed: missRowsRef.current.length });
    setPhase("done");
  };

  /** Re-run only the misses (server-side caches are warm by now). */
  const retryMissed = async () => {
    if (!missRowsRef.current.length) return;
    cancelRef.current = false;
    setPhase("run");
    setProg({ done: 0, matched: foundRef.current.length, total: missRowsRef.current.length });
    const retry = [...missRowsRef.current];
    missRowsRef.current = [];
    await searchPass(retry, true);
    const res = mergeNew();
    setSummary({
      added: summary.added + res.added,
      updated: summary.updated + res.updated,
      missed: missRowsRef.current.length,
    });
    setPhase("done");
  };

  const finish = () => {
    close(false);
    setView({ name: "mylib" });
  };

  if (!user) {
    return (
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="border-zinc-800 bg-zinc-950 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Import your list</DialogTitle>
            <DialogDescription className="text-zinc-500">
              Sign in first — imports land on your own shelf, parsed and stored right on your device.
            </DialogDescription>
          </DialogHeader>
          <Button className="w-full bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => { setImportOpen(false); }}>
            Close and sign in first
          </Button>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={importOpen} onOpenChange={close}>
      <DialogContent className="max-h-[85vh] overflow-y-auto border-zinc-800 bg-zinc-950 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import from MyAnimeList</DialogTitle>
          <DialogDescription className="text-zinc-500">
            Upload your MAL manga export (XML or CSV) or paste a list — one title per line works too. Statuses and scores come along.
          </DialogDescription>
        </DialogHeader>

        {phase === "input" && (
          <div className="space-y-4">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/40 px-4 py-8 text-center transition-colors hover:border-orange-500/50 hover:bg-orange-500/5">
              <FileUp className="size-8 text-orange-400" />
              <span className="text-sm font-medium text-zinc-200">Choose your export file</span>
              <span className="text-xs text-zinc-500">.xml / .csv / .txt — parsed in your browser, never uploaded</span>
              <Input type="file" accept=".xml,.csv,.txt,text/xml,text/csv,text/plain" className="hidden" onChange={e => onFile(e.target.files?.[0] ?? null)} />
            </label>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-zinc-400">…or paste it instead</p>
              <Textarea
                value={text}
                onChange={e => setText(e.target.value)}
                placeholder={`<manga><manga_title>One Piece</manga_title>… — or just:\nOne Piece\nBerserk\nVinland Saga`}
                className="scroll-thin min-h-28 border-zinc-800 bg-zinc-900 font-mono text-xs focus-visible:ring-orange-500/30"
              />
              <div className="flex items-center justify-between gap-2">
                <Button size="sm" variant="secondary" onClick={usePaste} disabled={!text.trim()}>Parse pasted text</Button>
                {rows.length > 0 && <p className="text-sm font-medium text-emerald-400">{rows.length} titles ready to import</p>}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => close(false)}>Cancel</Button>
              <Button disabled={!rows.length} onClick={() => void start()} className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400">
                Import {rows.length || ""} {rows.length === 1 ? "title" : "titles"}
              </Button>
            </div>
          </div>
        )}

        {phase === "run" && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 font-medium text-zinc-200">
                  <Loader2 className="size-4 animate-spin text-orange-400" />
                  Matching {prog.done}/{prog.total || rows.length}
                </span>
                <span className="text-zinc-500">{prog.matched} matched · {misses.length} not found</span>
              </div>
              <Progress value={prog.total ? Math.min(100, (prog.done / prog.total) * 100) : 0} className="h-2 bg-zinc-900" />
            </div>
            <div ref={logRef} className="scroll-thin max-h-56 space-y-1 overflow-y-auto rounded-lg border border-zinc-800/80 bg-zinc-900/50 p-2.5 text-xs">
              {misses.map((t, i) => (
                <p key={`m${i}`} className="flex items-center gap-2 text-zinc-500">
                  <XCircle className="size-3.5 shrink-0 text-red-400" /> {t}
                </p>
              ))}
            </div>
            <div className="flex justify-end">
              <Button variant="ghost" onClick={() => { cancelRef.current = true; }}>Cancel</Button>
            </div>
          </div>
        )}

        {phase === "done" && (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <CheckCircle2 className="size-10 text-emerald-400" />
              <p className="text-lg font-bold">
                Imported {summary.added} {summary.added === 1 ? "title" : "titles"}
              </p>
              <p className="max-w-sm text-sm text-zinc-500">
                {summary.updated > 0 && `${summary.updated} already on your shelf were updated to match your export. `}
                {summary.missed > 0
                  ? `${summary.missed} couldn't be matched automatically (rare or alternate spellings) — retry below or add those from search.`
                  : "Everything matched — statuses and scores are on your shelf now."}
              </p>
            </div>
            {misses.length > 0 && (
              <details className="scroll-thin max-h-40 overflow-y-auto rounded-lg border border-zinc-800/80 bg-zinc-900/50 p-2.5 text-xs">
                <summary className="cursor-pointer font-medium text-zinc-400">Show the {misses.length} unmatched titles</summary>
                <div className="mt-2 space-y-1">
                  {misses.map((t, i) => (
                    <p key={`d${i}`} className="flex items-center gap-2 text-zinc-500">
                      <XCircle className="size-3.5 shrink-0 text-red-400" /> {t}
                    </p>
                  ))}
                </div>
              </details>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              {misses.length > 0 && (
                <Button variant="outline" size="sm" onClick={() => void retryMissed()}>
                  <RotateCcw className="size-4" /> Retry {misses.length} missed
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => reset()}>Import more</Button>
              <Button size="sm" onClick={finish} className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400">View my shelf</Button>
            </div>
          </div>
        )}

        <p className="flex items-start gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-2.5 text-[11px] leading-relaxed text-zinc-500">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
          Your export file is parsed right here in your browser — it never leaves your device. Titles with a MyAnimeList id are matched exactly; only the matched titles (and their tiny cover links) join your shelf.
        </p>
      </DialogContent>
    </Dialog>
  );
}
