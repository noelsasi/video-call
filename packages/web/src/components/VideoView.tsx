import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface Props {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  className?: string;
  label: string;
}

/** <video> bound to a MediaStream. playsInline keeps iOS from going fullscreen. */
export function VideoView({ stream, muted, mirrored, className, label }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) el.play().catch(() => {});
  }, [stream]);
  return (
    <video
      ref={ref}
      className={cn("h-full w-full object-cover", mirrored && "mirrored", className)}
      autoPlay
      playsInline
      muted={muted}
      aria-label={label}
    />
  );
}
