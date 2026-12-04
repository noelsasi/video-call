import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  icon: LucideIcon;
  tone?: "neutral" | "danger" | "warning";
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}

const tones = {
  neutral: "bg-white/[0.06] text-zinc-200 ring-white/10",
  danger: "bg-red-500/10 text-red-400 ring-red-500/20",
  warning: "bg-amber-500/10 text-amber-400 ring-amber-500/20",
};

/** Centered card for end/terminal states (ended, full, invalid, error). */
export function StatusScreen({
  icon: Icon,
  tone = "neutral",
  title,
  description,
  children,
}: Props) {
  return (
    <main className="bg-aurora relative grid h-full place-items-center overflow-y-auto p-6">
      <div className="bg-grid pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative w-full max-w-md rounded-3xl border border-white/10 bg-card/70 p-8 text-center shadow-2xl backdrop-blur-xl animate-in fade-in-0 zoom-in-95 duration-300">
        <div
          className={cn(
            "mx-auto mb-5 grid size-14 place-items-center rounded-2xl ring-1",
            tones[tone],
          )}
        >
          <Icon className="size-6" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
        )}
        {children && <div className="mt-6 flex flex-col gap-3">{children}</div>}
      </div>
    </main>
  );
}
