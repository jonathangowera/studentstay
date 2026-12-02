import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { DemoNotice, PaymentStatusPill } from "@/components/payments/PaymentBits";
import { ErrorNotice } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT, formatKwacha } from "@/lib/format";
import { PURPOSE_LABEL } from "@/lib/payments/labels";
import { createClient } from "@/lib/supabase/server";
import { myPayments, type StudentPayment } from "@/server/payments";
import { requireRole } from "@/server/session";
import { TableWrap } from "@/components/ui/TableWrap";

export const metadata: Metadata = { title: "Your payments" };

export default async function PaymentsPage() {
  const session = await requireRole("student", "/student/payments");
  const supabase = await createClient();

  let payments: StudentPayment[] = [];
  let errorRef: string | null = null;
  try {
    payments = await myPayments(supabase, session.userId);
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load payments", err).reference;
  }

  return (
    <div className="stack">
      <div className="pg-head" style={{ marginBottom: 0 }}>
        <h1>Your payments</h1>
        <p>Newest first. Open one to see or print the receipt.</p>
      </div>
      <DemoNotice />
      {errorRef ? (
        <ErrorNotice message="We could not load your payments just now. Please try again." reference={errorRef} />
      ) : payments.length ? (
        <section className="card" aria-labelledby="pay-h">
          <div className="card-h">
            <h2 id="pay-h">Payments</h2>
          </div>
          <div className="card-b">
            <TableWrap label="Your payments">
              <table className="tbl">
                <caption className="sr-only">Your payments, newest first</caption>
                <thead>
                  <tr>
                    <th scope="col">Reference</th>
                    <th scope="col">Date</th>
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
                        <Link className="ref" href={`/student/payments/${p.reference}`}>
                          {p.reference}
                        </Link>
                      </th>
                      <td>
                        <time dateTime={p.created_at}>{formatDateTimeCAT(p.created_at)}</time>
                      </td>
                      <td>
                        {PURPOSE_LABEL[p.purpose]}
                        {p.applicationReference ? <small>{p.applicationReference}</small> : null}
                      </td>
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
          <EmptyState icon="file" title="You have no payments yet.">
            When an owner accepts your application or an administrator approves your allocation, you can pay the
            demonstration deposit from the application page.
          </EmptyState>
          <div className="row" style={{ justifyContent: "center", paddingBottom: "1.5rem" }}>
            <Link className="btn" href="/student/applications">
              See your applications
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
