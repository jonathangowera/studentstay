/**
 * The owner's "add a property" and "add a room" forms, and editing a property's details. Pure and unit tested.
 *
 * The parsers return the exact row sent to the database, built from these column lists only, so a form can never
 * set moderation, verification, partner, type or any other column the browser may not write
 * (docs/database-reference.md, "What the browser can write directly").
 */
import { MESSAGES } from "@/lib/errors";
import type { Database } from "@/lib/database.types";
import type { FieldErrors, Parsed } from "@/lib/validation";
import { allowedMoves, type TransitionRow } from "@/lib/transitions";
import { PRICE_MAX } from "./beds";
import { FACILITY_KEYS, GENDERS, ROOM_TYPES, type GenderPolicy, type ListingType, type ModerationState, type RoomType } from "./labels";

type FormLike = { get(name: string): unknown; getAll(name: string): unknown[] };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** university_hostel belongs to universities, so owners are offered these two only. */
export const OWNER_LISTING_TYPES = ["recognised_boarding_house", "private_rental"] as const satisfies readonly ListingType[];

export type RentUnit = "month" | "term";
export const RENT_UNIT_OPTIONS: readonly { value: RentUnit; label: string; hint: string }[] = [
  { value: "month", label: "Per month", hint: "Room prices are for one month." },
  { value: "term", label: "Per term", hint: "Room prices are for one 5-month term." },
];

/** A room's beds come from its type: the database requires this capacity and creates the beds from it. */
export const CAPACITY: Record<RoomType, number> = { single: 1, double: 2, triple: 3, quad: 4 };

/** The bed labels the database gives a new room (A, B, C, ...), for the "this creates" preview. */
export function bedLabels(roomType: RoomType): string[] {
  return Array.from({ length: CAPACITY[roomType] }, (_, i) => String.fromCharCode(65 + i));
}

/** The columns the browser may insert and update (grants in the initial schema). */
export const LISTING_INSERT_COLUMNS = [
  "partner_id",
  "name",
  "type",
  "area",
  "address",
  "description",
  "house_rules",
  "gender",
  "gender_note",
  "facilities",
  "rent_unit",
  "deposit_note",
  "min_stay_note",
  "lat",
  "lng",
] as const;
/** rent_unit is writable, but not offered after creation: it would change how every room price is read. */
export const LISTING_EDIT_COLUMNS = [
  "name",
  "area",
  "address",
  "description",
  "house_rules",
  "gender",
  "gender_note",
  "facilities",
  "deposit_note",
  "min_stay_note",
  "lat",
  "lng",
] as const;
export const ROOM_INSERT_COLUMNS = ["listing_id", "room_number", "room_type", "capacity", "floor", "wing", "gender", "price_zmw"] as const;

export const LIMITS = {
  name: { min: 3, max: 120 },
  area: { min: 2, max: 60 },
  address: 200,
  description: 2000,
  house_rules: 2000,
  gender_note: 200,
  deposit_note: 300,
  min_stay_note: 300,
  room_number: 20,
  wing: 40,
  floor: { min: -5, max: 200 },
} as const;

type ListingInsert = Database["public"]["Tables"]["listings"]["Insert"];
type ListingUpdate = Database["public"]["Tables"]["listings"]["Update"];
type RoomInsert = Database["public"]["Tables"]["rooms"]["Insert"];

export type ListingDetails = Required<Pick<ListingUpdate, (typeof LISTING_EDIT_COLUMNS)[number]>> & {
  name: string;
  area: string;
  gender: GenderPolicy;
  facilities: string[];
};
export type NewListingRow = Pick<ListingInsert, (typeof LISTING_INSERT_COLUMNS)[number]> &
  ListingDetails & { partner_id: string; type: ListingType; rent_unit: RentUnit };
export type NewRoomRow = Required<Pick<RoomInsert, (typeof ROOM_INSERT_COLUMNS)[number]>> & { room_type: RoomType };

