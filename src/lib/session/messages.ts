import { safeNextPath } from "@/lib/auth/roles";
import type { EndReason } from "./decide";

/** The words on /sign-in after the app signed someone out. */
export const END_MESSAGES: Record<EndReason, string> = {
  idle: "You were signed out because you were inactive.",
  max: "Your session ended. Please sign in again.",
  invalid: "Please sign in again.",
};

export function isEndReason(value: unknown): value is EndReason {
  return value === "idle" || value === "max" || value === "invalid";
}

/** Pages that are never a useful place to come back to. */
const NO_RETURN = ["/sign-in", "/sign-up", "/forgot-password", "/reset-password", "/auth", "/session"];

/** `/sign-in?reason=<reason>&next=<where they were>`; `next` only for a safe path inside the app. */
export function endedSignInUrl(reason: EndReason, pathWithSearch: string | null): string {
  const safe = safeNextPath(pathWithSearch);
  const path = safe?.split(/[?#]/)[0] ?? "";
  const keep = safe && path !== "/" && !NO_RETURN.some((p) => path === p || path.startsWith(p + "/"));
  return keep ? `/sign-in?reason=${reason}&next=${encodeURIComponent(safe)}` : `/sign-in?reason=${reason}`;
}
