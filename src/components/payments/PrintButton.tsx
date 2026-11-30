"use client";

import { Icon } from "@/components/ui/Icon";

/** Opens the browser's print dialog. The header and this button are hidden on paper. */
export function PrintButton() {
  return (
    <button className="btn no-print" type="button" onClick={() => window.print()}>
      <Icon name="file" />
      <span>Print receipt</span>
    </button>
  );
}
