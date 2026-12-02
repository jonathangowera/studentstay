"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { endIdleSession, signOut } from "@/app/actions/sign-out";
import { Icon } from "@/components/ui/Icon";
import { ACTIVITY_PATH } from "@/lib/session/cookie";
import { endedSignInUrl } from "@/lib/session/messages";
import { clockText, createSessionTimer, spokenRemaining, type PingResult, type SessionTimer, type SharedClock, type TimerView } from "@/lib/session/timer";

const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "touchstart", "wheel"] as const;
const SHARED_KEY = "studentstay.lastActivity";

/** The last recorded activity, shared between tabs. Storage can be blocked: the timer then works per tab. */
const shared: SharedClock = {
  read: () => {
    const v = Number(window.localStorage.getItem(SHARED_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  },
  write: (at) => window.localStorage.setItem(SHARED_KEY, String(at)),
};

async function ping(): Promise<PingResult> {
  try {
    const res = await fetch(ACTIVITY_PATH, { method: "POST", credentials: "same-origin", cache: "no-store" });
    if (res.status === 204) return "ok";
    if (res.status === 401) return "ended";
    return "failed";
  } catch {
    return "failed";
  }
}

const here = () => window.location.pathname + window.location.search;

/**
 * Warns 2 minutes before the idle limit, in a native <dialog>. "Stay signed in" pings the server and puts focus back
 * where it was; "Sign out now" signs out. Escape does not dismiss it: focus moves to "Stay signed in". At zero the
 * session is ended and the browser goes to /sign-in?reason=idle. The server enforces the limits on its own; this
 * only warns.
 */
export function SessionWarning({ idleMs }: { idleMs: number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stayButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const timer = useRef<SessionTimer | null>(null);
  const [view, setView] = useState<TimerView>({ phase: "quiet", remainingMs: idleMs });
  const [problem, setProblem] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = createSessionTimer({
      idleMs,
      now: Date.now,
      ping,
      onChange: setView,
      onExpire: () => {
        const next = here();
        // The action signs out and redirects. If it cannot be reached, go to the same page anyway: the proxy ends the
        // session on the server once its own limit passes.
        startTransition(() => {
          endIdleSession(next).catch(() => window.location.assign(endedSignInUrl("idle", next)));
        });
      },
      onEnded: () => window.location.assign(endedSignInUrl("idle", here())),
      shared,
    });
    timer.current = t;
    t.start();
    const onActivity = () => t.activity();
    const onVisible = () => {
      if (document.visibilityState === "visible") t.tick();
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener("visibilitychange", onVisible);
      t.stop();
    };
  }, [idleMs]);

  const warning = view.phase === "warning";
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (warning && !d.open) {
      returnTo.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      setProblem(false);
      d.showModal();
      stayButton.current?.focus();
    } else if (!warning && d.open) {
      d.close();
    }
  }, [warning]);

  async function stay() {
    if (!timer.current || busy) return;
    setBusy(true);
    const result = await timer.current.stay();
    setBusy(false);
    if (result === "failed") setProblem(true);
  }

  const minutes = Math.round(idleMs / 60_000);

  return (
    <dialog
      ref={dialog}
      className="dlg"
      aria-labelledby="sw-h"
      aria-describedby="sw-d"
      // Escape must not dismiss the warning silently. Browsers that know closedby ignore Escape; the others fire cancel.
      {...{ closedby: "none" }}
      onCancel={(e) => {
        e.preventDefault();
        stayButton.current?.focus();
      }}
      onClose={() => {
        const d = dialog.current;
        // Closed some other way while the warning still applies: show it again.
        if (d && timer.current && view.phase === "warning" && !busy) {
          requestAnimationFrame(() => {
            if (!d.open && view.phase === "warning") d.showModal();
          });
          return;
        }
        const back = returnTo.current;
        returnTo.current = null;
        if (back && back.isConnected) back.focus();
      }}
    >
      <div className="dlg-h">
        <h2 id="sw-h">You will be signed out soon</h2>
      </div>
      <div className="dlg-b">
        <p id="sw-d">
          You have not used StudentStay for a while. We sign you out after {minutes} minutes without activity, so nobody else can use your account on this
          device.
        </p>
        <p className="sw-clock">
          <Icon name="clock" />
          <span>Time left</span>
          <span role="timer" aria-hidden="true" className="sw-time">
            {clockText(view.remainingMs)}
          </span>
        </p>
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {warning ? spokenRemaining(view.remainingMs) : ""}
        </p>
        {problem ? (
          <p className="sw-problem" role="alert">
            <Icon name="alert" />
            <span>We could not reach StudentStay. Check your connection and try again.</span>
          </p>
        ) : null}
      </div>
      <div className="dlg-f">
        <form action={signOut}>
          <button className="btn" type="submit">
            <Icon name="logout" />
            <span>Sign out now</span>
          </button>
        </form>
        <button ref={stayButton} className="btn primary" type="button" onClick={stay} aria-disabled={busy}>
          <Icon name="check" />
          <span>{busy ? "Checking…" : "Stay signed in"}</span>
        </button>
      </div>
    </dialog>
  );
}
