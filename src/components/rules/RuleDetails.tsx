import { StatusPill } from "@/components/ui/StatusPill";
import { constraintSwitches } from "@/lib/allocation/labels";
import { ruleSummary, WEIGHT_KEYS, WEIGHT_LABEL, type RuleWeights } from "@/lib/rules/weights";
import type { RuleState } from "@/server/rules";

/** The status pill for one version: Active, Draft, or Used by N runs. Icon, text and colour. */
export function RuleStatePill({ state, runs }: { state: RuleState; runs: number }) {
  if (state === "active") return <StatusPill tone="ok" icon="check-c" label="Active" />;
  if (state === "used") return <StatusPill tone="mute" icon="lock" label={`Used by ${runs} ${runs === 1 ? "run" : "runs"}`} />;
  return <StatusPill tone="info" icon="file" label="Draft" />;
}

/** A read-only view of one version: weights in plain words, and each hard rule on or off. */
export function RuleDetails({ weights, hard }: { weights: RuleWeights; hard: unknown }) {
  const summary = ruleSummary(weights);
  return (
    <div className="split">
      <section className="card" aria-labelledby="rd-w-h">
        <div className="card-h">
          <h2 id="rd-w-h">Preference weights</h2>
        </div>
        <div className="card-b">
          <ul className="scores">
            {WEIGHT_KEYS.map((k, i) => (
              <li className="score" key={k}>
                <span>{WEIGHT_LABEL[k]}</span>
                <span className="bar" role="img" aria-label={summary[i]}>
                  <i style={{ width: `${weights[k]}%` }} />
                </span>
                <b aria-hidden="true">{weights[k]}</b>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="card" aria-labelledby="rd-hc-h">
        <div className="card-h">
          <h2 id="rd-hc-h">Hard rules</h2>
        </div>
        <div className="card-b">
          <ul className="rule-list">
            {constraintSwitches(hard).map((c) => (
              <li key={c.key}>
                <div>
                  <b>{c.title}</b>
                  <small>{c.text}</small>
                </div>
                {c.on ? <StatusPill tone="ok" icon="check-c" label="On" /> : <StatusPill tone="warn" icon="alert" label="Off" />}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
