import { useCallback, useEffect, useRef, useState } from "react";

export type Facing = "user" | "environment";

const VIDEO: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 } };
const AUDIO: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export type MediaError = "denied" | "not-found" | "in-use" | "unknown";

function classify(err: unknown): MediaError {
  const name = (err as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "not-found";
  if (name === "NotReadableError" || name === "AbortError") return "in-use";
  return "unknown";
}

/** Open just a camera facing the given way (exact first, then as a preference). */
async function openCamera(facing: Facing): Promise<MediaStreamTrack> {
  const attempts: MediaTrackConstraints[] = [
    { ...VIDEO, facingMode: { exact: facing } },
    { ...VIDEO, facingMode: facing },
  ];
  let lastErr: unknown;
  for (const video of attempts) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video });
      const track = s.getVideoTracks()[0];
      if (track) return track;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error("No camera");
}

/** Camera + mic. `request()` must be called from a user gesture (the Join click). */
export function useMedia() {
  const streamRef = useRef<MediaStream | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const camOnRef = useRef(true);
  const [facing, setFacing] = useState<Facing>("user");
  const [canFlip, setCanFlip] = useState(false);
  const flipping = useRef(false);

  const request = useCallback(async (): Promise<MediaStream | MediaError> => {
    const live = streamRef.current;
    if (live && live.getTracks().every((t) => t.readyState === "live")) return live;
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { ...VIDEO, facingMode: "user" },
        audio: AUDIO,
      });
      streamRef.current = s;
      setStream(s);
      setMicOn(true);
      setCamOn(true);
      camOnRef.current = true;
      setFacing("user");
      // Device labels/counts are only reliable once permission is granted.
      navigator.mediaDevices
        .enumerateDevices()
        .then((d) => setCanFlip(d.filter((x) => x.kind === "videoinput").length > 1))
        .catch(() => setCanFlip(false));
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
    camOnRef.current = next;
    setCamOn(next);
  }, []);

  /**
   * Switch between the front and back camera. Returns the new video track (so
   * the caller can swap it into the peer connection), or null if it failed.
   * The current camera is released first: many phones can't open two at once.
   */
  const flipCamera = useCallback(async (): Promise<MediaStreamTrack | null> => {
    const s = streamRef.current;
    if (!s || flipping.current) return null;
    flipping.current = true;
    const next: Facing = facing === "user" ? "environment" : "user";
    const old = s.getVideoTracks()[0];
    old?.stop();
    try {
      let track: MediaStreamTrack;
      try {
        track = await openCamera(next);
      } catch {
        // Couldn't open the other camera: put the original one back.
        track = await openCamera(facing);
        swapTrack(s, old, track);
        return track;
      }
      swapTrack(s, old, track);
      setFacing(next);
      return track;
    } catch {
      return null;
    } finally {
      flipping.current = false;
    }

    function swapTrack(
      stream: MediaStream,
      prev: MediaStreamTrack | undefined,
      t: MediaStreamTrack,
    ) {
      t.enabled = camOnRef.current;
      if (prev) stream.removeTrack(prev);
      stream.addTrack(t);
      // A new MediaStream object makes the preview <video> pick up the new track.
      setStream(new MediaStream(stream.getTracks()));
    }
  }, [facing]);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStream(null);
  }, []);

  useEffect(() => stop, [stop]);

  return {
    stream,
    streamRef,
    micOn,
    camOn,
    facing,
    canFlip,
    request,
    toggleMic,
    toggleCam,
    flipCamera,
    stop,
  };
}
