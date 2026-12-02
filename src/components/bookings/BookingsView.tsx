import Link from "next/link";
import { ErrorNotice } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusPill } from "@/components/ui/StatusPill";
import { dateRange, earlyCheckInNotice, isCheckInDue, timingText } from "@/lib/bookings/dates";
import { BOOKING_STATES, bookingBadge, type BookingState } from "@/lib/bookings/labels";
import { bookingMoves } from "@/lib/bookings/rules";
import type { TransitionRow } from "@/lib/transitions";
import type { BookingRow, DepositStatus } from "@/server/bookings";
import { BookingActions } from "./BookingActions";

const DEPOSIT: Record<DepositStatus, { label: string; tone: "ok" | "warn" | "bad" | "mute" | "info"; icon: "check-c" | "clock" | "x-c" | "info" | "arrow-l" }> = {
  paid: { label: "Deposit paid", tone: "ok", icon: "check-c" },
  pending: { label: "Deposit pending", tone: "warn", icon: "clock" },
  failed: { label: "Deposit failed", tone: "bad", icon: "x-c" },
  refunded: { label: "Deposit refunded", tone: "info", icon: "arrow-l" },
  none: { label: "No deposit", tone: "mute", icon: "info" },
};

/** The Actions cell: the moves state_transitions allows for this booking and its bed, with the dialog. */
export function actionsCell(bedRows: readonly TransitionRow[], today: string) {
  function Cell(r: BookingRow) {
    return (
      <BookingActions
        booking={{
          id: r.id,
          studentName: r.studentName,
          place: `${r.listingName}, room ${r.roomNumber}, bed ${r.bedLabel}`,
          dates: dateRange(r.startDate, r.endDate),
          earlyNotice: earlyCheckInNotice(r.startDate, today),
        }}
        moves={bookingMoves(bedRows, r.state, r.bedState)}
      />
    );
  }
  return Cell;
}

export type BookingsFilter = { state: BookingState | null; due: boolean };

/** Reads ?state= and ?due=1. Anything else shows all bookings. */
export function parseBookingsFilter(sp: Record<string, string | string[] | undefined>): BookingsFilter {
  const state = typeof sp.state === "string" && (BOOKING_STATES as readonly string[]).includes(sp.state) ? (sp.state as BookingState) : null;
  return { state, due: sp.due === "1" };
}

export function applyBookingsFilter(rows: BookingRow[], f: BookingsFilter, today: string): BookingRow[] {
  if (f.due) return rows.filter((r) => isCheckInDue(r.state, r.startDate, today));
  if (f.state) return rows.filter((r) => r.state === f.state);
  return rows;
}

/**
 * The bookings table shared by /owner/bookings and /admin/bookings. Filter links, a "Check in due" shortcut and empty
 * states. Under 640px each row stacks as a card (no sideways scroll at 360px).
 */
export function BookingsView({
  basePath,
  all,
  filter,
  today,
  errorRef,
  actions,
}: {
  basePath: string;
  all: BookingRow[];
  filter: BookingsFilter;
  today: string;
  errorRef: string | null;
  actions?: (row: BookingRow) => React.ReactNode;
}) {
  const rows = applyBookingsFilter(all, filter, today);
  const dueCount = all.filter((r) => isCheckInDue(r.state, r.startDate, today)).length;
  const current = filter.due ? "Check in due" : filter.state ? bookingBadge(filter.state).label : "All";
  return (
    <>
      <ul className="tabs-links" aria-label="Show bookings">
        <li>
          <Link href={basePath} aria-current={!filter.state && !filter.due ? "page" : undefined}>
            All
          </Link>
        </li>
        <li>
          <Link href={`${basePath}?due=1`} aria-current={filter.due ? "page" : undefined}>
            Check in due ({dueCount})
          </Link>
        </li>
        {BOOKING_STATES.map((s) => (
          <li key={s}>
            <Link href={`${basePath}?state=${s}`} aria-current={!filter.due && filter.state === s ? "page" : undefined}>
              {bookingBadge(s).label}
            </Link>
          </li>
        ))}
      </ul>
      {errorRef ? <ErrorNotice message="We could not load bookings just now. Please try again." reference={errorRef} /> : null}
      {!errorRef ? (
        rows.length ? (
          <section className="card" aria-labelledby="bk-list-h">
            <div className="card-h">
              <div>
                <h2 id="bk-list-h">{current}</h2>
                <p className="sub">
                  {rows.length === 1 ? "1 booking" : `${rows.length} bookings`}, newest first. Dates are calendar days in Central Africa Time.
                </p>
              </div>
            </div>
            <div className="card-b">
              <table className="tbl bk-tbl">
                <caption className="sr-only">{current} bookings</caption>
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Place</th>
                    <th scope="col">Dates</th>
                    <th scope="col">Status</th>
                    {actions ? <th scope="col">Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const b = bookingBadge(r.state);
                    const d = DEPOSIT[r.deposit];
                    return (
                      <tr key={r.id}>
                        <td data-label="Student">
                          <b>{r.studentName}</b>
                          {r.reference ? <span className="muted small block">{r.reference}</span> : null}
                        </td>
                        <td data-label="Place">
                          {r.listingName}
                          <span className="muted small block">
                            Room {r.roomNumber}, bed {r.bedLabel}
                          </span>
                        </td>
                        <td data-label="Dates">
                          {dateRange(r.startDate, r.endDate)}
                          <span className="muted small block">{timingText(r.state, r.startDate, r.endDate, today)}</span>
                        </td>
                        <td data-label="Status">
                          <div className="row">
                            <StatusPill tone={b.tone} icon={b.icon} label={b.label} />
                            <StatusPill tone={d.tone} icon={d.icon} label={d.label} />
                          </div>
                        </td>
                        {actions ? <td data-label="Actions">{actions(r)}</td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <div className="card">
            <EmptyState as="h2" icon="calendar" title={all.length ? "No bookings match this filter." : "No bookings yet."}>
              {all.length ? (
                <Link href={basePath}>Show all bookings</Link>
              ) : (
                "A booking appears here once a student's deposit is paid or an allocation is approved."
              )}
            </EmptyState>
          </div>
        )
      ) : null}
    </>
  );
}
