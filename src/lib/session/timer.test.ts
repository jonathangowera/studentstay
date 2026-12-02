import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clockText, createSessionTimer, spokenRemaining, warningLead, type PingResult, type SharedClock, type TimerView } from "./timer";

const MIN = 60_000;
const IDLE = 30 * MIN;
const T0 = Date.UTC(2026, 11, 2, 8, 0, 0);

function setup(opts: { ping?: () => Promise<PingResult>; shared?: SharedClock; idleMs?: number } = {}) {
  const views: TimerView[] = [];
  const onExpire = vi.fn();
  const onEnded = vi.fn();
  const ping = vi.fn(opts.ping ?? (async () => "ok" as PingResult));
  const timer = createSessionTimer({
    idleMs: opts.idleMs ?? IDLE,
    now: () => Date.now(),
    ping,
    onChange: (v) => views.push(v),
    onExpire,
    onEnded,
    shared: opts.shared,
  });
  timer.start();
  const last = () => views[views.length - 1];
  return { timer, views, last, onExpire, onEnded, ping };
}

/** Lets the awaited ping settle. */
const settle = () => vi.advanceTimersByTimeAsync(0);

function memoryClock(): SharedClock & { value: number | null } {
  const c = {
    value: null as number | null,
    read: () => c.value,
    write: (at: number) => {
      c.value = at;
    },
  };
  return c;
}

beforeEach(() => vi.useFakeTimers({ now: T0 }));
afterEach(() => vi.useRealTimers());

