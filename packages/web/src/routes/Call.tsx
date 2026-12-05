import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CircleSlash,
  Link2Off,
  Loader2,
  MicOff,
  PhoneOff,
  LayoutList,
  RotateCcw,
  ShieldCheck,
  UserRound,
  Users,
  WifiOff,
} from "lucide-react";
import { isValidRoomId } from "@video-call/core";
import { useCall } from "@/hooks/useCall";
import { formatDuration } from "@/lib/formatDuration";
import { adminKey } from "@/lib/rooms";
import type { CallStatus } from "@/lib/callMachine";
import { Brand } from "@/components/Brand";
import { Controls } from "@/components/Controls";
import { GuestLocationIndicator, HostLocationIndicator } from "@/components/LocationPanel";
import { PermissionHelp } from "@/components/PermissionHelp";
import { ShareLink } from "@/components/ShareLink";
import { StatusScreen } from "@/components/StatusScreen";
import { VideoView } from "@/components/VideoView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Only a browser that holds the admin key may navigate back to the start page.
 * Guests arrive by link and have nowhere else to go: end screens show no links.
 */
function useCanStartCalls() {
  const [can] = useState(() => adminKey.get() !== "");
  return can;
}

function NewCallButton() {
  return (
    <Button asChild size="lg">
      <Link to="/">
        <LayoutList /> Back to your calls
      </Link>
    </Button>
  );
}

export function Call() {
  const { roomId = "" } = useParams();
  const canStart = useCanStartCalls();
  if (!isValidRoomId(roomId)) {
    return (
      <StatusScreen
        icon={Link2Off}
        title="This link isn't valid"
        description="Check that you copied the whole link, or ask the host for a new one."
      >
        {canStart && <NewCallButton />}
      </StatusScreen>
    );
  }
  // key: a different room ID mounts a fresh call
  return <CallRoom key={roomId} roomId={roomId} canStart={canStart} />;
}

const LIVE: CallStatus[] = ["waiting-for-peer", "connecting", "connected", "reconnecting"];

