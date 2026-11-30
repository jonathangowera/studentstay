import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { formatDateTimeCAT, formatKwacha, perUnit } from "@/lib/format";
import type { DepositCardData } from "@/server/payments";
import { DemoNotice } from "./PaymentBits";

/**
 * The deposit on the application tracker, for Accepted or Approved applications.
 * The amount comes from deposit_quote on the server. Hidden when there is neither a quote nor a paid deposit.
 */
export function DepositCard({ reference, data, now = new Date() }: { reference: string; data: DepositCardData; now?: Date }) {
  const { quote, paid, deadline } = data;
  if (!quote && !paid) return null;
  const expired = !paid && !!quote?.holdExpiresAt && Date.parse(quote.holdExpiresAt) <= now.getTime();

  return (
    <section className="card" aria-labelledby="dep-h">
      <div className="card-h">
        <h2 id="dep-h">Deposit</h2>
      </div>
      <div className="card-b stack">
        {quote ? (
          <dl className="summary">
            <div>
              <dt>Property</dt>
              <dd>{quote.listingName}</dd>
            </div>
            <div>
              <dt>Room</dt>
              <dd>Room {quote.roomNumber}</dd>
            </div>
            <div>
              <dt>Bed</dt>
              <dd>Bed {quote.bedLabel}</dd>
            </div>
            <div>
              <dt>Amount</dt>
              <dd>
                {formatKwacha(quote.amount)} <span className="muted">(ZMW)</span>
              </dd>
            </div>
            {deadline && !paid ? (
              <div>
                <dt>{quote.holdExpiresAt ? "Bed held until" : "Pay by"}</dt>
                <dd>
                  <time dateTime={deadline}>{formatDateTimeCAT(deadline)}</time>
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {quote && !paid ? (
          <p className="muted small">
            The deposit is one rent payment for this room ({formatKwacha(quote.amount)} {perUnit(quote.rentUnit)}).
          </p>
        ) : null}

        {paid ? (
          <div className="row">
            <span className="pill s-ok">
              <Icon name="check-c" />
              <span>Deposit paid</span>
            </span>
            <span className="sp" />
            <Link className="btn sm" href={`/student/payments/${paid.reference}`}>
              View receipt<span className="sr-only"> {paid.reference}</span>
            </Link>
          </div>
        ) : expired ? (
          <p className="muted">The time to pay has passed, so the bed is no longer held for you.</p>
        ) : (
          <Link className="btn primary" href={`/student/pay/${reference}`}>
            Pay deposit
          </Link>
        )}
        <DemoNotice />
      </div>
    </section>
  );
}
