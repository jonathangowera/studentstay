import type { Metadata } from "next";
import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import { NewListingForm } from "@/components/owner/ListingForm";
import { ErrorNotice } from "@/components/ui/Callout";
import { Icon } from "@/components/ui/Icon";
import { reportError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { ownerBusinesses, type Business } from "@/server/owner";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Add a property" };

/** /owner/listings/new: create a draft property for one of the owner's own businesses. */
export default async function NewOwnerListing() {
  const session = await requireRole("owner", "/owner/listings/new");
  let businesses: Business[] | null = null;
  let errorRef: string | null = null;
  try {
    businesses = await ownerBusinesses(await createClient(), session.userId);
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load owner businesses", err).reference;
  }
  if (businesses && !businesses.length) redirect("/owner/setup");

  return (
    <div className="stack">
      <p>
        <Link href="/owner/listings" className="back">
          <Icon name="arrow-l" />
          <span>My properties</span>
        </Link>
      </p>
      <div className="page-head">
        <div>
          <h1>Add a property</h1>
          <p className="sub">Step 1 of 3: add the details. Next you add rooms, then submit the property for review.</p>
        </div>
      </div>
      {errorRef ? <ErrorNotice message="We could not load your business just now. Please try again." reference={errorRef} /> : null}
      {businesses ? <NewListingForm businesses={businesses} /> : null}
    </div>
  );
}
