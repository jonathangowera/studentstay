import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { BedState } from "@/lib/listings/labels";

type Client = SupabaseClient<Database>;

export type GuardedBedResult = { ok: true } | { ok: false; code: "STATE_CHANGED" } | { ok: false; error: unknown };

/**
 * Change a bed's state, guarded on the state that was read: .eq('state', from). A bed changed in the meantime is never
 * overwritten (STATE_CHANGED). Used by the owner bed board and by Check in, Check out and Cancel on bookings.
 * The caller has already checked the person's scope and that state_transitions allows from -> to.
 */
export async function updateBedGuarded(supabase: Client, bedId: string, from: BedState, to: BedState, note: string | null): Promise<GuardedBedResult> {
  const { data, error } = await supabase.from("beds").update({ state: to, state_note: note }).eq("id", bedId).eq("state", from).select("id");
  if (error) return { ok: false, error };
  if (!data?.length) return { ok: false, code: "STATE_CHANGED" };
  return { ok: true };
}
