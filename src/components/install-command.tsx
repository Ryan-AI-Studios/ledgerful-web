"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { SOURCE_INSTALL_COMMAND, SOURCE_TOOLCHAIN_URL } from "@/lib/content/install";

type CopyStatus = "idle" | "success" | "failure";

const COPY_FAILED_MESSAGE = "Copy failed. Select the command and copy it.";

/**
 * The install guide renders the source command as selectable text. The copy
 * button stays disabled until the client handler is attached (WEB-0023).
 */
export function InstallCommand({
  showToolchainGuidance = false,
}: { showToolchainGuidance?: boolean } = {}) {
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<CopyStatus>("idle");
  // Hydration guard: the copy button must not be clickable/focusable-as-
  // active before the client-side handler is attached. See the doc comment
  // above.
  const [mounted, setMounted] = useState(false);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => {
    // Deferred via setTimeout(0), matching the existing ThemeToggle
    // hydration-guard pattern, avoids the synchronous setState-in-effect
    // lint rule while still flipping to enabled on the very next tick after
    // mount (imperceptible to a real user).
    const enable = window.setTimeout(() => setMounted(true), 0);
    return () => {
      window.clearTimeout(enable);
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    };
  }, []);

  async function handleCopy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(SOURCE_INSTALL_COMMAND);
      setCopied(true);
      setStatus("success");
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => {
        setCopied(false);
        setStatus((current) => (current === "success" ? "idle" : current));
        resetTimer.current = null;
      }, 2000);
    } catch {
      // Clipboard access can be blocked. The command remains selectable.
      if (resetTimer.current !== null) {
        window.clearTimeout(resetTimer.current);
        resetTimer.current = null;
      }
      setCopied(false);
      setStatus("failure");
    }
  }

  const copyLabel = !mounted
    ? "Copy install command (enabling)"
    : copied
      ? "Install command copied"
      : "Copy install command";

  const statusMessage =
    status === "failure"
      ? COPY_FAILED_MESSAGE
      : status === "success"
        ? "Install command copied to clipboard."
        : "";

  return (
    <div className="install-command install-command--expanded">
      {showToolchainGuidance ? (
        <p className="install-command-guidance">
          Before running this command, replace <code>VERSION</code> with the Rust toolchain channel in{" "}
          <a
            href={SOURCE_TOOLCHAIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-link"
          >
            rust-toolchain.toml
          </a>.
        </p>
      ) : null}
      <div className="terminal-window annotated">
        <div className="terminal-bar" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <pre>
          <code>{SOURCE_INSTALL_COMMAND}</code>
        </pre>
        <div className="terminal-annotation">
          <span className="terminal-caption">install · cargo · source build</span>
          <button
            type="button"
            className="install-command-copy"
            onClick={handleCopy}
            disabled={!mounted}
            aria-label={copyLabel}
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>
      <p
        className={status === "failure" ? "copy-status" : "visually-hidden"}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {statusMessage}
      </p>
    </div>
  );
}
