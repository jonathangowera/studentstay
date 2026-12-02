"use client";

import { useActionState } from "react";
import { createListingAction, updateListingAction, type OwnerListingState } from "@/app/actions/owner-listings";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { FieldError } from "@/components/ui/FieldError";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { LIMITS, OWNER_LISTING_TYPES, RENT_UNIT_OPTIONS } from "@/lib/listings/create";
import { FACILITIES, GENDERS, GENDER_LABEL, LISTING_TYPE_LABEL } from "@/lib/listings/labels";

export type ListingFormValues = Record<string, string | string[]>;
type Errors = Partial<Record<string, string>>;

const TYPE_HINT: Record<(typeof OWNER_LISTING_TYPES)[number], string> = {
  recognised_boarding_house: "Rooms in a house run as a boarding house.",
  private_rental: "A room, flat or house you rent out yourself.",
};

function str(values: ListingFormValues, name: string): string {
  const v = values[name];
  return typeof v === "string" ? v : "";
}

export function TextField({
  name,
  label,
  values,
  errors,
  hint,
  max,
  required = false,
  multiline = false,
  full = false,
  inputMode,
  prefix = "lf",
}: {
  name: string;
  label: string;
  values: ListingFormValues;
  errors: Errors;
  hint?: string;
  max: number;
  required?: boolean;
  multiline?: boolean;
  full?: boolean;
  inputMode?: "decimal";
  prefix?: string;
}) {
  const id = `${prefix}-${name}`;
  const err = errors[name];
  const describedBy = [hint ? `${id}-hint` : null, err ? `${id}-err` : null].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    name,
    defaultValue: str(values, name),
    maxLength: max,
    required,
    "aria-invalid": err ? true : undefined,
    "aria-describedby": describedBy,
  };
  return (
    <div className={`field${full ? " full" : ""}`}>
      <label htmlFor={id}>
        {label}
        {required ? "" : " (optional)"}
      </label>
      {multiline ? <textarea rows={4} {...common} /> : <input type="text" inputMode={inputMode} {...common} />}
      {hint ? (
        <small className="hint" id={`${id}-hint`}>
          {hint}
        </small>
      ) : null}
      <FieldError id={`${id}-err`} message={err} />
    </div>
  );
}

/** The detail fields shared by "add a property" and "edit details". */
export function DetailFields({ values, errors, prefix }: { values: ListingFormValues; errors: Errors; prefix: string }) {
  const facilities = Array.isArray(values.facilities) ? values.facilities : [];
  const gender = str(values, "gender") || "mixed";
  return (
    <>
      <TextField prefix={prefix} name="name" label="Property name" values={values} errors={errors} max={LIMITS.name.max} required full />
      <TextField prefix={prefix} name="area" label="Area" hint="For example Kabulonga or Northmead." values={values} errors={errors} max={LIMITS.area.max} required />
      <TextField prefix={prefix} name="address" label="Address" values={values} errors={errors} max={LIMITS.address} />
      <TextField prefix={prefix} name="description" label="Description" values={values} errors={errors} max={LIMITS.description} multiline full />
      <TextField prefix={prefix} name="house_rules" label="House rules" values={values} errors={errors} max={LIMITS.house_rules} multiline full />
      <div className="field">
        <label htmlFor={`${prefix}-gender`}>Who can stay</label>
        <select
          id={`${prefix}-gender`}
          name="gender"
          defaultValue={gender}
          aria-invalid={errors.gender ? true : undefined}
          aria-describedby={errors.gender ? `${prefix}-gender-err` : undefined}
        >
          {GENDERS.map((g) => (
            <option key={g} value={g}>
              {GENDER_LABEL[g]}
            </option>
          ))}
        </select>
        <FieldError id={`${prefix}-gender-err`} message={errors.gender} />
      </div>
      <TextField
        prefix={prefix}
        name="gender_note"
        label="Note on who can stay"
        hint="For example: female students only on the first floor."
        values={values}
        errors={errors}
        max={LIMITS.gender_note}
      />
      <fieldset className="field full">
        <legend>Facilities</legend>
        <div className="checks">
          {FACILITIES.map((f) => (
            <label className="check" key={f.key}>
              <input type="checkbox" name="facilities" value={f.key} defaultChecked={facilities.includes(f.key)} />
              {f.label}
            </label>
          ))}
        </div>
      </fieldset>
      <TextField prefix={prefix} name="deposit_note" label="Deposit note" hint="For example: one month's rent." values={values} errors={errors} max={LIMITS.deposit_note} />
      <TextField prefix={prefix} name="min_stay_note" label="Minimum stay note" hint="For example: one term." values={values} errors={errors} max={LIMITS.min_stay_note} />
      <TextField prefix={prefix} name="lat" label="Latitude" hint="For example -15.3875." values={values} errors={errors} max={12} inputMode="decimal" />
      <TextField prefix={prefix} name="lng" label="Longitude" hint="For example 28.3228." values={values} errors={errors} max={12} inputMode="decimal" />
    </>
  );
}

