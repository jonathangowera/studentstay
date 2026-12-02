import Link from "next/link";
import { ErrorNotice } from "@/components/ui/Callout";
import { Icon } from "@/components/ui/Icon";
import { formatKwacha } from "@/lib/format";
import { PERIODS, periodLabel, type Period } from "@/lib/reports/period";
import type { Report } from "@/server/reports";

/**
 * A read-only report: period links, one card per figure with a short sentence and a small table, and a CSV download.
 * Counts and amounts only.
 */
export function ReportView({ basePath, period, report, errorRef }: { basePath: string; period: Period; report: Report | null; errorRef: string | null }) {
  return (
    <>
      <div className="row">
        <ul className="tabs-links" aria-label="Period">
          {PERIODS.map((p) => (
            <li key={p.value}>
              <Link href={p.value === "all" ? basePath : `${basePath}?period=${p.value}`} aria-current={p.value === period ? "page" : undefined}>
                {p.label}
              </Link>
            </li>
          ))}
        </ul>
        <span className="sp" />
        {report ? (
          <a className="btn sm" href={`${basePath}/export?period=${period}`} download>
            <Icon name="file" />
            <span>Download CSV</span>
            <span className="sr-only"> ({periodLabel(period)})</span>
          </a>
        ) : null}
      </div>
      {errorRef ? <ErrorNotice message="We could not load the report just now. Please try again." reference={errorRef} /> : null}
      {report ? (
        <div className="report-grid">
          {report.sections.map((s) => (
            <section key={s.id} className="card" aria-labelledby={`rp-${s.id}`}>
              <div className="card-h">
                <div>
                  <h2 id={`rp-${s.id}`}>{s.title}</h2>
                  <p className="sub">{s.note}</p>
                </div>
              </div>
              <div className="card-b stack-s">
                <p>
                  <b>{s.sentence}</b>
                </p>
                <table className="tbl rp-tbl">
                  <caption className="sr-only">
                    {s.title}, {periodLabel(period)}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Figure</th>
                      <th scope="col" className="num">
                        Value
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r) => (
                      <tr key={r.label}>
                        <th scope="row">{r.label}</th>
                        <td className="num">{r.money && typeof r.value === "number" ? formatKwacha(r.value) : r.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      ) : null}
    </>
  );
}
