import { useCallback, useEffect, useRef, useState } from "react";

const CONSTRAINTS: MediaStreamConstraints = {
  video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};

export type MediaError = "denied" | "not-found" | "in-use" | "unknown";

function classify(err: unknown): MediaError {
  const name = (err as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "not-found";
  if (name === "NotReadableError" || name === "AbortError") return "in-use";
  return "unknown";
}

/** Camera + mic. `request()` must be called from a user gesture (the Join click). */
export function useMedia() {
  const streamRef = useRef<MediaStream | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);

  const request = useCallback(async (): Promise<MediaStream | MediaError> => {
    const live = streamRef.current;
    if (live && live.getTracks().every((t) => t.readyState === "live")) return live;
    try {
      const s = await navigator.mediaDevices.getUserMedia(CONSTRAINTS);
      streamRef.current = s;
      setStream(s);
      setMicOn(true);
      setCamOn(true);
      return s;
    } catch (err) {
      return classify(err);
    }
  }, []);

  const toggleMic = useCallback(() => {
    const tracks = streamRef.current?.getAudioTracks() ?? [];
    const next = !tracks.some((t) => t.enabled);
    tracks.forEach((t) => (t.enabled = next));
    setMicOn(next);
  }, []);

  const toggleCam = useCallback(() => {
    const tracks = streamRef.current?.getVideoTracks() ?? [];
    const next = !tracks.some((t) => t.enabled);
    tracks.forEach((t) => (t.enabled = next));
    setCamOn(next);
  }, []);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStream(null);
  }, []);

  useEffect(() => stop, [stop]);

  return { stream, streamRef, micOn, camOn, request, toggleMic, toggleCam, stop };
}
