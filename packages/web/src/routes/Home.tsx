import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type { RoomSummary } from "@video-call/core";
import { MAX_ROOM_LABEL } from "@video-call/core";
import {
  ArrowRight,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  UserRoundX,
  Video,
} from "lucide-react";
import { Brand } from "@/components/Brand";
import { RoomRow } from "@/components/RoomRow";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdminKeyError,
  adminKey,
  createRoom,
  deleteRoom,
  endRoom,
  ensureHostToken,
  listRooms,
} from "@/lib/rooms";

/** `/`: the host's dashboard when signed in with the host key, otherwise the sign-in page. */
export function Home() {
  const [key, setKey] = useState(adminKey.get());
  const [notice, setNotice] = useState<string | null>(null);

  const signOut = useCallback((message?: string) => {
    adminKey.clear();
    setKey("");
    setNotice(message ?? null);
  }, []);

  return key ? (
    <Dashboard hostKey={key} onSignOut={signOut} />
  ) : (
    <SignIn
      notice={notice}
      onSignedIn={(k) => {
        adminKey.set(k);
        setKey(k);
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Sign in
// ---------------------------------------------------------------------------

const features = [
  {
    icon: ShieldCheck,
    title: "End-to-end encrypted",
    body: "Audio and video go straight between your devices.",
  },
  {
    icon: UserRoundX,
    title: "No accounts",
    body: "Guests just open your link. Nothing to install.",
  },
  {
    icon: EyeOff,
    title: "Nothing recorded",
    body: "No recordings, no chat logs, no media stored.",
  },
];

function SignIn({ notice, onSignedIn }: { notice: string | null; onSignedIn(key: string): void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice);

  const submit = async () => {
    const k = value.trim();
    if (!k || busy) return;
    setBusy(true);
    setError(null);
    try {
      await listRooms(k); // verifies the key
      onSignedIn(k);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <Page>
      <main className="grid flex-1 items-center gap-8 py-6 sm:py-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
        <section className="animate-in fade-in-0 slide-in-from-bottom-4 duration-500">
          <Badge className="mb-6">Private · 1:1 · No sign-ups</Badge>
          <h1 className="text-4xl leading-[1.08] font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
            Face-to-face calls,{" "}
            <span className="bg-gradient-to-r from-indigo-300 via-violet-300 to-fuchsia-300 bg-clip-text text-transparent">
              just the two of you.
            </span>
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Create a call, share one link, and talk in crisp HD. Calls go directly between devices,
            and a link stops working the moment you end the call.
          </p>
          <ul className="mt-10 hidden gap-5 lg:grid lg:max-w-2xl lg:grid-cols-3">
            {features.map(({ icon: Icon, title, body }) => (
              <li key={title} className="space-y-2">
                <span className="grid size-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-indigo-300">
                  <Icon className="size-4" />
                </span>
                <p className="text-sm font-medium">{title}</p>
                <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="animate-in fade-in-0 slide-in-from-bottom-6 duration-700">
          <form
            className="relative rounded-3xl border border-white/10 bg-card/60 p-7 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-8"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="pointer-events-none absolute inset-x-8 -top-px h-px bg-gradient-to-r from-transparent via-indigo-400/60 to-transparent" />
            <h2 className="text-xl font-semibold tracking-tight">Host sign in</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Enter your host key to create and manage calls.
            </p>

            <div className="mt-7 space-y-2">
              <label htmlFor="admin-key" className="text-xs font-medium text-muted-foreground">
                Host key
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="admin-key"
                  type="password"
                  autoComplete="off"
                  placeholder="Enter your host key"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  aria-invalid={error ? true : undefined}
                  className="pl-10"
                />
              </div>
              {error && (
                <p className="text-sm text-red-400" role="alert">
                  {error}
                </p>
              )}
            </div>

            <Button
              type="submit"
              size="lg"
              className="mt-6 w-full"
              disabled={busy || !value.trim()}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {busy ? "Checking…" : "Continue"}
              {!busy && <ArrowRight />}
            </Button>

            <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">
              Got a link from someone? Just open it. No key needed.
            </p>
          </form>

          <ul className="mt-6 space-y-3 lg:hidden">
            {features.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-indigo-300">
                  <Icon className="size-4" />
                </span>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  <span className="font-medium text-foreground">{title}.</span> {body}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </Page>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

const POLL_MS = 8000;

function Dashboard({ hostKey, onSignOut }: { hostKey: string; onSignOut(msg?: string): void }) {
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [label, setLabel] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newest, setNewest] = useState<string | null>(null);

  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof AdminKeyError)
        onSignOut("Your host key is no longer valid. Sign in again.");
      else setError(err instanceof Error ? err.message : "Something went wrong.");
    },
    [onSignOut],
  );

  const refresh = useCallback(async () => {
    try {
      setRooms(await listRooms(hostKey));
      setError(null);
    } catch (err) {
      handleError(err);
    }
  }, [hostKey, handleError]);

  // Load now, then keep statuses fresh while the tab is visible.
  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      if (!cancelled && document.visibilityState === "visible") void refresh();
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  const create = async () => {
    setCreating(true);
    try {
      const { roomId } = await createRoom(hostKey, label.trim());
      setLabel("");
      setNewest(roomId);
      await refresh();
    } catch (err) {
      handleError(err);
    } finally {
      setCreating(false);
    }
  };

  const join = async (roomId: string) => {
    try {
      await ensureHostToken(hostKey, roomId);
      navigate(`/call/${roomId}`);
    } catch (err) {
      handleError(err);
    }
  };

  const end = async (roomId: string) => {
    try {
      await endRoom(roomId, { adminKey: hostKey });
      await refresh();
    } catch (err) {
      handleError(err);
    }
  };

  /** New call with the same label as an ended one. The old link stays dead. */
  const callAgain = async (room: RoomSummary) => {
    try {
      const { roomId } = await createRoom(hostKey, room.label);
      setNewest(roomId);
      await refresh();
    } catch (err) {
      handleError(err);
    }
  };

  const remove = async (roomIds: string[]) => {
    try {
      await Promise.all(roomIds.map((id) => deleteRoom(hostKey, id)));
      await refresh();
    } catch (err) {
      handleError(err);
    }
  };

  const [clearing, setClearing] = useState(false);

  const open = rooms?.filter((r) => r.status === "open") ?? [];
  const ended = rooms?.filter((r) => r.status === "ended") ?? [];

  return (
    <Page
      right={
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="hidden sm:inline-flex">
            <Lock /> Host
          </Badge>
          <Button variant="ghost" size="sm" onClick={() => onSignOut()}>
            <LogOut /> Sign out
          </Button>
        </div>
      }
    >
      <main className="mx-auto w-full max-w-3xl flex-1 py-6 sm:py-10">
        <div className="animate-in fade-in-0 slide-in-from-bottom-2 duration-500">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Your calls</h1>
          <p className="mt-2 text-muted-foreground">
            Each link works until you end its call. Calls disappear after 24 hours.
          </p>
        </div>

        {/* New call */}
        <form
          className="mt-8 flex flex-col gap-3 rounded-2xl border border-white/10 bg-card/60 p-3 shadow-xl shadow-black/30 backdrop-blur-xl sm:flex-row sm:items-center"
          onSubmit={(e) => {
            e.preventDefault();
            if (!creating) void create();
          }}
        >
          <Input
            aria-label="Who's the call with? (optional)"
            placeholder="Who's the call with? (optional)"
            maxLength={MAX_ROOM_LABEL}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="border-transparent bg-transparent shadow-none focus-visible:ring-0"
          />
          <Button type="submit" size="lg" disabled={creating} className="shrink-0">
            {creating ? <Loader2 className="animate-spin" /> : <Plus />}
            New call
          </Button>
        </form>

        {error && (
          <p className="mt-4 text-sm text-red-400" role="alert">
            {error}
          </p>
        )}

        {/* Lists */}
        <div className="mt-8 space-y-8" aria-live="polite">
          {rooms === null ? (
            <ul className="space-y-3" aria-label="Loading calls">
              {[0, 1, 2].map((i) => (
                <li key={i} className="h-[84px] animate-pulse rounded-2xl bg-white/[0.04]" />
              ))}
            </ul>
          ) : rooms.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-white/10 px-6 py-14 text-center">
              <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-indigo-500/10 text-indigo-300 ring-1 ring-indigo-400/20">
                <Video className="size-6" />
              </span>
              <p className="mt-4 font-medium">No calls yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Create one above, then send its link to the person you want to talk to.
              </p>
            </div>
          ) : (
            <>
              {open.length > 0 && (
                <Section title="Active" count={open.length}>
                  {open.map((r) => (
                    <RoomRow
                      key={r.roomId}
                      room={r}
                      highlight={r.roomId === newest}
                      onJoin={() => void join(r.roomId)}
                      onEnd={() => end(r.roomId)}
                      onCallAgain={async () => {}}
                      onDelete={async () => {}}
                    />
                  ))}
                </Section>
              )}
              {ended.length > 0 && (
                <Section
                  title="Ended"
                  count={ended.length}
                  action={
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={clearing}
                      onClick={async () => {
                        setClearing(true);
                        await remove(ended.map((r) => r.roomId));
                        setClearing(false);
                      }}
                      className="text-muted-foreground"
                    >
                      {clearing ? <Loader2 className="animate-spin" /> : <Trash2 />}
                      Clear all
                    </Button>
                  }
                >
                  {ended.map((r) => (
                    <RoomRow
                      key={r.roomId}
                      room={r}
                      onJoin={() => {}}
                      onEnd={async () => {}}
                      onCallAgain={() => callAgain(r)}
                      onDelete={() => remove([r.roomId])}
                    />
                  ))}
                </Section>
              )}
            </>
          )}
        </div>
      </main>
    </Page>
  );
}

function Section({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex min-h-8 items-center justify-between">
        <h2 className="flex items-center gap-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {title}
          <span className="rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] tabular-nums">
            {count}
          </span>
        </h2>
        {action}
      </div>
      <ul className="space-y-3">{children}</ul>
    </section>
  );
}

// ---------------------------------------------------------------------------

function Page({ right, children }: { right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-aurora relative h-full overflow-y-auto">
      <div className="bg-grid pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative mx-auto flex min-h-full max-w-6xl flex-col px-5 sm:px-8">
        <header className="flex items-center justify-between py-5">
          <Brand />
          {right ?? (
            <Badge variant="outline" className="hidden sm:inline-flex">
              <Lock /> Encrypted peer-to-peer
            </Badge>
          )}
        </header>
        {children}
        <footer className="py-6 text-center text-xs text-muted-foreground/70">
          Media never touches our servers. Links expire when the host ends the call.
        </footer>
      </div>
    </div>
  );
}
