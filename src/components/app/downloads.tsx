"use client";

// Sandbox delivery system — lets the site owner grab the project
// deliverables straight from the preview. The sandbox file panel doesn't
// expose a download folder and embedded previews often block plain
// <a download> navigation, so this component does three things:
//
//   1. Downloads via fetch → Blob → object URL (survives most iframe
//      restrictions where a plain link click does nothing).
//   2. Renders every guide INSIDE the page (markdown reader) so the
//      content is always reachable, download or not.
//   3. Plays the promo reel in-page (no download needed).
//
// How it stays out of production: the files live in /public only in this
// dev sandbox and are git-ignored (never inside the release zip), the bar
// is gated on NODE_ENV=development, AND it self-hides unless the zip
// actually answers a HEAD request. Deployed builds never see any of it.

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import {
  BookOpenText, Copy, Download, FileArchive, Film, Loader2, PackageOpen, X,
} from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

// ------------------------------------------------------------- deliverables

const FILES = [
  {
    href: "/BatoReads-website.zip", name: "BatoReads-website.zip",
    label: "Website — deployable zip", size: "≈212 KB",
    note: "The complete Next.js project: mobile-optimized code, seeded demo database, Dockerfile, scripts. Deploy straight to Vercel.",
    icon: FileArchive,
  },
  {
    href: "/BatoReads-Guides.zip", name: "BatoReads-Guides.zip",
    label: "Guides — all 6 documents", size: "≈24 KB",
    note: "Website Guide · AI Update Guide · Deploy Updates · DEPLOY · PROFILE-PRIVACY · README, packaged in one zip.",
    icon: FileArchive,
  },
  {
    href: "/BatoReads-Reel.mp4", name: "BatoReads-Reel.mp4",
    label: "Promo reel", size: "9.1 MB",
    note: "The 30-second video tour of the site.",
    icon: Film,
  },
] as const;

const DOCS = [
  { file: "README.md", label: "README — what this is" },
  { file: "WEBSITE-GUIDE.md", label: "Website Guide — the entire context" },
  { file: "AI-UPDATE-GUIDE.md", label: "AI Update Guide — safe changes for z.ai & friends" },
  { file: "DEPLOY-UPDATES.md", label: "Deploy Updates — shipping changes safely" },
  { file: "DEPLOY.md", label: "Deploy — first-time setup" },
  { file: "PROFILE-PRIVACY.md", label: "Profile Privacy — how profiles stay private" },
  { file: "UPDATE.md", label: "Update — the update manual" },
  { file: "BatoReads-Documentation.md", label: "Full Documentation (deep archive)" },
] as const;

// ------------------------------------------------------------ blob download

/** fetch → blob → object-URL click. Works where plain link navigation is
 *  blocked by the preview iframe; falls back gracefully with a toast. */
