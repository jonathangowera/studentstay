import Link from "next/link";
import { Icon } from "@/components/ui/Icon";

/** The "Add a property" button, used on My properties and the owner overview. */
export function AddPropertyButton({ className = "btn primary" }: { className?: string }) {
  return (
    <Link className={className} href="/owner/listings/new">
      <Icon name="plus" />
      <span>Add a property</span>
    </Link>
  );
}

/** Shown when the owner has no properties yet: the three steps and the button. */
export function AddPropertySteps({ as: Title = "h2" }: { as?: "h2" | "h3" }) {
  return (
    <div className="empty">
      <Icon name="building" />
      <Title className="empty-t">You have no properties yet.</Title>
      <p>Adding one takes three steps:</p>
      <ol className="add-steps">
        <li>Add the details: name, area, who can stay and facilities.</li>
        <li>Add the rooms. The beds are created from each room type.</li>
        <li>Submit it for review. Students see it once it is published.</li>
      </ol>
      <AddPropertyButton />
    </div>
  );
}
