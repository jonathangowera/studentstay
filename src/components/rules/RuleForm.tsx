"use client";

import { useActionState, useState } from "react";
import { createRuleAction, updateRuleAction, type RuleFormState } from "@/app/actions/rules";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { FieldError } from "@/components/ui/FieldError";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { CONSTRAINT_FIELDS, NAME, OFF_WARNING, type HardConstraints } from "@/lib/rules/form";
import { liveTotal, totalHint, WEIGHT_HINT, WEIGHT_KEYS, WEIGHT_LABEL, type RuleWeights, type WeightKey } from "@/lib/rules/weights";

type Props = {
  mode: "create" | "edit";
  ruleId?: string;
  initial: { name: string; weights: RuleWeights; hard: HardConstraints };
};

/**
 * The rule version form: a name, the five weights with a running total, and the five hard rules with what each
 * checks. Save stays disabled until the weights total exactly 100. The server checks everything again.
 */
export function RuleForm({ mode, ruleId, initial }: Props) {
  const [state, action] = useActionState<RuleFormState, FormData>(mode === "create" ? createRuleAction : updateRuleAction, { status: "idle" });
  const [name, setName] = useState(initial.name);
  const [weights, setWeights] = useState<Record<WeightKey, string>>(
    () => Object.fromEntries(WEIGHT_KEYS.map((k) => [k, String(initial.weights[k])])) as Record<WeightKey, string>,
  );
  const [hard, setHard] = useState<HardConstraints>(initial.hard);
  const e = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const { total, valid } = liveTotal(weights);
  const anyOff = CONSTRAINT_FIELDS.some((c) => !hard[c.key]);

  const describe = (name: string, hint?: boolean) =>
    [hint ? `rule-${name}-hint` : null, e[name] ? `rule-${name}-err` : null].filter(Boolean).join(" ") || undefined;

  return (
    <form action={action} className="stack" noValidate>
      {ruleId ? <input type="hidden" name="rule_id" value={ruleId} /> : null}
      {state.status === "success" && state.message ? <Callout tone="ok" title={state.message} role="status" /> : null}
      {state.status === "error" && state.message && !Object.keys(e).length ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}

      <div className="field">
        <label htmlFor="rule-name">Name</label>
        <input
          id="rule-name"
          name="name"
          type="text"
          value={name}
          onChange={(ev) => setName(ev.target.value)}
          minLength={NAME.min}
          maxLength={NAME.max}
          required
          aria-invalid={e.name ? true : undefined}
          aria-describedby={describe("name")}
        />
        <FieldError id="rule-name-err" message={e.name} />
      </div>

      <fieldset className="stack-s">
        <legend className="legend">Preference weights</legend>
        <p className="hint">Whole numbers from 0 to 100. They rank rooms that are already eligible and must total exactly 100.</p>
        <div className="form-grid">
          {WEIGHT_KEYS.map((k) => (
            <div className="field" key={k}>
              <label htmlFor={`rule-${k}`}>{WEIGHT_LABEL[k]}</label>
              <input
                id={`rule-${k}`}
                name={k}
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step={1}
                value={weights[k]}
                onChange={(ev) => setWeights((w) => ({ ...w, [k]: ev.target.value }))}
                required
                aria-invalid={e[k] ? true : undefined}
                aria-describedby={describe(k, true)}
              />
              <small className="hint" id={`rule-${k}-hint`}>
                {WEIGHT_HINT[k]}
              </small>
              <FieldError id={`rule-${k}-err`} message={e[k]} />
            </div>
          ))}
        </div>
        <p id="rule-total" className={`rule-total ${total === 100 ? "is-ok" : "is-off"}`} aria-live="polite">
          <b>{totalHint(total)}</b>
          {total === 100 && !valid ? " Check the highlighted weights: whole numbers from 0 to 100 only." : null}
        </p>
        <FieldError id="rule-total-err" message={e.total} />
      </fieldset>

      <fieldset className="stack-s">
        <legend className="legend">Hard rules</legend>
        <p className="hint">A room that breaks a rule that is on is excluded, with the reason shown.</p>
        <ul className="rule-list">
          {CONSTRAINT_FIELDS.map((c) => (
            <li key={c.key}>
              <div>
                <label className="check" htmlFor={`rule-hc-${c.key}`}>
                  <input
                    id={`rule-hc-${c.key}`}
                    type="checkbox"
                    name={`hc_${c.key}`}
                    checked={hard[c.key]}
                    onChange={(ev) => setHard((h) => ({ ...h, [c.key]: ev.target.checked }))}
                    aria-describedby={`rule-hc-${c.key}-text`}
                  />
                  <b>{c.title}</b>
                </label>
                <small id={`rule-hc-${c.key}-text`}>
                  {hard[c.key] ? `On. ${c.text}` : `Off. ${c.offText}`}
                </small>
              </div>
            </li>
          ))}
        </ul>
        {anyOff ? <Callout tone="warn" title={OFF_WARNING} /> : null}
      </fieldset>

      <div className="row">
        <SubmitButton className="btn primary" pendingText="Saving…" disabled={!valid} describedBy="rule-total">
          {mode === "create" ? "Save as a draft" : "Save changes"}
        </SubmitButton>
        <span className="hint">{mode === "create" ? "A new version is not used until you activate it." : "This version stays a draft until you activate it."}</span>
      </div>
    </form>
  );
}
