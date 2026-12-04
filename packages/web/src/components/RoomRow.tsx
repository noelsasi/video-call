import { useEffect, useState } from "react";
import type { RoomSummary } from "@video-call/core";
import { Check, Copy, Loader2, PhoneOff, Radio, RotateCcw, Trash2, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { timeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

interface Props {
  room: RoomSummary;
  highlight?: boolean;
  onJoin(): void;
  onEnd(): Promise<void>;
  /** Ended rooms: start a new call with the same label (new link). */
  onCallAgain(): Promise<void>;
  /** Ended rooms: remove from the list. */
  onDelete(): Promise<void>;
}

function StatusBadge({ room }: { room: RoomSummary }) {
  if (room.status === "ended") return <Badge variant="outline">Ended</Badge>;
  if (room.peers >= 2)
    return (
      <Badge variant="success">
        <Radio /> Live
      </Badge>
    );
  if (room.peers === 1) return <Badge variant="warning">1 waiting</Badge>;
  return <Badge variant="secondary">Not started</Badge>;
}

/** One room in the host's dashboard: label, status, copy link, join, end. */
export function RoomRow({ room, highlight, onJoin, onEnd, onCallAgain, onDelete }: Props) {
  const ended = room.status === "ended";
  const url = `${window.location.origin}/call/${room.roomId}`;
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<null | "end" | "again" | "delete">(null);

  // "End" asks once more inline (no browser dialogs); the ask expires after 4s.
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  };

  const end = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy("end");
    try {
      await onEnd();
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  };

  const run = async (kind: "again" | "delete", action: () => Promise<void>) => {
    setBusy(kind);
    try {
      await action();
    } finally {
      setBusy(null);
    }
  };

  return (
    <li
      className={cn(
        "group flex flex-col gap-4 rounded-2xl border border-white/[0.07] bg-card/50 p-4 backdrop-blur-xl transition-colors sm:flex-row sm:items-center sm:p-5",
        !ended && "hover:border-white/15 hover:bg-card/70",
        highlight &&
          "border-indigo-400/40 ring-1 ring-indigo-400/30 animate-in fade-in-0 slide-in-from-top-2 duration-500",
      )}
    >
      <div className={cn("flex min-w-0 flex-1 items-center gap-3.5", ended && "opacity-60")}>
        <span
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-xl ring-1",
            ended
              ? "bg-white/[0.03] text-zinc-500 ring-white/5"
              : "bg-indigo-500/10 text-indigo-300 ring-indigo-400/20",
          )}
        >
          {ended ? <PhoneOff className="size-5" /> : <Video className="size-5" />}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="truncate font-medium">{room.label || "Untitled call"}</p>
            <StatusBadge room={room} />
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {ended && room.endedAt
              ? `Ended ${timeAgo(room.endedAt)} · link expired`
              : `Created ${timeAgo(room.createdAt)}`}
          </p>
        </div>
      </div>

      {!ended && (
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon" onClick={copy} aria-label="Copy invite link">
                {copied ? <Check className="text-emerald-400" /> : <Copy />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{copied ? "Copied" : "Copy invite link"}</TooltipContent>
          </Tooltip>
          <Button
            variant="ghost"
            onClick={end}
            disabled={busy !== null}
            className={cn(
              "text-red-400 hover:bg-red-500/10 hover:text-red-300",
              confirming && "bg-red-500/15 text-red-300",
            )}
          >
            {busy === "end" ? <Loader2 className="animate-spin" /> : <PhoneOff />}
            {confirming ? "Confirm end" : "End"}
          </Button>
          <Button onClick={onJoin} className="flex-1 sm:flex-none">
            <Video /> Join
          </Button>
        </div>
      )}
      {ended && (
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void run("delete", onDelete)}
                disabled={busy !== null}
                aria-label="Delete call"
                className="text-muted-foreground hover:bg-red-500/10 hover:text-red-300"
              >
                {busy === "delete" ? <Loader2 className="animate-spin" /> : <Trash2 />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Delete</TooltipContent>
          </Tooltip>
          <Button
            variant="outline"
            onClick={() => void run("again", onCallAgain)}
            disabled={busy !== null}
            className="flex-1 sm:flex-none"
          >
            {busy === "again" ? <Loader2 className="animate-spin" /> : <RotateCcw />}
            Call again
          </Button>
        </div>
      )}
    </li>
  );
}
