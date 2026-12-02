"use client";

import { useFormStatus } from "react-dom";

export function SubmitButton({
  children,
  pendingText,
  className = "btn primary",
  disabled = false,
  describedBy,
}: {
  children: React.ReactNode;
  pendingText: string;
  className?: string;
  /** Also disabled while the form is not ready, for example until the weights total 100. */
  disabled?: boolean;
  describedBy?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button className={className} type="submit" disabled={pending || disabled} aria-disabled={pending || disabled} aria-describedby={describedBy}>
      {pending ? pendingText : children}
    </button>
  );
}