async function saveFile(href: string, name: string, onPct: (pct: number) => void) {
  const res = await fetch(href);
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as unknown as BlobPart);
    got += value.byteLength;
    if (total) onPct(Math.min(99, Math.round((got / total) * 100)));
  }
  onPct(100);
  const url = URL.createObjectURL(new Blob(chunks, {
    type: res.headers.get("content-type") || "application/octet-stream",
  }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function DownloadButton({
  href, name, label, compact = false,
}: {
  href: string; name: string; label: string; compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setPct(0);
    try {
      await saveFile(href, name, setPct);
      toast.success(`${name} — download started`, {
        description: "Not showing up? Embedded previews sometimes block downloads — open the preview in a new browser tab (⧉ button above it) and click again there.",
      });
    } catch {
      toast.error(`Couldn't fetch ${name} — try the Files panel for a direct link`);
    } finally {
      setBusy(false);
      setPct(0);
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => void run()}
        disabled={busy}
        className="flex min-h-9 items-center gap-1.5 rounded-md border border-orange-500/30 bg-orange-500/10 px-2.5 py-1 text-[11px] font-semibold text-orange-200 transition-colors hover:bg-orange-500/25 hover:text-orange-100 disabled:opacity-70"
      >
        {busy ? <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden /> : <Download className="size-3.5 shrink-0" aria-hidden />}
        {busy ? (pct ? `${pct}%` : "…") : label}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void run()}
      disabled={busy}
      className="flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-orange-500 px-3 text-xs font-bold text-zinc-950 transition-colors hover:bg-orange-400 disabled:opacity-70"
    >
      {busy ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden /> : <Download className="size-4 shrink-0" aria-hidden />}
      {busy ? (pct ? `${pct}%` : "Starting…") : "Download"}
    </button>
  );
}

// ------------------------------------------------------------- guide reader

function GuideReader() {
  const [sel, setSel] = useState<string>(DOCS[1].file);
  // per-file cache: undefined = never requested, then loading/ok/error.
  // docsRef is the dedupe guard — reading it (not state) in the effect keeps
  // the dep array to [sel], so a successful fetch can never be orphaned by
  // an effect re-run tearing down its promise chain mid-flight.
  const [docs, setDocs] = useState<Record<string, { status: "loading" | "ok" | "error"; text?: string }>>({});
  const docsRef = useRef<Record<string, { status: "loading" | "ok" | "error"; text?: string }>>({});

  useEffect(() => {
    const key = sel;
    if (docsRef.current[key]) return;
    let cancelled = false; // only suppresses the redundant "loading" mark
    Promise.resolve()
      .then(() => {
        if (!cancelled) setDocs(d => (d[key] ? d : { ...d, [key]: { status: "loading" } }));
        return fetch(`/docs/${key}`);
      })
      .then(r => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(text => {
        const entry = { status: "ok" as const, text };
        docsRef.current[key] = entry;
        setDocs(d => ({ ...d, [key]: entry }));
      })
      .catch(() => {
        const entry = { status: "error" as const };
        docsRef.current[key] = entry;
        setDocs(d => ({ ...d, [key]: entry }));
      });
  }, [sel]);

  const entry = docs[sel];
  const loading = !entry || entry.status === "loading";
  const failed = entry?.status === "error";
  const text = entry?.status === "ok" ? entry.text : undefined;

  const copy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${sel} copied to clipboard`);
    } catch {
      toast.error("Couldn't copy — select the text in the reader instead");
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={sel} onValueChange={setSel}>
          <SelectTrigger aria-label="Choose a guide" className="h-9 min-w-0 flex-1 border-zinc-700 bg-zinc-900 text-xs text-zinc-200 sm:flex-none sm:w-80">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72 border-zinc-800 bg-zinc-900 text-zinc-200">
            {DOCS.map(d => (
              <SelectItem key={d.file} value={d.file} className="text-xs">
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <button
          type="button"
          onClick={() => void copy()}
          disabled={!text}
          className="flex h-9 items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-300 transition-colors hover:border-orange-500/50 hover:text-orange-300 disabled:opacity-50"
        >
          <Copy className="size-3.5" aria-hidden /> Copy markdown
        </button>
      </div>

      <div className="scroll-thin max-h-[55dvh] overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/50 p-5">
        {loading && (
          <div className="flex items-center gap-2 py-8 text-sm text-zinc-500">
            <Loader2 className="size-4 animate-spin" /> Loading {sel}…
          </div>
        )}
        {failed && (
          <p className="py-8 text-sm text-red-400">
            Couldn&apos;t load {sel}. The guide is inside the Guides zip (Files tab) even when this reader fails.
          </p>
        )}
        {!loading && !failed && text && (
          <div className="md-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ delivery panel

function DeliveryPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden border-zinc-800 bg-zinc-950 p-0 sm:max-w-3xl">
        <DialogHeader className="border-b border-zinc-800/70 px-5 pb-4 pt-5 sm:px-6">
          <DialogTitle className="flex items-center gap-2 text-base">
            <PackageOpen className="size-4 text-orange-400" aria-hidden />
            Project files &amp; guides
          </DialogTitle>
          <DialogDescription className="text-xs">
            Download the deliverables, read every guide right here, or watch the promo reel — no download needed.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="files" className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-4 sm:px-6">
          <TabsList className="self-start bg-zinc-900">
            <TabsTrigger value="files" className="gap-1.5 text-xs data-[state=active]:bg-orange-500/15 data-[state=active]:text-orange-300"><Download className="size-3.5" aria-hidden /> Files</TabsTrigger>
            <TabsTrigger value="guides" className="gap-1.5 text-xs data-[state=active]:bg-orange-500/15 data-[state=active]:text-orange-300"><BookOpenText className="size-3.5" aria-hidden /> Guides</TabsTrigger>
            <TabsTrigger value="video" className="gap-1.5 text-xs data-[state=active]:bg-orange-500/15 data-[state=active]:text-orange-300"><Film className="size-3.5" aria-hidden /> Video</TabsTrigger>
          </TabsList>

          <TabsContent value="files" className="m-0 flex min-h-0 flex-col gap-2.5 overflow-y-auto scroll-thin">
            {FILES.map(f => (
              <div key={f.href} className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3.5 sm:p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-orange-500/15 text-orange-400">
                  <f.icon className="size-5" aria-hidden />
                </span>
                <div className="min-w-[min(100%,12rem)] flex-1">
                  <p className="text-sm font-semibold text-zinc-100">
                    {f.label} <span className="ml-1 font-normal text-zinc-500">{f.size}</span>
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">{f.note}</p>
                </div>
                <DownloadButton href={f.href} name={f.name} label="Download" />
              </div>
            ))}
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200/90">
              <p className="font-bold text-amber-200">Nothing downloading?</p>
              <p className="mt-1">
                Embedded previews sometimes block file downloads. Click the <span className="font-bold">⧉ Open in new tab</span> button
                above the preview and use these buttons again in the full browser tab — they always work there. The Guides and Video tabs
                need no download at all.
              </p>
            </div>
          </TabsContent>

          <TabsContent value="guides" className="m-0 min-h-0">
            <GuideReader />
          </TabsContent>

          <TabsContent value="video" className="m-0 min-h-0">
            <div className="flex flex-col gap-3">
              <video
                controls
                preload="metadata"
                className="w-full rounded-xl border border-zinc-800 bg-black"
                src="/BatoReads-Reel.mp4"
              >
                Your browser can&apos;t play this video — download it from the Files tab instead.
              </video>
              <p className="text-xs text-zinc-500">
                Watching here needs no download. Want the mp4 file itself? It&apos;s on the Files tab.
              </p>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ the bar

export function DownloadsBar() {
  const [open, setOpen] = useState(true);
  const [available, setAvailable] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    let alive = true;
    // zips are only served in the dev sandbox — a 404 (any deploy) hides the bar
    fetch(FILES[0].href, { method: "HEAD" })
      .then(r => { if (alive) setAvailable(r.ok); })
      .catch(() => { /* not served → keep hidden */ });
    return () => { alive = false; };
  }, []);

  if (!available || !open) return null;

  return (
    <>
      <div className="border-b border-orange-500/20 bg-orange-500/[0.07]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
          <p className="flex items-center gap-2 text-xs font-bold tracking-wide text-orange-300">
            <PackageOpen className="size-4 shrink-0" aria-hidden />
            Project files:
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <DownloadButton compact href={FILES[0].href} name={FILES[0].name} label="Website zip" />
            <DownloadButton compact href={FILES[1].href} name={FILES[1].name} label="Guides zip" />
            <button
              type="button"
              onClick={() => setPanelOpen(true)}
              className={cn(
                "flex min-h-9 items-center gap-1.5 rounded-md border border-orange-500/30 bg-orange-500/10 px-2.5 py-1",
                "text-[11px] font-semibold text-orange-200 transition-colors hover:bg-orange-500/25 hover:text-orange-100",
              )}
            >
              <BookOpenText className="size-3.5 shrink-0" aria-hidden />
              All files, guides &amp; video
            </button>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Hide the download bar"
            className="ms-auto rounded-md p-1.5 text-orange-300/70 transition-colors hover:bg-orange-500/15 hover:text-orange-200"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      <DeliveryPanel open={panelOpen} onOpenChange={setPanelOpen} />
    </>
  );
}
