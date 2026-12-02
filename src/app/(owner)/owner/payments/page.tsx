import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { OwnerPaymentActions } from "@/components/payments/OwnerPaymentActions";
import { DemoNotice, PaymentStatusPill } from "@/components/payments/PaymentBits";
import { ErrorNotice } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT, formatKwacha } from "@/lib/format";
import { PURPOSE_LABEL } from "@/lib/payments/labels";
import { ownerPaymentMoves } from "@/lib/payments/rules";
import type { TransitionRow } from "@/lib/transitions";
import { createClient } from "@/lib/supabase/server";
import { ownerPayments, type OwnerPayment } from "@/server/payments";
import { requireRole } from "@/server/session";
import { transitionsFor } from "@/server/tickets";
import { TableWrap } from "@/components/ui/TableWrap";

export const metadata: Metadata = { title: "Payments" };

export default async function OwnerPaymentsPage() {
  const session = await requireRole("owner", "/owner/payments");

  let data: { payments: OwnerPayment[]; transitions: TransitionRow[] } | null = null;
  let errorRef: string | null = null;
  try {
    const supabase = await createClient();
    const [payments, transitions] = await Promise.all([ownerPayments(supabase, session.userId), transitionsFor(supabase, "payment")]);
    data = { payments, transitions };
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load owner payments", err).reference;
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Payments</h1>
          <p className="sub">Deposits and other payments for your properties. Newest first.</p>
        </div>
      </div>
      <DemoNotice />
      {errorRef ? <ErrorNotice message="We could not load your payments just now. Please try again." reference={errorRef} /> : null}
      {data && data.payments.length ? (
        <section className="card" aria-labelledby="op-h">
          <div className="card-h">
            <div>
              <h2 id="op-h">All payments</h2>
              <p className="sub">Mark received and Mark failed appear only where the payment&apos;s status allows it.</p>
            </div>
          </div>
          <div className="card-b">
            <TableWrap label="Payments for your properties">
              <table className="tbl">
                <caption className="sr-only">Payments for your properties, newest first</caption>
                <thead>
                  <tr>
                    <th scope="col">Reference</th>
                    <th scope="col">Date</th>
                    <th scope="col">Place</th>
                    <th scope="col">For</th>
                    <th scope="col" className="num">
                      Amount
                    </th>
                    <th scope="col">Method</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.payments.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">
                        <span className="ref">{p.reference}</span>
                      </th>
                      <td>
                        <time dateTime={p.created_at}>{formatDateTimeCAT(p.created_at)}</time>
                      </td>
                      <td>
                        <b>{p.listingName ?? "Your property"}</b>
                        {p.roomNumber ? <small>{[`Room ${p.roomNumber}`, p.bedLabel ? `Bed ${p.bedLabel}` : null].filter(Boolean).join(" · ")}</small> : null}
                      </td>
                      <td>
                        {PURPOSE_LABEL[p.purpose]}
                        <small>{p.applicationReference ?? "University allocation"}</small>
                      </td>
                      <td className="num">{formatKwacha(p.amount_zmw)}</td>
                      <td>{p.method}</td>
                      <td>
                        <PaymentStatusPill status={p.status} />
                        {p.status === "failed" ? <small>Reason: {p.status_reason || "No reason was recorded."}</small> : null}
                      </td>
                      <td>
                        <OwnerPaymentActions paymentId={p.id} reference={p.reference} moves={ownerPaymentMoves(data.transitions, p.status)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>
        </section>
      ) : data ? (
        <div className="card">
          <EmptyState icon="file" title="No payments yet.">
            When a student pays the demonstration deposit for one of your properties, it appears here.
          </EmptyState>
        </div>
      ) : null}
    </div>
  );
}
