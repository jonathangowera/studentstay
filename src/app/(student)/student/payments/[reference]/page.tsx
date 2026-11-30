import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { DemoNotice, PaymentStatusPill } from "@/components/payments/PaymentBits";
import { PrintButton } from "@/components/payments/PrintButton";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT, formatKwacha } from "@/lib/format";
import { PURPOSE_LABEL, isPaymentReference } from "@/lib/payments/labels";
import { createClient } from "@/lib/supabase/server";
import { myReceipt, type Receipt } from "@/server/payments";
import { requireRole } from "@/server/session";

export async function generateMetadata({ params }: PageProps<"/student/payments/[reference]">): Promise<Metadata> {
  const { reference } = await params;
  return { title: isPaymentReference(reference) ? `Receipt ${reference}` : "Receipt" };
}

export default async function ReceiptPage({ params, searchParams }: PageProps<"/student/payments/[reference]">) {
  const { reference } = await params;
  const session = await requireRole("student", isPaymentReference(reference) ? `/student/payments/${reference}` : "/student/payments");
  if (!isPaymentReference(reference)) notFound();
  const justPaid = (await searchParams).paid === "1";

  let receipt: Receipt | null = null;
  let errorRef: string | null = null;
  try {
    receipt = await myReceipt(await createClient(), session.userId, reference);
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load receipt", err).reference;
  }

  if (errorRef) {
    return (
      <div className="stack">
        <h1>Receipt {reference}</h1>
        <ErrorNotice message="We could not load this receipt just now. Please try again." reference={errorRef} />
      </div>
    );
  }
  if (!receipt) notFound();

  const r = receipt;
  return (
    <div className="stack">
      <nav className="crumbs" aria-label="Breadcrumb">
        <ol>
          <li>
            <Link href="/student">Dashboard</Link>
          </li>
          <li>
            <Link href="/student/payments">Payments</Link>
          </li>
          <li aria-current="page">{r.reference}</li>
        </ol>
      </nav>
      {justPaid && r.status === "successful" ? (
        <Callout tone="ok" title="Your demonstration payment is recorded." role="status">
          {r.purpose === "deposit" ? "The bed set aside for you is now reserved." : null}
        </Callout>
      ) : null}

      <section className="card" aria-labelledby="rc-h" style={{ maxWidth: "40rem" }}>
        <div className="card-h">
          <div>
            <h1 id="rc-h" style={{ fontSize: "1.25rem" }}>
              Receipt <span className="ref">{r.reference}</span>
            </h1>
            <p className="sub">StudentStay demonstration receipt</p>
          </div>
        </div>
        <div className="card-b stack">
          <DemoNotice>This is not a real receipt and cannot be used as proof of payment.</DemoNotice>
          <dl className="summary">
            <div>
              <dt>Reference</dt>
              <dd className="ref">{r.reference}</dd>
            </div>
            <div>
              <dt>For</dt>
              <dd>
                {PURPOSE_LABEL[r.purpose]}
                {r.applicationReference ? ` · ${r.applicationReference}` : ""}
              </dd>
            </div>
            <div>
              <dt>Property</dt>
              <dd>{r.place?.listingName ?? "Not available"}</dd>
            </div>
            <div>
              <dt>Room</dt>
              <dd>{r.place ? `Room ${r.place.roomNumber}` : "Not available"}</dd>
            </div>
            <div>
              <dt>Bed</dt>
              <dd>{r.place?.bedLabel ? `Bed ${r.place.bedLabel}` : "Not available"}</dd>
            </div>
            <div>
              <dt>Amount</dt>
              <dd>
                {formatKwacha(r.amount_zmw)} <span className="muted">(ZMW)</span>
              </dd>
            </div>
            <div>
              <dt>Method</dt>
              <dd>{r.method}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <PaymentStatusPill status={r.status} />
              </dd>
            </div>
            <div>
              <dt>Time</dt>
              <dd>
                <time dateTime={r.created_at}>{formatDateTimeCAT(r.created_at)}</time>
              </dd>
            </div>
          </dl>
          <div className="row no-print">
            <PrintButton />
            {r.applicationReference ? (
              <Link className="btn ghost" href={`/student/applications/${r.applicationReference}`}>
                Back to the application
              </Link>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
