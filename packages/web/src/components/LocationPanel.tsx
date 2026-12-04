import { MapPin, MapPinOff } from "lucide-react";
import type { GuestLocation, LocationShare } from "@/hooks/useCall";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

// Same glass pill as the status badge it sits next to.
const pill =
  "grid size-[34px] shrink-0 place-items-center rounded-full border border-white/10 bg-zinc-900/70 backdrop-blur-xl outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/60 [&_svg]:size-4";

/** Host: a pin next to "Connected". Lit when the guest shared; opens the map. */
export function HostLocationIndicator({ location }: { location: GuestLocation | null }) {
  if (!location) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            role="img"
            aria-label="Guest hasn't shared their location"
            className={cn(pill, "text-zinc-500")}
          >
            <MapPinOff />
          </span>
        </TooltipTrigger>
        <TooltipContent>Guest hasn't shared their location</TooltipContent>
      </Tooltip>
    );
  }
  const { lat, lng, accuracy } = location;
  const label = `Guest location ${lat.toFixed(4)}, ${lng.toFixed(4)} (±${Math.round(accuracy)} m)`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a
          href={`https://www.google.com/maps?q=${lat},${lng}`}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`${label}. Open map`}
          className={cn(pill, "cursor-pointer text-emerald-300 hover:bg-zinc-800/80")}
        >
          <MapPin />
        </a>
      </TooltipTrigger>
      <TooltipContent>
        <span className="tabular">{label}</span>
        <span className="ml-1.5 text-zinc-400">· Open map</span>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Guest: a pin next to "Connected" showing whether the host can see their
 * location. Green while shared; greyed out (tap to share) when not.
 */
export function GuestLocationIndicator({
  share,
  onShare,
}: {
  share: LocationShare;
  onShare: () => void;
}) {
  if (share === "shared" || share === "pending" || share === "asking") {
    const text =
      share === "asking"
        ? "Waiting for location permission"
        : "Sharing your location with the host";
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            role="img"
            aria-label={text}
            className={cn(
              pill,
              share === "asking" ? "animate-pulse text-zinc-300" : "text-emerald-300",
            )}
          >
            <MapPin />
          </span>
        </TooltipTrigger>
        <TooltipContent>{text}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={onShare}
          aria-label="Location not shared with the host. Share location"
          className={cn(pill, "cursor-pointer text-zinc-500 hover:text-zinc-200")}
        >
          <MapPinOff />
        </button>
      </TooltipTrigger>
      <TooltipContent>Location not shared · Tap to share</TooltipContent>
    </Tooltip>
  );
}
