"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

type FormStatus =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; message: string }
  | { kind: "error"; message: string; invalidField: boolean };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function WaitlistForm() {
  const [status, setStatus] = useState<FormStatus>({ kind: "idle" });
  const emailInputRef = useRef<HTMLInputElement>(null);
  const successRef = useRef<HTMLParagraphElement>(null);
  const isSending = useRef(false);

  // The confirmation replaces the form, which drops focus from its button.
  // Move focus only when nothing else holds it.
  useEffect(() => {
    if (status.kind !== "success") return;
    if (document.activeElement && document.activeElement !== document.body) return;
    successRef.current?.focus();
  }, [status.kind]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSending.current) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const email = String(formData.get("email") ?? "").trim();
    const website = String(formData.get("website") ?? "").trim();

    if (!email) {
      setStatus({
        kind: "error",
        message: "Please enter your email address.",
        invalidField: true,
      });
      emailInputRef.current?.focus();
      return;
    }

    if (!EMAIL_PATTERN.test(email)) {
      setStatus({
        kind: "error",
        message: "Please enter a valid email address.",
        invalidField: true,
      });
      emailInputRef.current?.focus();
      return;
    }

    isSending.current = true;
    setStatus({ kind: "submitting" });

    try {
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, website, designPartner: false }),
      });

      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };

      if (response.ok && body.ok) {
        setStatus({
          kind: "success",
          message:
            body.message ??
            "Thanks. Check your email to confirm your subscription to product updates.",
        });
        return;
      }

      const message =
        body.message ?? "Something went wrong. Please try again.";
      // 422 means the mail service refused this address, so it is a field error.
      const invalidField = response.status === 422;
      setStatus({ kind: "error", message, invalidField });
      const active = document.activeElement;
      if (invalidField && (!active || active === document.body || form.contains(active))) {
        emailInputRef.current?.focus();
      }
    } catch {
      setStatus({
        kind: "error",
        message: "We could not submit your request. Please try again.",
        invalidField: false,
      });
    } finally {
      isSending.current = false;
    }
  }

  function handleEmailChange() {
    if (status.kind === "error") setStatus({ kind: "idle" });
  }

  const isError = status.kind === "error";

  return (
    <div>
      {status.kind === "success" ? (
        <p ref={successRef} className="waitlist-message" role="status" tabIndex={-1}>
          {status.message}
        </p>
      ) : (
        <form
          action="/api/waitlist"
          method="post"
          noValidate
          className="waitlist-form"
          onSubmit={handleSubmit}
        >
          <div className="waitlist-field">
            <label htmlFor="waitlist-email">Email address</label>
            <input
              ref={emailInputRef}
              id="waitlist-email"
              type="email"
              name="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              onChange={handleEmailChange}
              aria-invalid={isError && status.invalidField ? true : undefined}
              aria-describedby={isError ? "waitlist-error" : undefined}
            />
          </div>

          <input
            type="text"
            name="website"
            aria-hidden="true"
            tabIndex={-1}
            autoComplete="off"
            className="web-waitlist-honeypot"
          />

          {isError ? (
            <p id="waitlist-error" className="waitlist-message" role="alert">
              {status.message}
            </p>
          ) : null}

          <button
            type="submit"
            className="waitlist-submit"
            aria-disabled={status.kind === "submitting" ? true : undefined}
          >
            {status.kind === "submitting" ? "Submitting…" : "Get updates"}
          </button>

          <p className="waitlist-caveat">
            Product updates and changelog announcements. Double opt-in: you
            confirm from your inbox.
          </p>
        </form>
      )}
    </div>
  );
}
