import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { DemoNotice, PaymentStatusPill } from "@/components/payments/PaymentBits";
import { ErrorNotice } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT, formatKwacha } from "@/lib/format";
import { PAYMENT_STATUS, PAYMENT_STATUSES, PURPOSE_LABEL, isPaymentStatus } from "@/lib/payments/labels";
import { createClient } from "@/lib/supabase/server";
import { institutionPayments, type AdminPayment } from "@/server/payments";
import { requireRole } from "@/server/session";
import { TableWrap } from "@/components/ui/TableWrap";

export const metadata: Metadata = { title: "Payments" };

/** Read only. Row-level security limits the rows to applications of the administrator's institution. */
export default async function AdminPayments({ searchParams }: PageProps<"/admin/payments">) {
  const session = await requireRole("university_admin", "/admin/payments");
  const sp = await searchParams;
  const status = isPaymentStatus(sp.status) ? sp.status : undefined;
  const instId = session.profile.institution_id;

  let payments: AdminPayment[] = [];
  let errorRef: string | null = null;
  if (instId) {
    try {
      payments = await institutionPayments(await createClient(), { status });
    } catch (err) {
      unstable_rethrow(err);
      errorRef = reportError("load admin payments", err).reference;
    }
  }

  const label = status ? PAYMENT_STATUS[status].label : "All";
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Payments</h1>
          <p className="sub">Payments on applications to your institution, newest first. Read only.</p>
        </div>
      </div>
      <DemoNotice />

      <ul className="tabs-links" aria-label="Show payments">
        <li>
          <Link href="/admin/payments" aria-current={!status ? "page" : undefined}>
            All
          </Link>
        </li>
        {PAYMENT_STATUSES.map((s) => (
          <li key={s}>
            <Link href={`/admin/payments?status=${s}`} aria-current={s === status ? "page" : undefined}>
              {PAYMENT_STATUS[s].label}
            </Link>
          </li>
        ))}
      </ul>

      {!instId ? <ErrorNotice message="Your account is not linked to an institution yet." /> : null}
      {errorRef ? <ErrorNotice message="We could not load payments just now. Please try again." reference={errorRef} /> : null}

      {instId && !errorRef ? (
        payments.length ? (
          <section className="card" aria-label={`${label} payments`}>
            <div className="card-b">
              <TableWrap label={`${label} payments`}>
                <table className="tbl">
                  <caption className="sr-only">{label} payments, newest first</caption>
                  <thead>
                    <tr>
                      <th scope="col">Reference</th>
                      <th scope="col">Date</th>
                      <th scope="col">Application</th>
                      <th scope="col">For</th>
                      <th scope="col" className="num">
                        Amount
                      </th>
                      <th scope="col">Method</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <th scope="row">
                          <span className="ref">{p.reference}</span>
                        </th>
                        <td>
                          <time dateTime={p.created_at}>{formatDateTimeCAT(p.created_at)}</time>
                        </td>
                        <td>
                          {p.applicationReference ? <span className="ref">{p.applicationReference}</span> : "Not available"}
                        </td>
                        <td>{PURPOSE_LABEL[p.purpose]}</td>
                        <td className="num">{formatKwacha(p.amount_zmw)}</td>
                        <td>{p.method}</td>
                        <td>
                          <PaymentStatusPill status={p.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </div>
          </section>
        ) : (
          <div className="card">
            <EmptyState icon="file" title={status ? `No ${label.toLowerCase()} payments.` : "No payments yet."}>
              Payments appear here when students pay the demonstration deposit.
            </EmptyState>
          </div>
        )
      ) : null}
    </div>
  );
}
