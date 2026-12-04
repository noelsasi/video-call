import { useState } from "react";
import { Check, Copy, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Read-only invite link with a one-click copy. */
export function ShareLink({ url, className }: { url: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the link stays selectable */
    }
  };
  return (
    <div className={cn("space-y-2", className)}>
      <label htmlFor="share-link" className="text-xs font-medium text-muted-foreground">
        Invite link
      </label>
      <div className="flex items-center gap-2 rounded-xl border border-input bg-white/[0.03] p-1.5 pl-3">
        <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          id="share-link"
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground/90 outline-none"
        />
        <Button
          size="sm"
          variant={copied ? "secondary" : "default"}
          onClick={copy}
          aria-label="Copy invite link"
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}
