import type { ReactNode } from "react";
import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface Props {
  micOn: boolean;
  camOn: boolean;
  onToggleMic(): void;
  onToggleCam(): void;
  onHangUp(): void;
  hangUpLabel: string;
}

function RoundButton({
  label,
  hint,
  off,
  onClick,
  children,
}: {
  label: string;
  hint: string;
  off: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={onClick}
          aria-label={label}
          aria-pressed={off}
          className={cn(
            "grid size-12 cursor-pointer place-items-center rounded-full transition-all duration-150 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60 active:scale-95 sm:size-[52px] [&_svg]:size-5",
            off
              ? "bg-white text-zinc-900 hover:bg-zinc-200"
              : "bg-white/10 text-white hover:bg-white/20",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {label} <kbd className="ml-1.5 rounded bg-white/10 px-1 font-sans text-[10px]">{hint}</kbd>
      </TooltipContent>
    </Tooltip>
  );
}

/** Floating control dock: mic, camera, and the red leave/end button. */
export function Controls({ micOn, camOn, onToggleMic, onToggleCam, onHangUp, hangUpLabel }: Props) {
  return (
    <nav
      aria-label="Call controls"
      className="flex items-center gap-2.5 rounded-full border border-white/10 bg-zinc-900/70 p-2 shadow-2xl shadow-black/40 backdrop-blur-2xl sm:gap-3"
    >
      <RoundButton
        label={micOn ? "Mute microphone" : "Unmute microphone"}
        hint="M"
        off={!micOn}
        onClick={onToggleMic}
      >
        {micOn ? <Mic /> : <MicOff />}
      </RoundButton>
      <RoundButton
        label={camOn ? "Turn camera off" : "Turn camera on"}
        hint="V"
        off={!camOn}
        onClick={onToggleCam}
      >
        {camOn ? <Video /> : <VideoOff />}
      </RoundButton>
      <div className="mx-0.5 h-7 w-px bg-white/10" aria-hidden />
      <button
        onClick={onHangUp}
        aria-label={hangUpLabel}
        className="flex h-12 cursor-pointer items-center gap-2 rounded-full bg-red-500 px-5 text-sm font-semibold text-white shadow-lg shadow-red-500/30 transition-all duration-150 outline-none hover:bg-red-600 focus-visible:ring-[3px] focus-visible:ring-red-400/60 active:scale-95 sm:h-[52px] [&_svg]:size-5"
      >
        <PhoneOff />
        <span>{hangUpLabel}</span>
      </button>
    </nav>
  );
}
