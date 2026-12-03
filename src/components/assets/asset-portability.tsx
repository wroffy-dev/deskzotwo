"use client";

import { useState, useTransition } from "react";
import { Download } from "lucide-react";
import { exportAssets } from "@/actions/it-asset";
import type { AssetFilters } from "@/lib/assets/list-where";
import { ImportDialog } from "@/components/settings/import-dialog";
import { Menu, MenuItem, MenuLabel } from "@/components/ui/menu";

/**
 * Import and Export on the IT assets register (owner, 30 Nov 2026: "import export it asset option here on screen with
 * permission"). Each shown only to whoever may use it — the server asks again either way:
 *
 *   · Export: the register as the filters hold it, as Excel or CSV — src/actions/it-asset.ts `exportAssets`.
 *   · Import: Settings › Import & export's own IT assets import (src/lib/portability/importers/assets.ts), with its
 *     preview, template and refusals — gated in src/actions/data-import.ts.
 */
export function AssetPortability({
  canExport,
  canImport,
  filters,
}: {
  canExport: boolean;
  canImport: boolean;
  filters: AssetFilters;
}) {
  if (!canExport && !canImport) return null;
  return (
    <div className="flex items-start gap-1">
      {canImport && (
        <ImportDialog
          areaKey="assets"
          areaLabel="IT assets"
          title="Import IT assets"
          intro={
            <div className="space-y-2 text-sm text-muted">
              <p>
                One row an asset. A row is matched to the register by its <strong className="text-text">Serial number</strong>, then
                its <strong className="text-text">Asset tag</strong>; a match is updated, anything else is added. A blank cell leaves
                that field as it is.
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs">
                <li>
                  A new asset needs an Asset tag, a Name, a Kind (one of Settings › Asset types) and an Ownership: INTERNAL,
                  DEPLOYED or CLIENT_OWNED.
                </li>
                <li>
                  Owner company, Site company and Vendor must already be in the CRM, and the Custodian must be somebody in the
                  workspace, by name or email.
                </li>
                <li>Dates as 2026-11-30 or 30/11/2026.</li>
              </ul>
            </div>
          }
        />
      )}
      {canExport && <ExportMenu filters={filters} />}
    </div>
  );
}

function ExportMenu({ filters }: { filters: AssetFilters }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function download(format: "xlsx" | "csv") {
    setError(null);
    startTransition(async () => {
      const result = await exportAssets(filters, format);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const bytes = Uint8Array.from(atob(result.data.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: result.data.contentType }));
      const link = document.createElement("a");
      link.href = url;
      link.download = result.data.filename;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Menu label={pending ? "Preparing…" : "Export"} width={220}>
        {(close) => (
          <>
            <MenuLabel>The assets on screen, with these filters</MenuLabel>
            <MenuItem
              disabled={pending}
              onClick={() => {
                close();
                download("xlsx");
              }}
            >
              <span className="inline-flex items-center gap-2">
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Excel (.xlsx)
              </span>
            </MenuItem>
            <MenuItem
              disabled={pending}
              onClick={() => {
                close();
                download("csv");
              }}
            >
              <span className="inline-flex items-center gap-2">
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                CSV
              </span>
            </MenuItem>
          </>
        )}
      </Menu>
      {error && (
        <span role="alert" className="max-w-xs text-right text-xs text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
