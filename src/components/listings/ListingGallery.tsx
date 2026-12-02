"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { photoAlt } from "@/lib/photos/photos";
import { ListingImage } from "./ListingImage";

export type GalleryPhoto = { id: string; url: string; caption: string | null };

/**
 * The owner's photos on the public property page, cover first. One photo at a time in a frame of fixed height, so
 * the page never jumps. Previous and Next are ordinary buttons (Tab, Enter, Space) and wrap round at the ends.
 * The "Photo 2 of 5" line is announced when it changes. The caption is the alt text; without one it is
 * "Photo 2 of Riverside Hall".
 */
export function ListingGallery({ listingId, listingName, photos }: { listingId: string; listingName: string; photos: GalleryPhoto[] }) {
  const [index, setIndex] = useState(0);
  const total = photos.length;
  if (!total) return null;
  const i = Math.min(index, total - 1);
  const photo = photos[i];
  const go = (step: number) => setIndex((n) => (n + step + total) % total);

  return (
    <section className="pgallery" aria-labelledby="pgallery-h">
      <h2 id="pgallery-h" className="sr-only">
        Photos of {listingName}
      </h2>
      <figure className="pg-frame">
        <ListingImage
          key={photo.id}
          id={listingId}
          src={photo.url}
          alt={photoAlt(photo.caption, i, listingName)}
          sizes="(max-width: 72rem) 100vw, 72rem"
          eager={i === 0}
        />
        {photo.caption ? <figcaption aria-hidden="true">{photo.caption}</figcaption> : null}
      </figure>
      {total > 1 ? (
        <div className="pg-controls">
          <button type="button" className="btn sm" onClick={() => go(-1)}>
            <Icon name="chev-l" />
            <span>Previous photo</span>
          </button>
          <p className="muted small" aria-live="polite">
            Photo {i + 1} of {total}
          </p>
          <button type="button" className="btn sm" onClick={() => go(1)}>
            <span>Next photo</span>
            <Icon name="chev-r" />
          </button>
        </div>
      ) : null}
    </section>
  );
}
