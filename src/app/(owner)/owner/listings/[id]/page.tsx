import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { AddRoomForm } from "@/components/owner/AddRoomForm";
import { ConfirmAvailability } from "@/components/owner/ConfirmAvailability";
import { EditDetailsForm } from "@/components/owner/ListingForm";
import { DocumentsPanel } from "@/components/documents/DocumentsPanel";
import { PhotosPanel, type PanelPhoto } from "@/components/owner/PhotosPanel";
import { kindsFor } from "@/lib/documents/labels";
import { groupCurrent, listingDocuments, type DocumentRow } from "@/server/documents";
import { SubmitForReview } from "@/components/owner/SubmitForReview";
import { RoomsBoard, type BoardRoom } from "@/components/owner/RoomsBoard";
import { BedCounts } from "@/components/ui/BedCounts";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT, formatUpdated, perUnit } from "@/lib/format";
import { ownerBedMoves } from "@/lib/listings/beds";
import { RENT_UNIT_OPTIONS, canSubmitForReview } from "@/lib/listings/create";
import { LISTING_TYPE_LABEL, moderationBadge, verificationBadge } from "@/lib/listings/labels";
import type { TransitionRow } from "@/lib/transitions";
import { createClient } from "@/lib/supabase/server";
import { NOTE_STATES, ownerBusinesses, ownerListingDetail, ownerModerationNote, type OwnerListingDetail } from "@/server/owner";
import { listingPhotos } from "@/server/photos";
import { transitionsFor } from "@/server/tickets";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Rooms and beds" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OwnerListing(props: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await props.params;
  const session = await requireRole("owner", UUID.test(id) ? `/owner/listings/${id}` : "/owner/listings");
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  let listing: OwnerListingDetail | null = null;
  let rows: TransitionRow[] = [];
  let listingRows: TransitionRow[] = [];
  let errorRef: string | null = null;
  try {
    const businesses = await ownerBusinesses(supabase, session.userId);
    [listing, rows, listingRows] = await Promise.all([
      ownerListingDetail(
        supabase,
        businesses.map((b) => b.id),
        id,
      ),
      transitionsFor(supabase, "bed"),
      transitionsFor(supabase, "listing"),
    ]);
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load owner listing", err).reference;
  }
  if (!errorRef && !listing) notFound();
  // The owner's own documents on this listing, after the listing was found to be theirs. A failure leaves the rest working.
  let ownerDocs: { rows: DocumentRow[]; errorRef: string | null } | null = null;
  if (listing) {
    try {
      ownerDocs = { rows: await listingDocuments(supabase, session.userId, listing.id), errorRef: null };
    } catch (err) {
      unstable_rethrow(err);
      ownerDocs = { rows: [], errorRef: reportError("load owner documents", err).reference };
    }
  }
  const docGroups = groupCurrent(ownerDocs?.rows ?? []);
  // The property's photos, after the listing was found to be the owner's. A failure leaves the rest working.
  let photos: { rows: PanelPhoto[]; errorRef: string | null } | null = null;
  if (listing) {
    try {
      photos = { rows: (await listingPhotos(supabase, listing.id)).map((p) => ({ id: p.id, url: p.url, caption: p.caption })), errorRef: null };
    } catch (err) {
      unstable_rethrow(err);
      photos = { rows: [], errorRef: reportError("load listing photos", err).reference };
    }
  }

  const submit = listing ? canSubmitForReview(listingRows, listing.moderation, listing.rooms.length) : null;
  const justCreated = (await props.searchParams)?.created === "1";

  // The moderator's note, only for the owner's own listing (found above) when it is Suspended or Requires review.
  // A failure here leaves the rest of the page working.
  let note: { text: string | null; errorRef: string | null } | null = null;
  if (listing && NOTE_STATES.includes(listing.moderation)) {
    try {
      note = { text: await ownerModerationNote(supabase, listing.id), errorRef: null };
    } catch (err) {
      unstable_rethrow(err);
      note = { text: null, errorRef: reportError("load moderation note", err).reference };
    }
  }

  const rooms: BoardRoom[] = listing
    ? listing.rooms.map((r) => ({
        id: r.id,
        number: r.room_number,
        type: r.room_type,
        price: r.price_zmw,
        wing: r.wing,
        beds: r.beds.map((b) => ({
          id: b.id,
          label: b.label,
          state: b.state,
          note: b.state_note,
          changedText: `Changed ${formatDateTimeCAT(b.state_changed_at)}`,
          moves: ownerBedMoves(rows, b.state),
        })),
      }))
    : [];

  return (
    <div className="stack">
      <p>
        <Link href="/owner/listings" className="back">
          <Icon name="arrow-l" />
          <span>My properties</span>
        </Link>
      </p>
      {errorRef ? <ErrorNotice message="We could not load this property just now. Please try again." reference={errorRef} /> : null}
      {listing ? (
        <>
          <div className="page-head">
            <div>
              <h1>{listing.name}</h1>
              <p className="sub">
                {LISTING_TYPE_LABEL[listing.type]} · {listing.area} · {formatUpdated(listing.last_updated_at)}. Times are Central Africa Time.
              </p>
            </div>
            <div className="actions">
              <StatusPill {...moderationBadge(listing.moderation)} />
              <StatusPill {...verificationBadge(listing.verification)} />
            </div>
          </div>
          {justCreated ? (
            <Callout tone="ok" title="Draft saved" role="status">
              Next, add the rooms. Then submit the property for review. Students cannot see it until it is published.
            </Callout>
          ) : null}
          {note ? (
            note.errorRef ? (
              <ErrorNotice message="We could not load the moderator's note just now. Please try again." reference={note.errorRef} />
            ) : (
              <Callout tone={listing.moderation === "suspended" ? "warn" : "bad"} title={`Note from the moderator (${moderationBadge(listing.moderation).label})`}>
                {note.text ?? "The moderator did not add a note."}
              </Callout>
            )
          ) : null}
          {listing.moderation === "draft" ? (
            <section className="card" aria-labelledby="review-h">
              <div className="card-h">
                <div>
                  <h2 id="review-h">Submit for review</h2>
                  <p className="sub">Step 3 of 3. The system administrator reviews the property. Students see it once it is published.</p>
                </div>
              </div>
              <div className="card-b">
                {submit?.ok ? (
                  <SubmitForReview listingId={listing.id} name={listing.name} roomCount={listing.rooms.length} />
                ) : submit?.code === "NO_ROOMS" ? (
                  <p className="muted">Add at least one room below, then submit the property for review.</p>
                ) : (
                  <p className="muted">This property cannot be submitted for review just now. Refresh the page to see its latest state.</p>
                )}
              </div>
            </section>
          ) : null}
          {listing.moderation === "awaiting_moderation" ? (
            <Callout tone="info" title="Waiting for review">
              The system administrator reviews the property. It appears to students when it is published. You can still add rooms and edit the details.
            </Callout>
          ) : null}
          <section className="card" aria-labelledby="sum-h">
            <div className="card-h">
              <div>
                <h2 id="sum-h">Beds by state</h2>
                <p className="sub">Confirm availability whenever you check it, so students see it is current.</p>
              </div>
              <ConfirmAvailability listingId={listing.id} name={listing.name} />
            </div>
            <div className="card-b">
              <BedCounts counts={listing.bedCounts} label={`Beds at ${listing.name} by state`} />
            </div>
          </section>
          <Callout tone="info" title="What you can change here">
            Block a free bed for maintenance and free it again, mark a reserved bed occupied when the student moves in, and mark it available when they
            move out. Held and pending approval beds are set by an application.
          </Callout>
          <section className="card" aria-labelledby="rooms-h">
            <div className="card-h">
              <h2 id="rooms-h">Rooms and beds</h2>
            </div>
            <div className="card-b">
              {rooms.length ? (
                <RoomsBoard listingId={listing.id} rooms={rooms} unitLabel={perUnit(listing.rent_unit)} />
              ) : (
                <EmptyState icon="bed" title="This property has no rooms yet.">
                  Add a room below. Its beds are created from the room type.
                </EmptyState>
              )}
            </div>
          </section>
          <AddRoomForm listingId={listing.id} unitLabel={perUnit(listing.rent_unit)} />
          {photos?.errorRef ? <ErrorNotice message="We could not load the photos just now. Please try again." reference={photos.errorRef} /> : null}
          {photos && !photos.errorRef ? <PhotosPanel listingId={listing.id} listingName={listing.name} photos={photos.rows} /> : null}
          <section className="card" aria-labelledby="details-h">
            <div className="card-h">
              <div>
                <h2 id="details-h">Property details</h2>
                <p className="sub">Distances to campuses are added by the platform team.</p>
              </div>
            </div>
            <div className="card-b">
              <details className="disclose">
                <summary>Edit details</summary>
                <EditDetailsForm
                  listingId={listing.id}
                  published={listing.moderation === "published"}
                  unitText={(() => {
                    const o = RENT_UNIT_OPTIONS.find((u) => u.value === listing.rent_unit);
                    return o ? `${o.label}. ${o.hint}` : listing.rent_unit;
                  })()}
                  initial={{
                    name: listing.name,
                    area: listing.area,
                    address: listing.address ?? "",
                    description: listing.description ?? "",
                    house_rules: listing.house_rules ?? "",
                    gender: listing.gender,
                    gender_note: listing.gender_note ?? "",
                    facilities: listing.facilities ?? [],
                    deposit_note: listing.deposit_note ?? "",
                    min_stay_note: listing.min_stay_note ?? "",
                    lat: listing.lat === null || listing.lat === undefined ? "" : String(listing.lat),
                    lng: listing.lng === null || listing.lng === undefined ? "" : String(listing.lng),
                  }}
                />
              </details>
            </div>
          </section>
          {ownerDocs?.errorRef ? <ErrorNotice message="We could not load your documents just now. Please try again." reference={ownerDocs.errorRef} /> : null}
          {ownerDocs && !ownerDocs.errorRef ? (
            <DocumentsPanel
              id="owner-docs"
              title="Owner documents"
              intro="Proof of ownership and your ID for this property. When a university's accommodation office verifies the proof of ownership, the property shows the Verified listing information badge. Not a guarantee."
              target={{ listingId: listing.id }}
              kinds={kindsFor("owner")}
              current={docGroups.current}
              history={docGroups.history}
              canUpload
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
