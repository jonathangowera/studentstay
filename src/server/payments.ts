import "server-only";

/**
 * Simulated payment reads. Every query runs as the signed-in person (publishable key + session), so row-level
 * security decides the rows: a student sees their own payments, an owner those on their own properties, a
 * university administrator those on applications of their institution. No service role. Columns are always named.
 */
import type { ApplicationStatus } from "@/lib/applications/status";
import { isUuid } from "@/lib/listings/compare";
import { PAYMENT_STATUSES, type PaymentPurpose, type PaymentStatus } from "@/lib/payments/labels";
import { quoteFromRows, type Quote } from "@/lib/payments/rules";
import { bedPlace, type BedPlace, type Client } from "@/server/applications";
import { managedListings } from "@/server/tickets";

export const PAYMENT_COLUMNS = "id, reference, application_id, booking_id, purpose, amount_zmw, status, method, created_at" as const;

export type Payment = {
  id: string;
  reference: string;
  application_id: string;
  booking_id: string | null;
  purpose: PaymentPurpose;
  amount_zmw: number;
  status: PaymentStatus;
  method: string;
  created_at: string;
};

const toPayment = (p: Omit<Payment, "amount_zmw"> & { amount_zmw: number | string }): Payment => ({ ...p, amount_zmw: Number(p.amount_zmw) });

/** deposit_quote(p_app): which bed waits for the deposit and how much it is. Null when there is nothing to pay. */
export async function depositQuote(supabase: Client, applicationId: string): Promise<Quote | null> {
  const { data, error } = await supabase.rpc("deposit_quote", { p_app: applicationId });
  if (error) throw error;
  return quoteFromRows(data);
}

