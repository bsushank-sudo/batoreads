// Sign in / create account. Username + password only — the copy states
// plainly what is and isn't collected, because that promise is the product.
"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, TOKEN_KEY } from "./api";
import { useApp, type User } from "./ctx";

export function AuthDialog() {
  const { user, setUser, authOpen, setAuthOpen, initLibrary } = useApp();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorHint, setErrorHint] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setErrorHint("");
    let r: Response;
    try {
      r = await api("/api/auth", {
        method: "POST",
        body: JSON.stringify({ action: mode, username: username.trim(), password }),
      });
    } catch {
      setBusy(false);
      setError("Can't reach the server right now.");
      setErrorHint("Check your connection and try again — if it keeps happening, the site's server may be down.");
      return;
    }
    const d = await r.json().catch(() => ({}) as Record<string, unknown>);
    setBusy(false);
    if (!r.ok) {
      setError(String(d.error || `Server error (${r.status})`));
      if (typeof d.hint === "string") setErrorHint(d.hint);
      return;
    }
    const u = d.user as NonNullable<User>;
    if (typeof d.token === "string") localStorage.setItem(TOKEN_KEY, d.token);
    setUser(u);
    setAuthOpen(false);
    setUsername("");
    setPassword("");
    await initLibrary(u);
    toast.success(mode === "login" ? `Welcome back, @${u.username}` : `Welcome, @${u.username} — your shelf is ready`);
  };

  return (
    <Dialog open={authOpen && !user} onOpenChange={setAuthOpen}>
      <DialogContent className="border-zinc-800 bg-zinc-950 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{mode === "login" ? "Welcome back" : "Create your account"}</DialogTitle>
          <DialogDescription className="text-zinc-500">
            Username and password only — no email, no personal info, no trackers.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={mode} onValueChange={v => { setMode(v as "login" | "signup"); setError(""); setErrorHint(""); }}>
          <TabsList className="grid w-full grid-cols-2 bg-zinc-900">
            <TabsTrigger value="login">Sign in</TabsTrigger>
            <TabsTrigger value="signup">Create account</TabsTrigger>
          </TabsList>
        </Tabs>
        <form onSubmit={submit} className="space-y-3 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor="br-username">Username</Label>
            <Input
              id="br-username"
              value={username}
              onChange={e => setUsername(e.target.value)}
              autoCapitalize="none" autoCorrect="off" spellCheck={false}
              placeholder="lowercase letters, numbers, _"
              className="border-zinc-800 bg-zinc-900 focus-visible:ring-orange-500/30"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="br-password">Password</Label>
            <Input
              id="br-password"
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="at least 6 characters"
              className="border-zinc-800 bg-zinc-900 focus-visible:ring-orange-500/30"
            />
          </div>
          {(error || errorHint) && (
            <div className="space-y-1 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5" role="alert">
              {error && <p className="text-sm font-medium text-red-300">{error}</p>}
              {errorHint && <p className="text-xs leading-relaxed text-red-200/70">{errorHint}</p>}
            </div>
          )}
          <Button type="submit" disabled={busy} className="w-full bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400">
            {busy && <Loader2 className="size-4 animate-spin" />}
            {mode === "login" ? "Sign in" : "Create account"}
          </Button>
        </form>
        <p className="flex items-start gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-2.5 text-[11px] leading-relaxed text-zinc-500">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
          Your shelf lives on your device (a few KB). A public copy — username, covers, ratings, likes — syncs so other readers can discover your shelf. No email, no trackers. Moderators can flag profiles, and the owner can remove content or accounts that break the community rules. Delete your account anytime and everything is gone.
        </p>
      </DialogContent>
    </Dialog>
  );
}
