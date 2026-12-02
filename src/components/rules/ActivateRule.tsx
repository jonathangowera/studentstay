"use client";

import { useActionState, useEffect, useRef } from "react";
import { activateRuleAction, type RuleFormState } from "@/app/actions/rules";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { Icon } from "@/components/ui/Icon";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ruleSummary, type RuleWeights } from "@/lib/rules/weights";

type Props = { ruleId: string; version: number; name: string; weights: RuleWeights; activeVersion: number | null; size?: "sm" };

/**
 * Activate one version, after a native <dialog> that says what changes: it replaces the active version for new
 * matching runs, existing recommendations keep their rule, and these are the weights. Calls activate_allocation_rule.
 */
export function ActivateRule({ ruleId, version, name, weights, activeVersion, size }: Props) {
  const [state, action] = useActionState<RuleFormState, FormData>(activateRuleAction, { status: "idle" });
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const h = `act-${ruleId}-h`;

  useEffect(() => {
    if (state.status !== "idle") dialog.current?.close();
  }, [state]);

  return (
    <div className="stack-s">
      <button ref={opener} type="button" className={`btn ${size === "sm" ? "sm " : ""}soft`} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <Icon name="check-c" />
        <span>
          Activate<span className="sr-only"> version {version}</span>
        </span>
      </button>
      {state.status === "success" && state.message ? <Callout tone="ok" title={state.message} role="status" /> : null}
      {state.status === "error" && state.message ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}

      <dialog ref={dialog} className="dlg" aria-labelledby={h} onClose={() => opener.current?.focus()}>
        <form action={action}>
          <input type="hidden" name="rule_id" value={ruleId} />
          <div className="dlg-h">
            <h2 id={h}>Activate version {version}?</h2>
            <button className="btn ghost sm icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
              <Icon name="x" />
            </button>
          </div>
          <div className="dlg-b stack-s">
            <p>
              <b>{name}</b>{" "}
              {activeVersion === null
                ? "becomes the rule for new matching runs."
                : `replaces version ${activeVersion} for new matching runs.`}
            </p>
            <p>Existing recommendations keep the rule they were made with. Nothing already recommended or approved changes.</p>
            <ul className="small">
              {ruleSummary(weights).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <div className="dlg-f">
            <button className="btn" type="button" onClick={() => dialog.current?.close()}>
              Go back
            </button>
            <SubmitButton className="btn primary" pendingText="Activating…">
              Activate version {version}
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </div>
  );
}
