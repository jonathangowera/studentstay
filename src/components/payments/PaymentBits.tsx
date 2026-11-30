import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { DEMO_NOTICE, PAYMENT_STATUS, type PaymentStatus } from "@/lib/payments/labels";

/** On every payment screen and receipt. Also printed. */
export function DemoNotice({ children }: { children?: React.ReactNode }) {
  return (
    <div className="callout c-warn sim-note" role="note">
      <Icon name="info" />
      <div>
        <b>{DEMO_NOTICE}</b>
        <p>{children ?? "This is a test project. No card, bank or mobile-money details are asked for or stored."}</p>
      </div>
    </div>
  );
}

/** Icon, text and colour together. */
export function PaymentStatusPill({ status }: { status: PaymentStatus }) {
  const s = PAYMENT_STATUS[status];
  return <StatusPill tone={s.tone} label={s.label} icon={s.icon} />;
}
