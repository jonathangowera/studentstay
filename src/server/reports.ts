import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { STATUS_LABEL as APPLICATION_LABEL } from "@/lib/applications/status";
import { bookingBadge, BOOKING_STATES } from "@/lib/bookings/labels";
import { REVIEW_DECISIONS, decisionBadge } from "@/lib/documents/labels";
import { formatKwacha } from "@/lib/format";
import { BED_STATES } from "@/lib/listings/labels";
import { PAYMENT_STATUS, PAYMENT_STATUSES } from "@/lib/payments/labels";
import { median, PAGE_ROWS, periodStart, type Period } from "@/lib/reports/period";
import type { ReportLine } from "@/lib/reports/csv";
import { OPEN_TICKET_STATUSES, TICKET_STATUSES, ticketStatusPill } from "@/lib/tickets/labels";
import { ownerBusinesses, ownerListings } from "./owner";

/**
 * Read-only reports: counts and amounts only, never a name, email, phone number, student number or document detail.
 * Always the person's own session; row-level security decides the rows and the filters below narrow them.
 * Counts use head: true requests. Sums and the median read only the columns they need and page through every row
 * (Supabase returns at most 1,000 per request). If MAX_PAGES is ever reached, the figure says it is based on the
 * rows read, never a silent total.
 */
type Client = SupabaseClient<Database>;

export const MAX_PAGES = 100;

/** money: the value is an amount in kwacha (shown as K1,350 on the page, a plain number in the CSV). */
export type ReportRow = { label: string; value: number | string; money?: boolean };
export type ReportSection = { id: string; title: string; note: string; rows: ReportRow[]; sentence: string };
export type Report = { sections: ReportSection[]; lines: ReportLine[] };

type Page<T> = { data: T[] | null; error: unknown };

/** Every row of a query, page by page. `truncated` is true only if MAX_PAGES was reached. */
export async function readAll<T>(page: (from: number, to: number) => PromiseLike<Page<T>>): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(i * PAGE_ROWS, (i + 1) * PAGE_ROWS - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE_ROWS) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

function truncatedNote(truncated: boolean): string {
  return truncated ? ` Based on the first ${(MAX_PAGES * PAGE_ROWS).toLocaleString("en")} rows only.` : "";
}

function toLines(sections: ReportSection[]): ReportLine[] {
  return sections.flatMap((s) => s.rows.map((r) => ({ section: s.title, label: r.label, value: r.value })));
}

