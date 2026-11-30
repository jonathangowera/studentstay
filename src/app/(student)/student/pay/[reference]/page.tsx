import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { DemoNotice } from "@/components/payments/PaymentBits";
import { PayForm } from "@/components/payments/PayForm";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { isApplicationReference } from "@/lib/applications/rules";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT, formatKwacha, perUnit } from "@/lib/format";
import { payMessage } from "@/lib/payments/messages";
import { checkDepositPayable, type PayCheck } from "@/lib/payments/rules";
import { createClient } from "@/lib/supabase/server";
import { applicationByReference } from "@/server/applications";
import { depositDueAt, depositQuote, myDeposits } from "@/server/payments";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Pay the deposit" };

export default async function PayPage({ params }: PageProps<"/student/pay/[reference]">) {
  const { reference } = await params;
  const session = await requireRole("student", isApplicationReference(reference) ? `/student/pay/${reference}` : "/student/applications");
  if (!isApplicationReference(reference)) notFound();

  const supabase = await createClient();
  let data: { check: PayCheck; paidRef: string | null; due: string | null } | null = null;
  let found = true;
  let errorRef: string | null = null;
  try {
    const app = await applicationByReference(supabase, session.userId, reference);
    if (!app) found = false;
    else {
      const [quote, deposits, due] = await Promise.all([
        depositQuote(supabase, app.id),
        myDeposits(supabase, session.userId, app.id),
        app.status === "approved" ? depositDueAt(supabase, app.id) : Promise.resolve(null),
      ]);
      data = {
        check: checkDepositPayable(quote, deposits),
        paidRef: deposits.find((d) => d.status === "successful")?.reference ?? null,
        due,
      };
    }
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load deposit", err).reference;
  }
  if (!found) notFound();

  const head = (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <ol>
          <li>
            <Link href="/student">Dashboard</Link>
          </li>
          <li>
            <Link href={`/student/applications/${reference}`}>{reference}</Link>
          </li>
          <li aria-current="page">Pay deposit</li>
        </ol>
      </nav>
      <div className="pg-head" style={{ marginBottom: 0 }}>
        <h1>Pay the deposit</h1>
        <p>Paying the deposit confirms the bed set aside for you.</p>
      </div>
      <DemoNotice />
    </>
  );

  if (!data) {
    return (
      <div className="stack">
        {head}
        <ErrorNotice message="We could not load the deposit just now. Please try again." reference={errorRef} />
      </div>
    );
  }

  const { check, paidRef, due } = data;
  if (!check.ok) {
    return (
      <div className="stack">
        {head}
        <Callout tone={check.code === "ALREADY_PAID" ? "ok" : "warn"} title={payMessage(check.code)} role="status" />
        <div className="row">
          {paidRef ? (
            <Link className="btn primary" href={`/student/payments/${paidRef}`}>
              View receipt
            </Link>
          ) : null}
          <Link className="btn" href={`/student/applications/${reference}`}>
            Back to the application
          </Link>
        </div>
      </div>
    );
  }

  const q = check.quote;
  const deadline = q.holdExpiresAt ?? due;
  const amountText = formatKwacha(q.amount);
  return (
    <div className="stack">
      {head}
      <div className="split w3">
        <section className="card" aria-labelledby="sum-h">
          <div className="card-h">
            <h2 id="sum-h">What you are paying for</h2>
          </div>
          <div className="card-b stack">
            <dl className="summary">
              <div>
                <dt>Application</dt>
                <dd className="ref">{reference}</dd>
              </div>
              <div>
                <dt>Property</dt>
                <dd>{q.listingName}</dd>
              </div>
              <div>
                <dt>Room</dt>
                <dd>Room {q.roomNumber}</dd>
              </div>
              <div>
                <dt>Bed</dt>
                <dd>Bed {q.bedLabel}</dd>
              </div>
              <div>
                <dt>Deposit</dt>
                <dd>
                  {amountText} <span className="muted">(ZMW)</span>
                </dd>
              </div>
              {deadline ? (
                <div>
                  <dt>{q.holdExpiresAt ? "Bed held until" : "Pay by"}</dt>
                  <dd>
                    <time dateTime={deadline}>{formatDateTimeCAT(deadline)}</time>
                  </dd>
                </div>
              ) : null}
            </dl>
            <p className="muted small">
              The deposit is one rent payment for this room ({amountText} {perUnit(q.rentUnit)}).
            </p>
          </div>
        </section>
        <section className="card" aria-labelledby="pay-m-h">
          <div className="card-h">
            <h2 id="pay-m-h">Payment</h2>
          </div>
          <div className="card-b">
            <PayForm reference={reference} amountText={amountText} />
          </div>
        </section>
      </div>
    </div>
  );
}