/** The student's own deposit payments on one application, newest first. */
export async function myDeposits(supabase: Client, studentId: string, applicationId: string): Promise<Pick<Payment, "reference" | "status" | "created_at">[]> {
  const { data, error } = await supabase
    .from("payments")
    .select("reference, status, created_at")
    .eq("payer_id", studentId)
    .eq("application_id", applicationId)
    .eq("purpose", "deposit")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** When an approved university booking expects its deposit (72 hours, stored only, not enforced yet). */
export async function depositDueAt(supabase: Client, applicationId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("bookings")
    .select("deposit_due_at")
    .eq("application_id", applicationId)
    .eq("state", "reserved")
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data?.deposit_due_at ?? null;
}

export type DepositCardData = {
  quote: Quote | null;
  /** The successful deposit, when there is one. */
  paid: { reference: string; at: string } | null;
  /** The hold on an accepted application, or the deposit date on an approved booking. */
  deadline: string | null;
};

/** What the tracker shows about the deposit. Null when the application is not Accepted or Approved. */
export async function depositCard(
  supabase: Client,
  studentId: string,
  app: { id: string; status: ApplicationStatus },
): Promise<DepositCardData | null> {
  if (app.status !== "accepted" && app.status !== "approved") return null;
  const [quote, deposits, due] = await Promise.all([
    depositQuote(supabase, app.id),
    myDeposits(supabase, studentId, app.id),
    app.status === "approved" ? depositDueAt(supabase, app.id) : Promise.resolve(null),
  ]);
  const ok = deposits.find((d) => d.status === "successful");
  return {
    quote,
    paid: ok ? { reference: ok.reference, at: ok.created_at } : null,
    deadline: quote?.holdExpiresAt ?? due,
  };
}

/** References of the given applications, as far as the reader may see them. */
async function applicationReferences(supabase: Client, ids: readonly string[]): Promise<Map<string, string>> {
  const list = [...new Set(ids)].filter(isUuid);
  if (!list.length) return new Map();
  const { data, error } = await supabase.from("applications").select("id, reference").in("id", list);
  if (error) throw error;
  return new Map((data ?? []).map((a) => [a.id, a.reference]));
}

export type StudentPayment = Payment & { applicationReference: string | null };

/** The student's own payments, newest first. */
export async function myPayments(supabase: Client, studentId: string): Promise<StudentPayment[]> {
  const { data, error } = await supabase
    .from("payments")
    .select(PAYMENT_COLUMNS)
    .eq("payer_id", studentId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  const rows = (data ?? []).map(toPayment);
  const refs = await applicationReferences(supabase, rows.map((p) => p.application_id));
  return rows.map((p) => ({ ...p, applicationReference: refs.get(p.application_id) ?? null }));
}

export async function myPaymentCount(supabase: Client, studentId: string): Promise<number> {
  const { count, error } = await supabase.from("payments").select("id", { count: "exact", head: true }).eq("payer_id", studentId);
  if (error) throw error;
  return count ?? 0;
}

export type Receipt = StudentPayment & { place: BedPlace | null };

/** One of the student's own payments, with the bed it confirmed. Null when it is not theirs or does not exist. */
export async function myReceipt(supabase: Client, studentId: string, reference: string): Promise<Receipt | null> {
  const { data, error } = await supabase
    .from("payments")
    .select(PAYMENT_COLUMNS)
    .eq("payer_id", studentId)
    .eq("reference", reference)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const p = toPayment(data);
  const [refs, place] = await Promise.all([applicationReferences(supabase, [p.application_id]), placeOfBooking(supabase, p.booking_id)]);
  return { ...p, applicationReference: refs.get(p.application_id) ?? null, place };
}

async function placeOfBooking(supabase: Client, bookingId: string | null): Promise<BedPlace | null> {
  if (!bookingId) return null;
  const { data, error } = await supabase.from("bookings").select("bed_id").eq("id", bookingId).maybeSingle();
  if (error) throw error;
  return data ? bedPlace(supabase, data.bed_id) : null;
}

// ---------------------------------------------------------------- owner

/** The owner's list also shows why a payment was marked failed. */
export const OWNER_PAYMENT_COLUMNS = `${PAYMENT_COLUMNS}, status_reason` as const;

export type OwnerPayment = Payment & {
  /** Set by Mark failed; cleared by Mark received. */
  status_reason: string | null;
  listingId: string | null;
  listingName: string | null;
  roomNumber: string | null;
  bedLabel: string | null;
  /** Only private applications are in the owner's inbox; university ones show no reference. */
  applicationReference: string | null;
};

/**
 * Where each payment belongs: the booked bed's listing, else the listing of the private application.
 * Owners read bookings, beds and rooms of their own listings, and private applications through the inbox view.
 */
async function placeOfPayments(supabase: Client, rows: readonly Payment[]) {
  const bookingIds = [...new Set(rows.map((p) => p.booking_id).filter((x): x is string => !!x))];
  const appIds = [...new Set(rows.map((p) => p.application_id))];
  const [bk, inbox] = await Promise.all([
    bookingIds.length ? supabase.from("bookings").select("id, bed_id").in("id", bookingIds) : Promise.resolve({ data: [], error: null }),
    appIds.length
      ? supabase.from("private_application_inbox").select("id, reference, listing_id").in("id", appIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (bk.error) throw bk.error;
  if (inbox.error) throw inbox.error;
  const bedIds = [...new Set((bk.data ?? []).map((b) => b.bed_id))];
  const bedsRes = bedIds.length ? await supabase.from("beds").select("id, label, room_id").in("id", bedIds) : { data: [], error: null };
  if (bedsRes.error) throw bedsRes.error;
  const roomIds = [...new Set((bedsRes.data ?? []).map((b) => b.room_id))];
  const roomsRes = roomIds.length ? await supabase.from("rooms").select("id, room_number, listing_id").in("id", roomIds) : { data: [], error: null };
  if (roomsRes.error) throw roomsRes.error;

  const bedOfBooking = new Map((bk.data ?? []).map((b) => [b.id, b.bed_id]));
  const beds = new Map((bedsRes.data ?? []).map((b) => [b.id, b]));
  const rooms = new Map((roomsRes.data ?? []).map((r) => [r.id, r]));
  const apps = new Map((inbox.data ?? []).filter((a) => a.id).map((a) => [a.id as string, a]));

  return (p: Payment) => {
    const bed = p.booking_id ? beds.get(bedOfBooking.get(p.booking_id) ?? "") : undefined;
    const room = bed ? rooms.get(bed.room_id) : undefined;
    const app = apps.get(p.application_id);
    return {
      listingId: room?.listing_id ?? app?.listing_id ?? null,
      roomNumber: room?.room_number ?? null,
      bedLabel: bed?.label ?? null,
      applicationReference: app?.reference ?? null,
    };
  };
}

/** Payments on the owner's own properties, newest first. Rows outside the owner's listings are dropped. */
export async function ownerPayments(supabase: Client, ownerId: string): Promise<OwnerPayment[]> {
  const scope = await managedListings(supabase, { role: "owner", userId: ownerId, institutionId: null });
  if (!scope.length) return [];
  const { data, error } = await supabase.from("payments").select(OWNER_PAYMENT_COLUMNS).order("created_at", { ascending: false }).limit(300);
  if (error) throw error;
  const rows = (data ?? []).map((r) => ({ ...toPayment(r), status_reason: r.status_reason }));
  const placeOf = await placeOfPayments(supabase, rows);
  const names = new Map(scope.map((l) => [l.id, l.name]));
  return rows
    .map((p) => {
      const where = placeOf(p);
      return { ...p, ...where, listingName: where.listingId ? (names.get(where.listingId) ?? null) : null };
    })
    .filter((p) => p.listingId !== null && names.has(p.listingId));
}

/**
 * One payment by id, and whether it is on one of the owner's properties.
 * Null when the owner cannot read it at all.
 */
export async function ownerPaymentById(
  supabase: Client,
  ownerId: string,
  paymentId: string,
): Promise<{ payment: OwnerPayment; inScope: boolean } | null> {
  const { data, error } = await supabase.from("payments").select(OWNER_PAYMENT_COLUMNS).eq("id", paymentId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const p = { ...toPayment(data), status_reason: data.status_reason };
  const [scope, placeOf] = await Promise.all([
    managedListings(supabase, { role: "owner", userId: ownerId, institutionId: null }),
    placeOfPayments(supabase, [p]),
  ]);
  const where = placeOf(p);
  const listing = scope.find((l) => l.id === where.listingId);
  return { payment: { ...p, ...where, listingName: listing?.name ?? null }, inScope: !!listing };
}

// ---------------------------------------------------------------- university administrator

export type PaymentCounts = Record<PaymentStatus, number>;

/** Head counts per status. Row-level security limits them to applications of the administrator's institution. */
export async function paymentCounts(supabase: Client): Promise<PaymentCounts> {
  const results = await Promise.all(
    PAYMENT_STATUSES.map((s) => supabase.from("payments").select("id", { count: "exact", head: true }).eq("status", s)),
  );
  const out = {} as PaymentCounts;
  PAYMENT_STATUSES.forEach((s, i) => {
    const r = results[i];
    if (r.error) throw r.error;
    out[s] = r.count ?? 0;
  });
  return out;
}

export type AdminPayment = Payment & { applicationReference: string | null };

/** The latest payments the administrator may see, newest first. Read only. */
export async function institutionPayments(supabase: Client, opts: { status?: PaymentStatus; limit?: number } = {}): Promise<AdminPayment[]> {
  let q = supabase
    .from("payments")
    .select(PAYMENT_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 100);
  if (opts.status) q = q.eq("status", opts.status);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data ?? []).map(toPayment);
  const refs = await applicationReferences(supabase, rows.map((p) => p.application_id));
  return rows.map((p) => ({ ...p, applicationReference: refs.get(p.application_id) ?? null }));
}