describe("session timer", () => {
  it("counts from a minute before the page load, so the warning is never late", () => {
    const { last } = setup();
    expect(last()).toEqual({ phase: "quiet", remainingMs: IDLE - MIN });
  });

  it("shows the warning 2 minutes before the limit and counts down each second", () => {
    const { views, last, onExpire } = setup();
    vi.advanceTimersByTime(IDLE - MIN - 2 * MIN - 1000);
    expect(last().phase).toBe("quiet");
    vi.advanceTimersByTime(1000);
    expect(last()).toEqual({ phase: "warning", remainingMs: 2 * MIN });
    const before = views.length;
    vi.advanceTimersByTime(5000);
    expect(views.slice(before).map((v) => v.remainingMs)).toEqual([119_000, 118_000, 117_000, 116_000, 115_000]);
    expect(onExpire).not.toHaveBeenCalled();
  });

  it("calls onExpire once at zero and stops", () => {
    const { onExpire, ping } = setup();
    vi.advanceTimersByTime(IDLE - MIN - 1000);
    expect(onExpire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(onExpire).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10 * MIN);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(ping).not.toHaveBeenCalled();
  });

  it("Stay signed in pings the server and starts the full time again", async () => {
    const { timer, last, ping } = setup();
    vi.advanceTimersByTime(IDLE - 2 * MIN);
    expect(last().phase).toBe("warning");
    await expect(timer.stay()).resolves.toBe("ok");
    expect(ping).toHaveBeenCalledTimes(1);
    expect(last()).toEqual({ phase: "quiet", remainingMs: IDLE });
  });

  it("keeps the warning open and says so when Stay signed in cannot reach the server", async () => {
    const { timer, last } = setup({ ping: async () => "failed" });
    vi.advanceTimersByTime(IDLE - 2 * MIN);
    await expect(timer.stay()).resolves.toBe("failed");
    expect(last().phase).toBe("warning");
  });

  it("goes to sign in (onEnded) when the server answers 401", async () => {
    const { timer, onEnded, onExpire } = setup({ ping: async () => "ended" });
    vi.advanceTimersByTime(IDLE - 2 * MIN);
    await timer.stay();
    expect(onEnded).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(IDLE);
    expect(onExpire).not.toHaveBeenCalled();
  });

  it("goes to sign in when a routine activity ping gets 401, not silently", async () => {
    const { timer, onEnded } = setup({ ping: async () => "ended" });
    vi.advanceTimersByTime(MIN);
    timer.activity();
    await settle();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("pings on page activity at most once a minute, and that activity resets the timer", async () => {
    const { timer, ping } = setup();
    timer.activity();
    expect(ping).not.toHaveBeenCalled(); // the page load itself was a request
    vi.advanceTimersByTime(MIN);
    timer.activity();
    timer.activity();
    await settle();
    expect(ping).toHaveBeenCalledTimes(1);
    expect(timer.snapshot()).toEqual({ phase: "quiet", remainingMs: IDLE });
    vi.advanceTimersByTime(30_000);
    timer.activity();
    await settle();
    expect(ping).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    timer.activity();
    await settle();
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it("ignores page activity while the warning is open: only Stay signed in counts", async () => {
    const { timer, ping, last } = setup();
    vi.advanceTimersByTime(IDLE - 2 * MIN);
    timer.activity();
    await settle();
    expect(ping).not.toHaveBeenCalled();
    expect(last().phase).toBe("warning");
  });

  it("does not reset on a failed activity ping", async () => {
    const { timer } = setup({ ping: async () => "failed" });
    vi.advanceTimersByTime(5 * MIN);
    timer.activity();
    await settle();
    expect(timer.snapshot().remainingMs).toBe(IDLE - 6 * MIN);
  });

  it("stays signed in when another tab was active, and closes the warning", () => {
    const clock = memoryClock();
    const { last, onExpire } = setup({ shared: clock });
    vi.advanceTimersByTime(IDLE - 2 * MIN);
    expect(last().phase).toBe("warning");
    clock.value = Date.now(); // another tab pinged now
    vi.advanceTimersByTime(1000);
    expect(last()).toEqual({ phase: "quiet", remainingMs: IDLE - 1000 });
    vi.advanceTimersByTime(10 * MIN);
    expect(onExpire).not.toHaveBeenCalled();
  });

  it("shares its own pings with other tabs and ignores a time far in the future", async () => {
    const clock = memoryClock();
    const { timer } = setup({ shared: clock });
    vi.advanceTimersByTime(MIN);
    timer.activity();
    await settle();
    expect(clock.value).toBe(T0 + MIN);
    clock.value = Date.now() + 60 * MIN;
    vi.advanceTimersByTime(1000);
    expect(timer.snapshot().remainingMs).toBe(IDLE - 1000);
  });

  it("keeps working when storage throws", () => {
    const broken: SharedClock = {
      read: () => {
        throw new Error("blocked");
      },
      write: () => {
        throw new Error("blocked");
      },
    };
    const { onExpire } = setup({ shared: broken });
    vi.advanceTimersByTime(IDLE);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("does not re-render each second while quiet", () => {
    const { views } = setup();
    vi.advanceTimersByTime(10 * MIN);
    expect(views).toHaveLength(1);
  });

  it("stop() ends everything", () => {
    const { timer, onExpire } = setup();
    timer.stop();
    vi.advanceTimersByTime(2 * IDLE);
    expect(onExpire).not.toHaveBeenCalled();
  });

  it("warns half way for a very short limit", () => {
    expect(warningLead(IDLE)).toBe(2 * MIN);
    expect(warningLead(2 * MIN)).toBe(MIN);
  });
});

describe("countdown text", () => {
  it("shows minutes and seconds", () => {
    expect(clockText(120_000)).toBe("2:00");
    expect(clockText(65_001)).toBe("1:06");
    expect(clockText(9_000)).toBe("0:09");
    expect(clockText(-5)).toBe("0:00");
  });

  it("speaks in steps, not every second", () => {
    expect(spokenRemaining(120_000)).toBe("You will be signed out in 2 minutes.");
    expect(spokenRemaining(119_000)).toBe("You will be signed out in 2 minutes.");
    expect(spokenRemaining(90_000)).toBe("You will be signed out in 1 minute 30 seconds.");
    expect(spokenRemaining(61_000)).toBe("You will be signed out in 1 minute 30 seconds.");
    expect(spokenRemaining(60_000)).toBe("You will be signed out in 1 minute.");
    expect(spokenRemaining(31_000)).toBe("You will be signed out in 1 minute.");
    expect(spokenRemaining(30_000)).toBe("You will be signed out in 30 seconds.");
    expect(spokenRemaining(11_000)).toBe("You will be signed out in 20 seconds.");
    expect(spokenRemaining(10_000)).toBe("You will be signed out in a few seconds.");
  });
});
