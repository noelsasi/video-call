import { CameraOff, RotateCcw } from "lucide-react";
import type { MediaError } from "@/hooks/useMedia";
import { Button } from "@/components/ui/button";
import { StatusScreen } from "./StatusScreen";

const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua);
const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(ua);
const isFirefox = /firefox|fxios/i.test(ua);

function steps(): string {
  if (isIOS)
    return "Open Settings → Safari (or your browser) → Camera and Microphone → Allow, then come back.";
  if (isSafari)
    return "In the menu bar choose Safari → Settings for This Website, and set Camera and Microphone to Allow.";
  if (isFirefox)
    return "Click the camera icon in the address bar, remove the block, then try again.";
  return "Click the camera icon (or the lock) in the address bar and set Camera and Microphone to Allow.";
}

export function PermissionHelp({ error, onRetry }: { error: MediaError | null; onRetry(): void }) {
  const description =
    error === "not-found"
      ? "We couldn't find a camera or microphone. Connect one and try again."
      : error === "in-use"
        ? "Your camera or microphone is being used by another app. Close it and try again."
        : `The call needs your camera and microphone. ${steps()}`;
  return (
    <StatusScreen
      icon={CameraOff}
      tone="warning"
      title="Camera or microphone unavailable"
      description={description}
    >
      <Button size="lg" onClick={onRetry}>
        <RotateCcw /> Try again
      </Button>
    </StatusScreen>
  );
}
