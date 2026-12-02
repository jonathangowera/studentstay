import { REFRESH_EVERY_MS } from "./decide";
import { WARNING_MS } from "./limits";

/**
 * The browser side of the idle limit, without React, so it can be tested with fake timers.
 *
 * The server only learns about activity from requests, and it rewrites the cookie at most once a minute. So the
 * timer counts from the last moment the server certainly recorded activity: the page load minus a minute, or the
 * exact start of the last successful ping. The warning is then never later than the server's limit.
 *
 * Mouse, key and touch activity pings the server at most once a minute. While the warning is open, only "Stay
 * signed in" counts. Other tabs share the last recorded activity through `shared` (localStorage in the browser), so
 * activity in one tab keeps the others signed in.
 */
export const PING_EVERY_MS = 60_000;
export const TICK_MS = 1_000;

export type PingResult = "ok" | "ended" | "failed";
export type TimerView = { phase: "quiet" | "warning"; remainingMs: number };

export type SharedClock = { read(): number | null; write(at: number): void };

export type TimerOptions = {
  idleMs: number;
  now: () => number;
  ping: () => Promise<PingResult>;
  /** Called when the phase changes, and each second while the warning shows (not each second while quiet). */
  onChange: (view: TimerView) => void;
  /** The idle limit was reached in this browser: sign out and go to /sign-in?reason=idle. */
  onExpire: () => void;
  /** The server answered 401: the session already ended. Go to /sign-in?reason=idle. */
  onEnded: () => void;
  shared?: SharedClock;
};

export type SessionTimer = {
  start(): void;
  stop(): void;
  /** Mouse, key or touch activity on the page. */
  activity(): void;
  /** "Stay signed in". Resolves to the ping result. */
  stay(): Promise<PingResult>;
  /** Check now (for example when the tab becomes visible again). */
  tick(): void;
  /** The current state, without waiting for the next change. */
  snapshot(): TimerView;
};

/** The warning shows 2 minutes before the limit, or half way for a very short limit. */
export const warningLead = (idleMs: number) => Math.min(WARNING_MS, Math.floor(idleMs / 2));

export function createSessionTimer(o: TimerOptions): SessionTimer {
  const warnMs = warningLead(o.idleMs);
  let anchor = 0;
  let lastPingAt = 0;
  let pinging = false;
  let done = false;
  let interval: ReturnType<typeof setInterval> | null = null;
  let view: TimerView | null = null;

  const record = (at: number) => {
    if (at <= anchor) return;
    anchor = at;
    try {
      o.shared?.write(at);
    } catch {
      // Storage can be blocked; this tab still works on its own.
    }
  };

  const finish = (then: () => void) => {
    if (done) return;
    done = true;
    if (interval) clearInterval(interval);
    interval = null;
    then();
  };

  const emit = (next: TimerView) => {
    const sameSecond = view && Math.ceil(view.remainingMs / 1000) === Math.ceil(next.remainingMs / 1000);
    if (view && view.phase === next.phase && (next.phase === "quiet" || sameSecond)) return;
    view = next;
    o.onChange(next);
  };

  const tick = () => {
    if (done) return;
    try {
      const other = o.shared?.read();
      if (typeof other === "number" && Number.isFinite(other) && other > anchor && other <= o.now() + REFRESH_EVERY_MS) anchor = other;
    } catch {
      // Ignore blocked storage.
    }
    const remainingMs = anchor + o.idleMs - o.now();
    if (remainingMs <= 0) return finish(o.onExpire);
    emit({ phase: remainingMs <= warnMs ? "warning" : "quiet", remainingMs });
  };

  const ping = async (): Promise<PingResult> => {
    pinging = true;
    const startedAt = o.now();
    lastPingAt = startedAt;
    let result: PingResult;
    try {
      result = await o.ping();
    } catch {
      result = "failed";
    }
    pinging = false;
    if (done) return result;
    if (result === "ok") {
      record(startedAt);
      tick();
    } else if (result === "ended") finish(o.onEnded);
    return result;
  };

  return {
    start() {
      const now = o.now();
      anchor = now - REFRESH_EVERY_MS;
      lastPingAt = now;
      try {
        const other = o.shared?.read();
        if (typeof other === "number" && other > anchor && other <= now + REFRESH_EVERY_MS) anchor = other;
      } catch {
        // Ignore blocked storage.
      }
      interval = setInterval(tick, TICK_MS);
      tick();
    },
    stop() {
      done = true;
      if (interval) clearInterval(interval);
      interval = null;
    },
    activity() {
      if (done || pinging || view?.phase === "warning") return;
      if (o.now() - lastPingAt >= PING_EVERY_MS) void ping();
    },
    async stay() {
      if (done) return "ended";
      if (pinging) return "failed";
      return ping();
    },
    tick,
    snapshot() {
      const remainingMs = Math.max(0, anchor + o.idleMs - o.now());
      return { phase: remainingMs <= warnMs ? "warning" : "quiet", remainingMs };
    },
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "1:05" for the visible countdown. */
export function clockText(ms: number): string {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}

/**
 * The sentence in the live region. It changes in steps (every 30 seconds, then every 10, then once at the end), so
 * a screen reader is told how long is left without reading out every second.
 */
export function spokenRemaining(ms: number): string {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  if (secs <= 10) return "You will be signed out in a few seconds.";
  const step = secs > 30 ? 30 : 10;
  const rounded = Math.ceil(secs / step) * step;
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  const parts = [m ? plural(m, "minute") : "", s ? plural(s, "second") : ""].filter(Boolean).join(" ");
  return `You will be signed out in ${parts}.`;
}