const sum = (xs: readonly number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- owner

export async function ownerReport(supabase: Client, userId: string, period: Period, now: Date = new Date()): Promise<Report> {
  const start = periodStart(period, now);
  const businesses = await ownerBusinesses(supabase, userId);
  const listings = await ownerListings(
    supabase,
    businesses.map((b) => b.id),
  );
  const ids = listings.map((l) => l.id);

  // Beds by state per property: always now. From the one nested read ownerListings already does.
  const bedRows = listings.flatMap((l) => BED_STATES.map((b) => ({ label: `${l.name}: ${b.label}`, value: l.beds[b.state] })));
  const totalBeds = listings.reduce((n, l) => n + Object.values(l.beds).reduce((a, b) => a + b, 0), 0);
  const free = listings.reduce((n, l) => n + l.beds.available, 0);

  const bookingCounts = ids.length
    ? await Promise.all(
        BOOKING_STATES.map(async (s) => {
          let q = supabase.from("bookings").select("id, beds!inner(rooms!inner(listing_id))", { count: "exact", head: true }).in("beds.rooms.listing_id", ids).eq("state", s);
          if (start) q = q.gte("created_at", start);
          const { count, error } = await q;
          if (error) throw error;
          return { label: bookingBadge(s).label, value: count ?? 0 };
        }),
      )
    : BOOKING_STATES.map((s) => ({ label: bookingBadge(s).label, value: 0 }));

  // Payments: row-level security limits them to the owner's private applications and bookings. Only status and amount.
  const payments = await readAll<{ status: string; amount_zmw: number }>((from, to) => {
    let q = supabase.from("payments").select("status, amount_zmw").order("created_at", { ascending: true }).range(from, to);
    if (start) q = q.gte("created_at", start);
    return q as unknown as PromiseLike<Page<{ status: string; amount_zmw: number }>>;
  });
  const payRows = PAYMENT_STATUSES.map((s) => ({ label: PAYMENT_STATUS[s].label, value: payments.rows.filter((p) => p.status === s).length }));
  const received = sum(payments.rows.filter((p) => p.status === "successful").map((p) => Number(p.amount_zmw)));
  const failed = sum(payments.rows.filter((p) => p.status === "failed").map((p) => Number(p.amount_zmw)));

  const ticketCounts = ids.length
    ? await Promise.all(
        TICKET_STATUSES.map(async (s) => {
          let q = supabase.from("maintenance_tickets").select("id", { count: "exact", head: true }).in("listing_id", ids).eq("status", s);
          if (start) q = q.gte("created_at", start);
          const { count, error } = await q;
          if (error) throw error;
          return { status: s, label: ticketStatusPill(s).label, value: count ?? 0 };
        }),
      )
    : TICKET_STATUSES.map((s) => ({ status: s, label: ticketStatusPill(s).label, value: 0 }));

  const bookingsTotal = bookingCounts.reduce((n, r) => n + r.value, 0);
  const openTickets = ticketCounts.filter((r) => OPEN_TICKET_STATUSES.includes(r.status)).reduce((n, r) => n + r.value, 0);

  const sections: ReportSection[] = [
    {
      id: "beds",
      title: "Beds by state",
      note: "Always now, whatever period you choose.",
      rows: bedRows,
      sentence: `${plural(free, "bed")} of ${totalBeds} ${free === 1 ? "is" : "are"} available now across ${plural(listings.length, "property", "properties")}.`,
    },
    { id: "bookings", title: "Bookings by state", note: "Bookings created in the period.", rows: bookingCounts, sentence: `${plural(bookingsTotal, "booking")} in the period.` },
    {
      id: "payments",
      title: "Payments by status",
      note: `Demonstration payments made in the period. No real money moves.${truncatedNote(payments.truncated)}`,
      rows: [...payRows, { label: "Total received", value: received, money: true }, { label: "Total failed", value: failed, money: true }],
      sentence: `${formatKwacha(received)} received and ${formatKwacha(failed)} failed in the period.`,
    },
    { id: "repairs", title: "Repair requests by status", note: "Requests reported in the period.", rows: ticketCounts.map(({ label, value }) => ({ label, value })), sentence: `${plural(openTickets, "request")} still open.` },
  ];
  return { sections, lines: toLines(sections) };
}

// ---------------------------------------------------------------- university administrator

const APPLICATION_STATUSES = Object.keys(APPLICATION_LABEL) as (keyof typeof APPLICATION_LABEL)[];
/** The first change to one of these is the decision, for the median time to decide. */
export const DECIDED = ["approved", "accepted", "declined", "no_eligible_room"] as const;

/** Hours from submitted to the first decision after it, for each application that has both. */
export function hoursToDecide(
  apps: readonly { id: string; submitted_at: string | null }[],
  events: readonly { application_id: string; to_status: string; created_at: string }[],
): number[] {
  const first = new Map<string, string>();
  for (const e of [...events].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if ((DECIDED as readonly string[]).includes(e.to_status) && !first.has(e.application_id)) first.set(e.application_id, e.created_at);
  }
  const out: number[] = [];
  for (const a of apps) {
    const d = first.get(a.id);
    if (!a.submitted_at || !d) continue;
    const h = (Date.parse(d) - Date.parse(a.submitted_at)) / 3_600_000;
    if (h >= 0) out.push(h);
  }
  return out;
}

export async function adminReport(supabase: Client, institutionId: string, period: Period, now: Date = new Date()): Promise<Report> {
  const start = periodStart(period, now);

  const appCounts = await Promise.all(
    APPLICATION_STATUSES.map(async (s) => {
      let q = supabase.from("applications").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).eq("status", s);
      if (start) q = q.gte("created_at", start);
      const { count, error } = await q;
      if (error) throw error;
      return { status: s, label: APPLICATION_LABEL[s], value: count ?? 0 };
    }),
  );
  const by = (s: string) => appCounts.find((a) => a.status === s)?.value ?? 0;

  // Median hours from submitted to decided: ids and times only, every row.
  const apps = await readAll<{ id: string; submitted_at: string | null }>((from, to) => {
    let q = supabase.from("applications").select("id, submitted_at").eq("institution_id", institutionId).not("submitted_at", "is", null).order("id").range(from, to);
    if (start) q = q.gte("created_at", start);
    return q as unknown as PromiseLike<Page<{ id: string; submitted_at: string | null }>>;
  });
  const events = await readAll<{ application_id: string; to_status: string; created_at: string }>(
    (from, to) =>
      supabase
        .from("application_events")
        .select("application_id, to_status, created_at, applications!inner(institution_id)")
        .eq("applications.institution_id", institutionId)
        .in("to_status", [...DECIDED])
        .order("id")
        .range(from, to) as unknown as PromiseLike<Page<{ application_id: string; to_status: string; created_at: string }>>,
  );
  const hours = hoursToDecide(apps.rows, events.rows);
  const med = median(hours);
  const medText = med === null ? "No decided applications yet" : `${Math.round(med * 10) / 10}`;

  const docCounts = await Promise.all(
    REVIEW_DECISIONS.map(async (d) => {
      let q = supabase.from("documents").select("id, applications!inner(institution_id)", { count: "exact", head: true }).eq("applications.institution_id", institutionId).eq("review_decision", d);
      if (start) q = q.gte("created_at", start);
      const { count, error } = await q;
      if (error) throw error;
      return { label: decisionBadge(d).label, value: count ?? 0 };
    }),
  );

  const { data: hostels, error: hostelError } = await supabase.from("listings").select("id").eq("institution_id", institutionId);
  if (hostelError) throw hostelError;
  const hostelIds = (hostels ?? []).map((h) => h.id);
  const repairCounts = hostelIds.length
    ? await Promise.all(
        TICKET_STATUSES.map(async (s) => {
          let q = supabase.from("maintenance_tickets").select("id", { count: "exact", head: true }).in("listing_id", hostelIds).eq("status", s);
          if (start) q = q.gte("created_at", start);
          const { count, error } = await q;
          if (error) throw error;
          return { label: ticketStatusPill(s).label, value: count ?? 0 };
        }),
      )
    : TICKET_STATUSES.map((s) => ({ label: ticketStatusPill(s).label, value: 0 }));

  const deposits = await readAll<{ status: string; amount_zmw: number }>((from, to) => {
    let q = supabase
      .from("payments")
      .select("status, amount_zmw, applications!inner(institution_id)")
      .eq("applications.institution_id", institutionId)
      .eq("purpose", "deposit")
      .order("created_at", { ascending: true })
      .range(from, to);
    if (start) q = q.gte("created_at", start);
    return q as unknown as PromiseLike<Page<{ status: string; amount_zmw: number }>>;
  });
  const depositRows = PAYMENT_STATUSES.flatMap((s) => {
    const rows = deposits.rows.filter((p) => p.status === s);
    return [
      { label: `${PAYMENT_STATUS[s].label}: count`, value: rows.length },
      { label: `${PAYMENT_STATUS[s].label}: amount`, value: sum(rows.map((p) => Number(p.amount_zmw))), money: true },
    ];
  });
  const paid = sum(deposits.rows.filter((p) => p.status === "successful").map((p) => Number(p.amount_zmw)));
  const appsTotal = appCounts.reduce((n, r) => n + r.value, 0);

  const sections: ReportSection[] = [
    {
      id: "applications",
      title: "Applications by status",
      note: "Applications to your institution created in the period.",
      rows: appCounts.map(({ label, value }) => ({ label, value })),
      sentence: `${plural(appsTotal, "application")} in the period.`,
    },
    {
      id: "outcomes",
      title: "Outcomes",
      note: `Allocated means approved by an administrator. Decided means the first change to approved, accepted, declined or no eligible room.${truncatedNote(apps.truncated || events.truncated)}`,
      rows: [
        { label: "Allocated (approved)", value: by("approved") },
        { label: "Accepted by the owner", value: by("accepted") },
        { label: "Declined", value: by("declined") },
        { label: "No eligible room", value: by("no_eligible_room") },
        { label: "Median hours from submitted to decided", value: medText },
      ],
      sentence: med === null ? "No application has been decided in the period yet." : `Half of the decided applications were decided within ${medText} hours of being submitted.`,
    },
    {
      id: "documents",
      title: "Documents by review decision",
      note: "Documents on your institution's applications uploaded in the period.",
      rows: docCounts,
      sentence: `${plural(docCounts.find((d) => d.label === decisionBadge("pending").label)?.value ?? 0, "document")} waiting for review.`,
    },
    {
      id: "repairs",
      title: "Repairs at your hostels by status",
      note: "Requests reported in the period at hostels your institution runs.",
      rows: repairCounts,
      sentence: `${plural(repairCounts.reduce((n, r) => n + r.value, 0), "request")} in the period.`,
    },
    {
      id: "deposits",
      title: "Deposits by status",
      note: `Demonstration deposits on your institution's applications in the period. No real money moves.${truncatedNote(deposits.truncated)}`,
      rows: depositRows,
      sentence: `${formatKwacha(paid)} in successful demonstration deposits.`,
    },
  ];
  return { sections, lines: toLines(sections) };
}
