// Owner dashboard — the owner's control room: the flag inbox from moderators,
// the user list (appoint/remove moderators, delete accounts), per-shelf manga
// removal (also available on profiles), the moderation activity log, and a
// shortcut to the announcement editor. Owner-only by construction: the view
// renders only for isAdmin sessions and every API behind it re-checks the
// role server-side (403 otherwise).
"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Check, ChevronRight, Crown, Download, Flag, Loader2, Megaphone, Search, ShieldCheck,
  Trash2, UserRound, X,
} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { api } from "./api";
import { downloadCsv } from "./csv";
import { useApp } from "./ctx";
import { Avatar, EmptyState, SectionHead } from "./bits";
import { monthYear, type Role } from "./types";

// ---------------------------------------------------------------- shared bits
const FLAG_STATUS: Record<string, { label: string; cls: string }> = {
  open: { label: "Open", cls: "border-amber-400/40 bg-amber-400/10 text-amber-200" },
  resolved: { label: "Resolved", cls: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300" },
  dismissed: { label: "Dismissed", cls: "border-zinc-700 bg-zinc-900 text-zinc-400" },
};

const RoleBadge = ({ role }: { role: Role }) =>
  role === "owner" ? (
    <Badge className="gap-1 border-amber-400/40 bg-amber-400/10 text-amber-300 hover:bg-amber-400/10">
      <Crown className="size-3" /> Owner
    </Badge>
  ) : role === "moderator" ? (
    <Badge className="gap-1 border-orange-500/40 bg-orange-500/10 text-orange-300 hover:bg-orange-500/10">
      <ShieldCheck className="size-3" /> Moderator
    </Badge>
  ) : (
    <Badge variant="outline" className="border-zinc-700 bg-zinc-900 text-zinc-400">Reader</Badge>
  );

// ------------------------------------------------------------ flag inbox
type AdminFlag = { id: number; target: string; reporter: string; reason: string; status: string; createdAt: string };

function FlagInbox({ onChanged }: { onChanged: () => void }) {
  const { openProfile } = useApp();
  const [flags, setFlags] = useState<AdminFlag[] | null>(null);
  const [filter, setFilter] = useState<"all" | "open" | "resolved" | "dismissed">("all");
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(() => {
    api(`/api/admin/flags${filter === "all" ? "" : `?status=${filter}`}`)
      .then(async r => { if (r.ok) setFlags((await r.json()).flags ?? []); })
      .catch(() => setFlags([]));
  }, [filter]);
  useEffect(() => { load(); }, [load]);
  // switching filters resets the list to its skeleton in the handler itself —
  // never inside the effect
  const changeFilter = (f: typeof filter) => { setFlags(null); setFilter(f); };

  const setStatus = async (id: number, status: "resolved" | "dismissed") => {
    setBusyId(id);
    const r = await api("/api/admin/flags", { method: "PATCH", body: JSON.stringify({ id, status }) });
    setBusyId(null);
    if (!r.ok) { toast.error("Couldn't update that flag — try again"); return; }
    toast.success(status === "resolved" ? "Flag marked resolved" : "Flag dismissed");
    load();
    onChanged();
  };

  const openCount = flags?.filter(f => f.status === "open").length ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={filter} onValueChange={v => changeFilter(v as typeof filter)}>
          <TabsList className="h-auto gap-1 rounded-lg border border-zinc-800/70 bg-zinc-900/60 p-1">
            {(["all", "open", "resolved", "dismissed"] as const).map(f => (
              <TabsTrigger key={f} value={f} className="px-3 py-1.5 text-[13px] capitalize data-[state=active]:text-orange-300!">
                {f}{f === "open" && openCount > 0 ? ` (${openCount})` : ""}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {flags === null && (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg bg-zinc-900" />)}
        </div>
      )}

      {flags !== null && flags.length === 0 && (
        <EmptyState icon={Flag} title={filter === "all" ? "No flags yet" : `No ${filter} flags`}
          sub="Moderators flag profiles from their profile pages; everything they send lands here." />
      )}

      {flags !== null && flags.length > 0 && (
        <ul className="space-y-2.5">
          {flags.map(f => {
            const s = FLAG_STATUS[f.status] ?? FLAG_STATUS.open;
            return (
              <li key={f.id} className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-4">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                  <button type="button" onClick={() => openProfile(f.target)} className="flex items-center gap-1 text-sm font-semibold text-orange-300 hover:underline">
                    @{f.target} <ChevronRight className="size-3.5" />
                  </button>
                  <span className={cn("rounded-full border px-2 py-px text-[10px] font-semibold uppercase tracking-wide", s.cls)}>{s.label}</span>
                  <span className="text-[11px] text-zinc-600">flagged by @{f.reporter} · {monthYear(f.createdAt)}</span>
                </div>
                <p className="mt-1.5 line-clamp-3 text-[13px] leading-relaxed text-zinc-400">{f.reason}</p>
                {f.status === "open" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" className="h-8 border-zinc-700 bg-transparent hover:border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-300" disabled={busyId === f.id} onClick={() => void setStatus(f.id, "resolved")}>
                      {busyId === f.id ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />} Resolve
                    </Button>
                    <Button size="sm" variant="outline" className="h-8 border-zinc-700 bg-transparent hover:border-zinc-600 hover:bg-zinc-800" disabled={busyId === f.id} onClick={() => void setStatus(f.id, "dismissed")}>
                      <X className="size-3.5" /> Dismiss
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 text-zinc-400 hover:bg-zinc-900" onClick={() => openProfile(f.target)}>
                      Open profile
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------- delete-account confirm
/** Destructive guard: the owner must type the exact username to confirm. */
function DeleteAccountDialog({ username, onDone }: { username: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  const del = async () => {
    setBusy(true);
    const r = await api("/api/admin/users", { method: "DELETE", body: JSON.stringify({ username }) });
    setBusy(false);
    if (!r.ok) {
      const d = await r.json().catch(() => ({}) as Record<string, unknown>);
      toast.error(String(d.error || "Couldn't delete that account"));
      return;
    }
    setOpen(false);
    toast(`Deleted @${username} — profile, shelf, likes and flags are gone. The username is free again.`);
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={o => { setOpen(o); if (!o) setTyped(""); }}>
      <Button
        size="sm" variant="ghost"
        className="h-8 text-red-400 hover:bg-red-500/10 hover:text-red-300"
        onClick={() => setOpen(true)}
      >
        <Trash2 className="size-3.5" /> <span className="hidden sm:inline">Delete</span>
      </Button>
      <DialogContent className="border-zinc-800 bg-zinc-950 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Delete @{username}&apos;s account?</DialogTitle>
          <DialogDescription className="text-zinc-500">
            This permanently removes the profile, its shelf, its likes and any flags about it. Their session stops working immediately and the username becomes free again. There is no undo.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (typed === username) void del(); }} className="space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-zinc-400">Type <span className="font-mono font-semibold text-red-300">{username}</span> to confirm</p>
            <Input
              value={typed}
              onChange={e => setTyped(e.target.value)}
              autoComplete="off"
              aria-label={`Type ${username} to confirm deletion`}
              className="border-zinc-800 bg-zinc-900 focus-visible:ring-red-500/30"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || typed !== username} className="bg-red-600 font-semibold text-white hover:bg-red-500">
              {busy && <Loader2 className="size-4 animate-spin" />} Delete account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- users list
type AdminUser = { username: string; role: Role; isAdmin: boolean; likes: number; itemCount: number; joinedAt: string; genres?: string[] };

function UsersList() {
  const { user, openProfile } = useApp();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const qTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback((query: string) => {
    api(`/api/admin/users${query ? `?q=${encodeURIComponent(query)}` : ""}`)
      .then(async r => { if (r.ok) setUsers((await r.json()).users ?? []); })
      .catch(() => setUsers([]));
  }, []);

  // debounced search — the owner types, the list follows
  useEffect(() => {
    if (qTimer.current) clearTimeout(qTimer.current);
    qTimer.current = setTimeout(() => { setUsers(null); load(q.trim()); }, 250);
    return () => { if (qTimer.current) clearTimeout(qTimer.current); };
  }, [q, load]);

  /** Owner roster export — exactly what the list shows (search included):
   *  username, role, favourite genres, manga count, likes, join date. */
  const exportCsv = () => {
    if (!users?.length) return;
    downloadCsv(
      "batoreads-users.csv",
      ["Username", "Role", "Genres", "Manga", "Likes", "Joined"],
      users.map(u => [u.username, u.role, (u.genres ?? []).join(" / "), u.itemCount, u.likes, u.joinedAt.slice(0, 10)]),
    );
    toast.success(`Exported ${users.length} ${users.length === 1 ? "account" : "accounts"} to CSV`);
  };

  const setRole = async (username: string, role: "user" | "moderator") => {
    setBusy(username);
    const r = await api("/api/admin/users", { method: "PATCH", body: JSON.stringify({ username, role }) });
    setBusy("");
    if (!r.ok) {
      const d = await r.json().catch(() => ({}) as Record<string, unknown>);
      toast.error(String(d.error || "Couldn't change that role"));
      return;
    }
    toast.success(role === "moderator" ? `@${username} is now a moderator — they can flag profiles for you` : `@${username} is back to a regular reader`);
    load(q.trim());
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search usernames…"
            aria-label="Search usernames"
            className="border-zinc-800 bg-zinc-900 pl-9 focus-visible:ring-orange-500/30"
          />
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={!users || users.length === 0}
          onClick={exportCsv}
          className="h-9 border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300"
        >
          <Download className="size-4" /> Export CSV
        </Button>
      </div>

      {users === null && (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-lg bg-zinc-900" />)}
        </div>
      )}

      {users !== null && users.length === 0 && (
        <EmptyState icon={UserRound} title="No readers match" sub={q.trim() ? `Nothing matches “${q.trim()}”.` : "No accounts yet."} />
      )}

      {users !== null && users.length > 0 && (
        <ul className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/80 bg-zinc-900/40">
          {users.map(u => (
            <li key={u.username} className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
              <Avatar name={u.username} accent={u.role === "moderator" ? "amber" : u.role === "owner" ? "orange" : "zinc"} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => openProfile(u.username)} className="truncate text-sm font-semibold text-zinc-200 hover:text-orange-300 hover:underline">
                    @{u.username}
                  </button>
                  <RoleBadge role={u.role} />
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-600">
                  {u.itemCount} manga · {u.likes} likes · joined {monthYear(u.joinedAt)}
                </p>
                {(u.genres ?? []).length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {(u.genres ?? []).slice(0, 4).map(g => (
                      <span key={g} className="rounded-full border border-zinc-700/70 bg-zinc-900/70 px-2 py-px text-[10px] font-medium text-zinc-400">
                        {g}
                      </span>
                    ))}
                    {(u.genres ?? []).length > 4 && (
                      <span className="rounded-full border border-zinc-700/70 bg-zinc-900/70 px-2 py-px text-[10px] font-medium text-zinc-500">
                        +{(u.genres ?? []).length - 4}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {u.role !== "owner" && u.username !== user?.username && (
                  <>
                    {u.role === "moderator" ? (
                      <Button size="sm" variant="outline" disabled={busy === u.username} className="h-8 border-zinc-700 bg-transparent hover:border-zinc-600 hover:bg-zinc-800" onClick={() => void setRole(u.username, "user")}>
                        {busy === u.username ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />} Remove mod
                      </Button>
                    ) : (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="outline" disabled={busy === u.username} className="h-8 border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300">
                            {busy === u.username ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />} Make moderator
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="border-zinc-800 bg-zinc-950">
                          <AlertDialogHeader>
                            <AlertDialogTitle>Appoint @{u.username} as moderator?</AlertDialogTitle>
                            <AlertDialogDescription className="text-zinc-500">
                              Moderators can flag profiles for you to review — nothing more. They can&apos;t delete content, change roles or see this dashboard. You can take it back anytime.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel className="border-zinc-800 bg-zinc-900 hover:bg-zinc-800">Not now</AlertDialogCancel>
                            <AlertDialogAction className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => void setRole(u.username, "moderator")}>
                              Appoint moderator
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                    <DeleteAccountDialog username={u.username} onDone={() => load(q.trim())} />
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --------------------------------------------------------------- activity log
type LogRow = { id: number; actor: string; action: string; target: string; detail?: string | null; createdAt: string };

const ACTION_LABEL: Record<string, string> = {
  flag: "flagged", resolve_flag: "resolved a flag on", dismiss_flag: "dismissed a flag on",
  set_role: "changed the role of", delete_account: "deleted the account of", remove_item: "removed a manga from",
};

function ActivityLog() {
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let alive = true;
    api(`/api/admin/log?page=${page}`)
      .then(async r => {
        if (!alive || !r.ok) return;
        const d = await r.json();
        if (!alive) return;
        setHasMore(!!d.hasMore);
        setTotal(d.total ?? 0);
        setRows(prev => page === 0 ? d.actions : [...(prev ?? []), ...d.actions]);
      })
      .catch(() => { if (alive) setRows(prev => prev ?? []); });
    return () => { alive = false; };
  }, [page]);

  return (
    <div className="space-y-4">
      {rows === null && (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full rounded-lg bg-zinc-900" />)}
        </div>
      )}
      {rows !== null && rows.length === 0 && (
        <EmptyState icon={ShieldCheck} title="Nothing logged yet" sub="Every flag and owner action lands here — who did what to whom, and when." />
      )}
      {rows !== null && rows.length > 0 && (
        <>
          <p className="text-xs text-zinc-600">{total} entries · newest first</p>
          <ul className="space-y-1">
            {rows.map(a => (
              <li key={a.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md px-2 py-2 text-[13px] text-zinc-400 hover:bg-zinc-900/60">
                <span className="font-semibold text-zinc-200">@{a.actor}</span>
                <span>{ACTION_LABEL[a.action] ?? a.action}</span>
                <span className="font-semibold text-zinc-200">@{a.target}</span>
                {a.detail && <span className="min-w-0 flex-1 truncate text-zinc-600">— {a.detail}</span>}
                <span className="ms-auto shrink-0 text-[11px] text-zinc-600">{monthYear(a.createdAt)}</span>
              </li>
            ))}
          </ul>
          {hasMore && (
            <div className="flex justify-center">
              <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => setPage(p => p + 1)}>
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the view
export function DashboardView() {
  const { setView, setAnnOpen, announcement } = useApp();
  const [tab, setTab] = useState<"flags" | "users" | "log">("flags");
  const [logKey, setLogKey] = useState(0);

  return (
    <div className="space-y-5">
      <SectionHead eyebrow="Owner" title="Dashboard" sub="Flags from your moderators, the community roster and a short audit trail — all owner-only, all checked again server-side.">
        <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => setAnnOpen(true)}>
          <Megaphone className="size-4" /> {announcement ? "Edit announcement" : "New announcement"}
        </Button>
      </SectionHead>

      <Tabs value={tab} onValueChange={v => setTab(v as typeof tab)}>
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-lg border border-zinc-800/70 bg-zinc-900/60 p-1 sm:w-auto">
          <TabsTrigger value="flags" className="gap-1.5 px-3 py-1.5 text-[13px] data-[state=active]:text-orange-300!"><Flag className="size-3.5" /> Flag inbox</TabsTrigger>
          <TabsTrigger value="users" className="gap-1.5 px-3 py-1.5 text-[13px] data-[state=active]:text-orange-300!"><UserRound className="size-3.5" /> Readers</TabsTrigger>
          <TabsTrigger value="log" className="gap-1.5 px-3 py-1.5 text-[13px] data-[state=active]:text-orange-300!"><ShieldCheck className="size-3.5" /> Activity</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "flags" && <FlagInbox onChanged={() => setLogKey(k => k + 1)} />}
      {tab === "users" && <UsersList />}
      {/* keyed by logKey: a resolved/dismissed flag remounts the log fresh */}
      {tab === "log" && <ActivityLog key={logKey} />}
    </div>
  );
}
