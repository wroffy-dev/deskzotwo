"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { startStudioSite } from "@/actions/site-studio";
import { checkNewSiteKey, siteQuery } from "@/lib/sites/keys";

/**
 * Makes the website from the design and opens it in the editor. With `another` (the workspace has a website and its plan
 * allows one more), it asks what to call the new one and its address name first: <name>.<workspace>.<sites domain>.
 */
export function StartFromDesign({ design, versionId, name, another }: { design: string; versionId: string; name: string; another?: { workspaceSlug: string; sitesDomain: string | null } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const suggested = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^[^a-z]+/, "")
    .slice(0, 30);
  const address = keyTouched ? key : suggested;
  const keyCheck = another && address ? checkNewSiteKey(address) : null;
  return (
    <div className="space-y-3">
      {another && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium text-text">What to call it</span>
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="Bakery" className="h-9 w-full rounded-md border border-line-strong bg-surface px-2 text-text" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-text">Address name</span>
            <input
              value={address}
              onChange={(e) => {
                setKeyTouched(true);
                setKey(e.target.value.toLowerCase());
              }}
              maxLength={30}
              placeholder="bakery"
              className="h-9 w-full rounded-md border border-line-strong bg-surface px-2 font-mono text-text"
            />
          </label>
          <p className="text-sm text-muted sm:col-span-2">
            {keyCheck && !keyCheck.ok ? (
              <span className="text-danger">{keyCheck.error}</span>
            ) : (
              <>
                Its address: <span className="font-mono text-text">{`${address || "name"}.${another.workspaceSlug}.${another.sitesDomain ?? "<sites domain>"}`}</span>
              </>
            )}
          </p>
        </div>
      )}
      <button
        type="button"
        disabled={busy || (!!another && (!keyCheck || !keyCheck.ok))}
        onClick={async () => {
          setBusy(true);
          setError("");
          const out = await startStudioSite(design, versionId, another ? { key: address, name: label.trim() || null } : undefined);
          if (!out.ok) {
            setBusy(false);
            setError(out.error);
            return;
          }
          router.push(`/site/editor${siteQuery(out.data.key)}`);
        }}
        className="inline-flex h-10 items-center gap-2 rounded-md bg-brand px-4 text-sm font-semibold text-brand-contrast hover:brightness-110 disabled:opacity-60"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} {another ? "Add this website" : "Build my website"} from {name}
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
