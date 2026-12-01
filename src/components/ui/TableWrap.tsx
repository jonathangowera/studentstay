/**
 * The sideways-scrolling box around a wide table. A table that scrolls must be reachable by keyboard (axe rule
 * scrollable-region-focusable), so the box is a focusable, named region: Tab reaches it and the arrow keys scroll it.
 * The label names the table, for example "Users by role" or "Recent audit events".
 */
export function TableWrap({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="tbl-wrap" tabIndex={0} role="region" aria-label={label}>
      {children}
    </div>
  );
}
