"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

/** Progressive copy control for the selectable, server-rendered channel command. */
export function ChannelCommandCopy({
  command,
  channelName,
}: {
  command: string;
  channelName: string;
}) {
  const [mounted, setMounted] = useState(false);
  const [result, setResult] = useState<"idle" | "success" | "failure">("idle");

  useEffect(() => {
    const enable = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(enable);
  }, []);

  async function handleCopy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(command);
      setResult("success");
    } catch {
      setResult("failure");
    }
  }

  const buttonName = result === "success"
    ? `${channelName} command copied`
    : result === "failure"
      ? `Copy ${channelName} command failed`
      : `Copy ${channelName} command`;

  return (
    <div className="install-channel-copy-row">
      <button
        type="button"
        className="install-command-copy install-channel-copy"
        onClick={handleCopy}
        disabled={!mounted}
        aria-label={buttonName}
      >
        {result === "success" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        <span>{result === "success" ? "Copied" : "Copy command"}</span>
      </button>
      <span className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {result === "success"
          ? `${channelName} command copied to clipboard.`
          : result === "failure"
            ? `Could not copy the ${channelName} command. Select and copy the command above.`
            : ""}
      </span>
    </div>
  );
}
