import type { GuestLocation } from "../hooks/useCall";

/** Host view: the guest's shared location, with a map link. */
export function HostLocationPanel({ location }: { location: GuestLocation | null }) {
  if (!location) {
    return (
      <div className="loc-panel" role="note">
        <span className="muted small">Other person's location: not shared.</span>
      </div>
    );
  }
  const { lat, lng, accuracy } = location;
  const maps = `https://www.google.com/maps?q=${lat},${lng}`;
  return (
    <div className="loc-panel">
      <span className="small">
        Other person is near {lat.toFixed(4)}, {lng.toFixed(4)} (±{Math.round(accuracy)} m)
      </span>
      <a className="btn btn-small" href={maps} target="_blank" rel="noreferrer noopener">
        Open map
      </a>
    </div>
  );
}

type Share = "idle" | "sharing" | "shared" | "denied";

/**
 * Guest view: a clear, visible notice that the host can see their location,
 * with an explicit opt-in. Nothing is sent unless the guest taps Share.
 */
export function GuestLocationBanner({ share, onShare }: { share: Share; onShare: () => void }) {
  if (share === "shared") {
    return (
      <div className="loc-banner" role="note">
        <span className="small">You shared your location with the host.</span>
      </div>
    );
  }
  return (
    <div className="loc-banner" role="note">
      <span className="small">
        The host can see your location if you share it.
        {share === "denied" && " Location access was blocked."}
      </span>
      <button className="btn btn-small" onClick={onShare} disabled={share === "sharing"}>
        {share === "sharing" ? "Sharing…" : "Share location"}
      </button>
    </div>
  );
}