function CallRoom({ roomId, canStart }: { roomId: string; canStart: boolean }) {
  const call = useCall(roomId);
  const { status } = call.state;
  const isHost = call.role === "host";
  const shareUrl = `${window.location.origin}/call/${roomId}`;

  // Keyboard shortcuts while in a call: M = mic, V = camera.
  const live = LIVE.includes(status);
  const { toggleMic, toggleCam } = call;
  useEffect(() => {
    if (!live) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "m" || e.key === "M") toggleMic();
      if (e.key === "v" || e.key === "V") toggleCam();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, toggleMic, toggleCam]);

  const announcer = (
    <div className="sr-only" role="status" aria-live="polite">
      {call.status}
    </div>
  );

  // ---------- End and error screens ----------
  if (status === "media-denied") {
    return (
      <>
        {announcer}
        <PermissionHelp error={call.mediaError} onRetry={call.retry} />
      </>
    );
  }
  if (status === "ended") {
    const duration = formatDuration(call.state.endedAfterSeconds ?? 0);
    return isHost ? (
      <StatusScreen
        icon={PhoneOff}
        title="Call ended"
        description={
          call.endConfirmed ? (
            <>
              Lasted <span className="tabular text-foreground">{duration}</span>. The invite link
              has expired.
            </>
          ) : (
            <>
              Lasted <span className="tabular text-foreground">{duration}</span>. We couldn't
              confirm the link expired. End it from your calls list to be sure.
            </>
          )
        }
      >
        {canStart && <NewCallButton />}
      </StatusScreen>
    ) : (
      <StatusScreen
        icon={PhoneOff}
        title="You left the call"
        description={
          <>
            Lasted <span className="tabular text-foreground">{duration}</span>. You can close this
            tab.
          </>
        }
      />
    );
  }
  if (status === "link-ended") {
    return (
      <StatusScreen
        icon={CircleSlash}
        title="This call has ended"
        description="The host ended the call, so this link no longer works. You can close this tab."
      >
        {canStart && <NewCallButton />}
      </StatusScreen>
    );
  }
  if (status === "room-full") {
    return (
      <StatusScreen
        icon={Users}
        tone="warning"
        title="This call is full"
        description="It already has two people. Only the host and one guest can join."
      >
        {canStart && <NewCallButton />}
      </StatusScreen>
    );
  }
  if (status === "not-found") {
    return (
      <StatusScreen
        icon={Link2Off}
        title="This link isn't valid"
        description="The call doesn't exist. Ask the host for a new link."
      >
        {canStart && <NewCallButton />}
      </StatusScreen>
    );
  }
  if (status === "error") {
    return (
      <StatusScreen
        icon={WifiOff}
        tone="danger"
        title={call.status}
        description="Check your connection, then try again."
      >
        <Button size="lg" onClick={call.retry}>
          <RotateCcw /> Retry
        </Button>
      </StatusScreen>
    );
  }

  // ---------- Lobby ----------
  if (!live) {
    const requesting = status === "requesting-media";
    return (
      <div className="bg-aurora relative h-full overflow-y-auto">
        {announcer}
        <div className="bg-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative mx-auto flex min-h-full max-w-6xl flex-col px-5 sm:px-8">
          <header className="flex items-center justify-between py-5">
            <Brand />
            <Badge variant="outline">
              <ShieldCheck /> End-to-end encrypted
            </Badge>
          </header>

          <main className="grid flex-1 items-center gap-8 py-8 lg:grid-cols-[1.35fr_1fr] lg:gap-12">
            {/* Preview tile */}
            <div className="relative aspect-video overflow-hidden rounded-3xl border border-white/10 bg-zinc-900 shadow-2xl shadow-black/50 animate-in fade-in-0 zoom-in-95 duration-500">
              <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,oklch(0.3_0.05_272/0.5),transparent_70%)]" />
              <div className="relative grid h-full place-items-center text-center">
                <div>
                  <div className="mx-auto grid size-16 place-items-center rounded-full bg-white/[0.06] ring-1 ring-white/10">
                    <Camera className="size-7 text-zinc-300" />
                  </div>
                  <p className="mt-4 text-sm text-zinc-300">Your camera turns on when you join</p>
                  <p className="mt-1 text-xs text-muted-foreground">Nothing is recorded</p>
                </div>
              </div>
            </div>

            {/* Join panel */}
            <section className="animate-in fade-in-0 slide-in-from-bottom-4 duration-500">
              <Badge variant={isHost ? "default" : "secondary"} className="mb-4">
                {isHost ? "You're the host" : "You're invited"}
              </Badge>
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Ready to join?</h1>
              <p className="mt-2 text-muted-foreground">
                {isHost
                  ? "Join now and share the link. The call starts when your guest arrives."
                  : "The host is expecting you. Join when you're ready."}
              </p>

              {isHost && <ShareLink url={shareUrl} className="mt-7" />}

              <Button
                size="lg"
                className="mt-7 w-full sm:w-auto sm:min-w-48"
                onClick={call.join}
                disabled={requesting}
              >
                {requesting ? <Loader2 className="animate-spin" /> : null}
                {requesting ? "Waiting for permission…" : "Join call"}
                {!requesting && <ArrowRight />}
              </Button>

              <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                {isHost
                  ? "Your browser will ask to use your camera and microphone."
                  : "Your browser will ask to use your camera, microphone and location. If you allow location, the host can see where you are. You can block it and still join."}
              </p>
            </section>
          </main>
        </div>
      </div>
    );
  }

  // ---------- In call ----------
  const connected = status === "connected";
  const timerShown = connected || status === "reconnecting";

  return (
    <main className="fixed inset-0 overflow-hidden bg-zinc-950">
      {announcer}

      {/* Stage: the other person. Edge to edge on phones and tablets (portrait and
          landscape); only large screens get the framed, rounded stage. */}
      <div className="absolute inset-0 overflow-hidden bg-black lg:inset-3 lg:rounded-3xl lg:ring-1 lg:ring-white/10">
        <VideoView stream={call.remoteStream} label="Other person's video" />
        {!connected && <StagePlaceholder status={status} isHost={isHost} shareUrl={shareUrl} />}
        {/* Light edge shading keeps overlays readable without looking like bars. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/35 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/40 to-transparent" />
      </div>

      {/* Top bar */}
      <header className="absolute inset-x-0 top-0 flex items-center justify-between gap-3 px-[max(1rem,var(--safe-left))] pt-[calc(0.75rem+var(--safe-top))] lg:px-7 lg:pt-7">
        <div className="flex min-w-0 items-center gap-3">
          <Brand className="hidden md:flex" />
          <StatusBadge status={status} label={call.status} />
          {connected &&
            (isHost ? (
              <HostLocationIndicator location={call.guestLocation} />
            ) : (
              <GuestLocationIndicator share={call.locationShare} onShare={call.shareLocation} />
            ))}
        </div>
        <div className="flex items-center gap-2">
          {timerShown && (
            <span
              className="tabular rounded-full border border-white/10 bg-zinc-900/70 px-3 py-1.5 text-sm font-medium text-white backdrop-blur-xl"
              aria-label="Call duration"
            >
              <span
                className="mr-2 inline-block size-1.5 -translate-y-px rounded-full bg-red-500 align-middle"
                aria-hidden
              />
              {formatDuration(call.seconds)}
            </span>
          )}
        </div>
      </header>

      {/* Notices under the header */}
      <div className="absolute inset-x-0 top-[calc(4rem+var(--safe-top))] flex flex-col items-center gap-2 px-4 lg:top-24">
        {call.notice && (
          <span
            role="status"
            className="rounded-full border border-white/10 bg-zinc-900/80 px-3.5 py-1.5 text-sm font-medium text-white backdrop-blur-xl animate-in fade-in-0 zoom-in-95"
          >
            {call.notice}
          </span>
        )}
        {!call.relay && (
          <Badge variant="warning" className="backdrop-blur-xl">
            <AlertTriangle /> Relay unavailable. The call may not connect on some networks.
          </Badge>
        )}
      </div>

      {/* Self view */}
      <div className="absolute right-[max(0.75rem,var(--safe-right))] bottom-[calc(6rem+var(--safe-bottom))] w-26 overflow-hidden rounded-2xl bg-zinc-800 shadow-2xl ring-1 ring-white/15 landscape:w-40 lg:right-7 lg:bottom-7 lg:w-72 lg:landscape:w-72">
        <div className="aspect-[3/4] landscape:aspect-video">
          <VideoView
            stream={call.localStream}
            muted
            mirrored={call.facing === "user"}
            label="Your video preview"
          />
          {!call.camOn && (
            <div className="absolute inset-0 grid place-items-center bg-zinc-800">
              <span className="grid size-12 place-items-center rounded-full bg-white/10">
                <UserRound className="size-6 text-zinc-300" />
              </span>
            </div>
          )}
        </div>
        <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/50 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">
          {!call.micOn && <MicOff className="size-3 text-red-400" />}
          You
        </div>
      </div>

      {/* Control dock */}
      <div className="absolute inset-x-0 bottom-0 flex justify-center px-4 pb-[calc(1rem+var(--safe-bottom))] lg:pb-7">
        <Controls
          micOn={call.micOn}
          camOn={call.camOn}
          onToggleMic={call.toggleMic}
          onToggleCam={call.toggleCam}
          onHangUp={call.hangUp}
          hangUpLabel={isHost ? (call.hangingUp ? "Ending…" : "End call") : "Leave"}
          onFlipCamera={() => void call.flipCamera()}
        />
      </div>
    </main>
  );
}