/** "Add a property": creates a draft. The business is offered only when the owner has more than one. */
export function NewListingForm({ businesses }: { businesses: { id: string; business_name: string }[] }) {
  const [state, action] = useActionState<OwnerListingState, FormData>(createListingAction, { status: "idle" });
  const values: ListingFormValues = state.values ?? { type: "private_rental", rent_unit: "month", gender: "mixed" };
  const e: Errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const type = str(values, "type");
  const unit = str(values, "rent_unit");
  return (
    <form action={action} className="card" aria-labelledby="new-h" noValidate>
      <div className="card-h">
        <div>
          <h2 id="new-h">Property details</h2>
          <p className="sub">It is saved as a draft. Students cannot see it until it is published.</p>
        </div>
      </div>
      <div className="card-b stack">
        {state.status === "error" && state.message ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}
        <div className="form-grid">
          {businesses.length > 1 ? (
            <div className="field full">
              <label htmlFor="lf-partner_id">Business</label>
              <select
                id="lf-partner_id"
                name="partner_id"
                defaultValue={str(values, "partner_id")}
                aria-invalid={e.partner_id ? true : undefined}
                aria-describedby={e.partner_id ? "lf-partner_id-err" : undefined}
              >
                <option value="">Choose a business</option>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.business_name}
                  </option>
                ))}
              </select>
              <FieldError id="lf-partner_id-err" message={e.partner_id} />
            </div>
          ) : null}
          <fieldset className="field full" aria-describedby={e.type ? "lf-type-err" : undefined}>
            <legend>Type of property</legend>
            <div className="opts">
              {OWNER_LISTING_TYPES.map((t) => (
                <label className="opt" key={t}>
                  <input type="radio" name="type" value={t} defaultChecked={type === t} />
                  <span>
                    <b>{LISTING_TYPE_LABEL[t]}</b>
                    <small>{TYPE_HINT[t]}</small>
                  </span>
                </label>
              ))}
            </div>
            <FieldError id="lf-type-err" message={e.type} />
          </fieldset>
          <DetailFields values={values} errors={e} prefix="lf" />
          <fieldset className="field full" aria-describedby={`lf-unit-hint${e.rent_unit ? " lf-unit-err" : ""}`}>
            <legend>How room prices are charged</legend>
            <div className="opts">
              {RENT_UNIT_OPTIONS.map((o) => (
                <label className="opt" key={o.value}>
                  <input type="radio" name="rent_unit" value={o.value} defaultChecked={unit === o.value} />
                  <span>
                    <b>{o.label}</b>
                    <small>{o.hint}</small>
                  </span>
                </label>
              ))}
            </div>
            <small className="hint" id="lf-unit-hint">
              This cannot be changed after the property is created.
            </small>
            <FieldError id="lf-unit-err" message={e.rent_unit} />
          </fieldset>
        </div>
        <div className="row">
          <SubmitButton className="btn primary" pendingText="Saving…">
            Save draft
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}

/**
 * "Edit details" on the owner's property page: the update-able columns only. The price unit is shown but not offered,
 * because it would change how every room price is read. Type and business cannot be changed from the browser.
 */
export function EditDetailsForm({
  listingId,
  initial,
  unitText,
  published,
}: {
  listingId: string;
  initial: ListingFormValues;
  unitText: string;
  published: boolean;
}) {
  const [state, action] = useActionState<OwnerListingState, FormData>(updateListingAction, { status: "idle" });
  const values = state.status === "error" && state.values ? state.values : initial;
  const e: Errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  return (
    <form action={action} className="stack" noValidate aria-label="Edit details">
      <input type="hidden" name="listing_id" value={listingId} />
      {published ? (
        <Callout tone="info" title="This property is published">
          Changes are visible to students at once. The system administrator can suspend the listing if needed.
        </Callout>
      ) : null}
      {state.status === "success" && state.message ? <Callout tone="ok" title={state.message} role="status" /> : null}
      {state.status === "error" && state.message ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}
      <div className="form-grid">
        <DetailFields values={values} errors={e} prefix="ed" />
        <div className="field full">
          <span>How room prices are charged</span>
          <p>{unitText}</p>
          <small className="hint">This cannot be changed after the property is created.</small>
        </div>
      </div>
      <div className="row">
        <SubmitButton className="btn primary" pendingText="Saving…">
          Save details
        </SubmitButton>
      </div>
    </form>
  );
}
