import { useState } from "react";

export function ShareLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the link is selectable below */
    }
  };
  return (
    <div className="share">
      <label htmlFor="share-link" className="muted small">
        Send this link to the other person
      </label>
      <div className="share-row">
        <input id="share-link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        <button className="btn" onClick={copy} aria-label="Copy call link">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