function StatusBadge({ status, label }: { status: CallStatus; label: string }) {
  const tone =
    status === "connected"
      ? "bg-emerald-400"
      : status === "reconnecting"
        ? "bg-amber-400"
        : "bg-indigo-400";
  return (
    <span className="flex min-w-0 items-center gap-2 rounded-full border border-white/10 bg-zinc-900/70 px-3 py-1.5 text-sm font-medium text-white backdrop-blur-xl">
      <span className="relative flex size-2 shrink-0">
        {status !== "connected" && (
          <span className={cn("animate-ping-soft absolute inset-0 rounded-full", tone)} />
        )}
        <span className={cn("relative size-2 rounded-full", tone)} />
      </span>
      <span className="truncate">{label}</span>
    </span>
  );
}

/** What fills the stage until the other person's video is up. */
function StagePlaceholder({
  status,
  isHost,
  shareUrl,
}: {
  status: CallStatus;
  isHost: boolean;
  shareUrl: string;
}) {
  const waiting = status === "waiting-for-peer";
  return (
    <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-[radial-gradient(ellipse_at_center,oklch(0.26_0.04_272),oklch(0.16_0.01_270)_70%)] p-6 pb-40">
      <div className="w-full max-w-md text-center animate-in fade-in-0 duration-500">
        <div className="relative mx-auto mb-6 grid size-20 place-items-center">
          <span className="animate-ping-soft absolute inset-0 rounded-full bg-indigo-500/30" />
          <span className="relative grid size-20 place-items-center rounded-full bg-gradient-to-br from-zinc-700 to-zinc-800 ring-1 ring-white/10">
            {waiting ? (
              <UserRound className="size-8 text-zinc-300" />
            ) : (
              <Loader2 className="size-8 animate-spin text-zinc-300" />
            )}
          </span>
        </div>
        <h2 className="text-lg font-semibold text-white">
          {waiting
            ? isHost
              ? "Waiting for your guest"
              : "Waiting for the host"
            : status === "reconnecting"
              ? "Reconnecting…"
              : "Connecting…"}
        </h2>
        <p className="mt-1.5 text-sm text-zinc-400">
          {waiting
            ? isHost
              ? "Send them the link below. The call starts as soon as they join."
              : "Hang tight. You'll be connected when the host is back."
            : "Setting up a secure connection."}
        </p>
        {waiting && isHost && (
          <div className="mt-6 rounded-2xl border border-white/10 bg-zinc-900/70 p-4 text-left backdrop-blur-xl">
            <ShareLink url={shareUrl} />
          </div>
        )}
      </div>
    </div>
  );
}