function text(form: FormLike, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

function optional(form: FormLike, name: string, max: number, errors: FieldErrors): string | null {
  const v = text(form, name);
  if (v.length > max) errors[name] = `Use ${max.toLocaleString("en")} characters or fewer.`;
  return v || null;
}

function required(form: FormLike, name: string, label: string, min: number, max: number, errors: FieldErrors): string {
  const v = text(form, name);
  if (!v) errors[name] = `Enter the ${label}.`;
  else if (v.length < min) errors[name] = `Use at least ${min} characters.`;
  else if (v.length > max) errors[name] = `Use ${max} characters or fewer.`;
  return v;
}

const COORD = /^-?\d{1,3}(\.\d{1,6})?$/;

function coordinates(form: FormLike, errors: FieldErrors): { lat: number | null; lng: number | null } {
  const rawLat = text(form, "lat");
  const rawLng = text(form, "lng");
  if (!rawLat && !rawLng) return { lat: null, lng: null };
  if (!rawLat || !rawLng) {
    errors[rawLat ? "lng" : "lat"] = "Enter both latitude and longitude, or leave both empty.";
    return { lat: null, lng: null };
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!COORD.test(rawLat) || lat < -90 || lat > 90) errors.lat = "Enter a latitude between -90 and 90, for example -15.3875.";
  if (!COORD.test(rawLng) || lng < -180 || lng > 180) errors.lng = "Enter a longitude between -180 and 180, for example 28.3228.";
  return { lat, lng };
}

/** The fields shared by "add a property" and "edit details". */
function details(form: FormLike, errors: FieldErrors): ListingDetails {
  const gender = text(form, "gender");
  if (!(GENDERS as readonly string[]).includes(gender)) errors.gender = "Choose who can stay.";
  const facilities = form
    .getAll("facilities")
    .filter((v): v is string => typeof v === "string")
    .filter((v, i, all) => FACILITY_KEYS.includes(v) && all.indexOf(v) === i);
  return {
    name: required(form, "name", "property name", LIMITS.name.min, LIMITS.name.max, errors),
    area: required(form, "area", "area", LIMITS.area.min, LIMITS.area.max, errors),
    address: optional(form, "address", LIMITS.address, errors),
    description: optional(form, "description", LIMITS.description, errors),
    house_rules: optional(form, "house_rules", LIMITS.house_rules, errors),
    gender: gender as GenderPolicy,
    gender_note: optional(form, "gender_note", LIMITS.gender_note, errors),
    facilities: FACILITY_KEYS.filter((k) => facilities.includes(k)),
    deposit_note: optional(form, "deposit_note", LIMITS.deposit_note, errors),
    min_stay_note: optional(form, "min_stay_note", LIMITS.min_stay_note, errors),
    ...coordinates(form, errors),
  };
}

/**
 * The new-property form. The business is the owner's own: with one business it is used without asking, with more
 * the form must name one of them. institution_id is never set (it is only for university hostels).
 */
export function parseNewListing(form: FormLike, businessIds: readonly string[]): Parsed<NewListingRow> {
  const errors: FieldErrors = {};
  if (!businessIds.length) return { ok: false, errors: { form: createMessage("NO_BUSINESS") } };
  let partnerId = businessIds[0];
  if (businessIds.length > 1) {
    partnerId = text(form, "partner_id");
    if (!businessIds.includes(partnerId)) errors.partner_id = "Choose the business that runs this property.";
  }
  const type = text(form, "type");
  if (!(OWNER_LISTING_TYPES as readonly string[]).includes(type)) errors.type = "Choose the type of property.";
  const rentUnit = text(form, "rent_unit");
  if (!RENT_UNIT_OPTIONS.some((o) => o.value === rentUnit)) errors.rent_unit = "Choose how room prices are charged.";
  const d = details(form, errors);
  if (Object.keys(errors).length) return { ok: false, errors };
  const row: NewListingRow = { partner_id: partnerId, type: type as ListingType, rent_unit: rentUnit as RentUnit, ...d };
  return { ok: true, data: row };
}

/** The "edit details" form: the update-able columns, without the price unit. */
export function parseListingEdit(form: FormLike): Parsed<{ listingId: string; row: ListingDetails }> {
  const listingId = text(form, "listing_id");
  if (!UUID.test(listingId)) return { ok: false, errors: { form: createMessage("BAD_INPUT") } };
  const errors: FieldErrors = {};
  const row = details(form, errors);
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, data: { listingId, row } };
}

const ROOM_NUMBER = /^[\p{L}\p{N}][\p{L}\p{N} ./-]*$/u;
const PRICE = /^\d+(\.\d{1,2})?$/;

