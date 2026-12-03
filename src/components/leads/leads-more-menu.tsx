"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { exportLeadsCsv } from "@/actions/lead";
import { Menu, MenuItem } from "@/components/ui/menu";

/**
 * The Leads list's less used actions behind "⋯" (owner, 28 Nov 2026: the header was two rows) — Export, and Ved's
 * Find lookalikes where it's offered. The export is the same as the button it replaces: the same action and its rules.
 */
export function LeadsMoreMenu({ lookalikes }: { lookalikes: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function exportCsv() {
    setError(null);
    setBusy(true);
    const result = await exportLeadsCsv().catch(() => ({ ok: false as const, error: "Couldn't export just now. Try again." }));
    setBusy(false);
    if (!result.ok) return setError(result.error);
    const url = URL.createObjectURL(new Blob([result.data.csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = result.data.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="relative">
      <Menu
        label="More actions"
        icon={MoreHorizontal}
        width={220}
        iconClassName="inline-grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line-strong bg-surface text-muted transition-colors hover:bg-surface-sunken hover:text-text"
      >
        {(close) => (
          <>
            <MenuItem
              disabled={busy}
              onClick={() => {
                close();
                void exportCsv();
              }}
            >
              {busy ? "Exporting…" : "Export as CSV"}
            </MenuItem>
            {lookalikes && (
              <MenuItem
                onClick={() => {
                  close();
                  router.push("/leads/lookalikes");
                }}
              >
                Find lookalikes
              </MenuItem>
            )}
          </>
        )}
      </Menu>
      {error && <span className="absolute right-0 top-full mt-1 w-64 text-right text-xs text-danger">{error}</span>}
    </div>
  );
}
