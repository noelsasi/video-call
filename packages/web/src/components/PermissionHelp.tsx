import type { MediaError } from "../hooks/useMedia";

const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua);
const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(ua);
const isFirefox = /firefox|fxios/i.test(ua);

function steps(): string {
  if (isIOS)
    return "Open Settings → Safari (or your browser) → Camera and Microphone → Allow, then come back.";
  if (isSafari)
    return "In the menu bar choose Safari → Settings for This Website, set Camera and Microphone to Allow.";
  if (isFirefox)
    return "Click the camera icon in the address bar and remove the block, then try again.";
  return "Click the camera icon (or the lock) in the address bar, set Camera and Microphone to Allow.";
}

export function PermissionHelp({ error, onRetry }: { error: MediaError | null; onRetry(): void }) {
  const message =
    error === "not-found"
      ? "We couldn't find a camera or microphone. Plug one in and try again."
      : error === "in-use"
        ? "Your camera or microphone is being used by another app. Close it and try again."
        : `We need your camera and microphone for the call. ${steps()}`;
  return (
    <div className="card">
      <h2>Camera or microphone unavailable</h2>
      <p className="muted">{message}</p>
      <button className="btn btn-primary" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