/** The "add a room" form. Capacity always comes from the room type; it is never read from the form. */
export function parseNewRoom(form: FormLike): Parsed<NewRoomRow> {
  const listingId = text(form, "listing_id");
  if (!UUID.test(listingId)) return { ok: false, errors: { form: createMessage("BAD_INPUT") } };
  const errors: FieldErrors = {};

  const roomNumber = text(form, "room_number");
  if (!roomNumber) errors.room_number = "Enter the room number.";
  else if (roomNumber.length > LIMITS.room_number) errors.room_number = `Use ${LIMITS.room_number} characters or fewer.`;
  else if (!ROOM_NUMBER.test(roomNumber)) errors.room_number = "Use letters, numbers, spaces, dots, dashes or slashes.";

  const roomType = text(form, "room_type");
  if (!(ROOM_TYPES as readonly string[]).includes(roomType)) errors.room_type = "Choose the room type.";

  const rawFloor = text(form, "floor");
  let floor: number | null = null;
  if (rawFloor) {
    floor = Number(rawFloor);
    if (!/^-?\d{1,3}$/.test(rawFloor) || floor < LIMITS.floor.min || floor > LIMITS.floor.max) {
      errors.floor = `Enter a whole number from ${LIMITS.floor.min} to ${LIMITS.floor.max}, or leave it empty.`;
    }
  }

  const wing = optional(form, "wing", LIMITS.wing, errors);

  const gender = text(form, "gender");
  if (gender && !(GENDERS as readonly string[]).includes(gender)) errors.gender = "Choose who can stay in this room.";

  const rawPrice = text(form, "price").replace(/,/g, "").replace(/^K/i, "");
  const price = Number(rawPrice);
  if (!PRICE.test(rawPrice)) errors.price = "Enter an amount in kwacha, for example 1350.";
  else if (price <= 0) errors.price = "Enter an amount greater than K0.";
  else if (price > PRICE_MAX) errors.price = "Enter K100,000 or less.";

  if (Object.keys(errors).length) return { ok: false, errors };
  const type = roomType as RoomType;
  return {
    ok: true,
    data: {
      listing_id: listingId,
      room_number: roomNumber,
      room_type: type,
      capacity: CAPACITY[type],
      floor,
      wing,
      gender: (gender || null) as GenderPolicy | null,
      price_zmw: price,
    },
  };
}

export type SubmitCheck = { ok: true } | { ok: false; code: "INVALID_TRANSITION" | "NO_ROOMS" };

/**
 * Whether "Submit for review" is offered and allowed: a draft, with at least one room, when state_transitions allows
 * draft to awaiting_moderation. submit_listing_for_moderation itself does not check rooms, so the app does.
 */
export function canSubmitForReview(rows: readonly TransitionRow[], moderation: ModerationState, roomCount: number): SubmitCheck {
  if (moderation !== "draft" || !allowedMoves(rows, "listing", moderation).includes("awaiting_moderation")) return { ok: false, code: "INVALID_TRANSITION" };
  if (roomCount < 1) return { ok: false, code: "NO_ROOMS" };
  return { ok: true };
}

/** Plain wording for the owner's create, edit, room and submit actions. */
export function createMessage(code: string): string {
  switch (code) {
    case "NOT_ALLOWED":
    case "42501":
      return "You can only change your own properties.";
    case "INVALID_TRANSITION":
      return "This property cannot be submitted for review from its current state. Refresh the page to see the latest state.";
    case "NO_ROOMS":
      return "Add at least one room before you submit the property for review.";
    case "ROOM_NUMBER_TAKEN":
      return "This property already has a room with that number. Use another number.";
    case "NO_BUSINESS":
      return "Set up your business first. Then you can add a property.";
    case "SAVED_NOT_FOUND":
      return "Your property may have been saved, but we could not open it. Check My properties before you try again.";
    case "LISTING_NOT_FOUND":
      return "We could not find that property.";
    case "23514":
      return "Some details are not valid. Check the form and try again.";
    case "BAD_INPUT":
      return "Something went wrong. Refresh the page and try again.";
    default:
      return MESSAGES[code] ?? "Something went wrong. Please try again.";
  }
}
