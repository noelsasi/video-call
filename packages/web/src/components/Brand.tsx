import { Video } from "lucide-react";
import { cn } from "@/lib/utils";

/** Wordmark used on the landing page and in the call header. */
export function Brand({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span className="grid size-8 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/30">
        <Video className="size-4 text-white" strokeWidth={2.25} />
      </span>
      <span className="text-[15px] font-semibold tracking-tight">Private Call</span>
    </div>
  );
}
