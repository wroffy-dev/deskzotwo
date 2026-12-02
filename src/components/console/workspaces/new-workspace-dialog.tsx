"use client";

import { useState } from "react";
import { Building2 } from "lucide-react";
import { consoleCreateWorkspace } from "@/actions/platform/console-new-workspace";
import { CopyButton, CopyField } from "@/components/console/kit/copy-field";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";

/**
 * Workspaces › New workspace (src/lib/platform/new-workspace.ts): staff set a workspace up for a customer —
 * company, address, one plan, country, owner. Once queued, the owner's temporary password is shown here
 * once, with the address, to pass on; the owner chooses their own at the first sign-in. With database servers of
 * ours ready, staff may choose where its database goes; left alone, its country decides (src/lib/platform/db-servers.ts).
 */

type DbServerChoice = { id: string; name: string; placeCountries: string[] };
type Options = { plans: { key: string; name: string }[]; countries: { code: string; name: string }[]; suffix: string; dbServers?: DbServerChoice[] };

/** Where its country sends a new workspace: the server that names it, else the one taking the rest, else the CRM's own. */
function serverForCountry(servers: DbServerChoice[], country: string): string {
  const s = servers.find((d) => d.placeCountries.includes(country)) ?? servers.find((d) => d.placeCountries.includes("*"));
  return s ? s.name : "the CRM's own server";
}
type Created = { url: string; ownerEmail: string; temporaryPassword: string; slug: string };

/** "Bisleri Water Pvt Ltd" → "bisleriwater": letters and digits of the name, without the company-kind words. */
function suggestSlug(company: string): string {
  const words = company
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["pvt", "private", "ltd", "limited", "llp", "inc", "co", "company", "the"].includes(w));
  return words.join("").slice(0, 40);
}

export function NewWorkspaceButton(options: Options) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Building2 className="h-4 w-4" aria-hidden /> New workspace
      </Button>
      {open && <NewWorkspaceDialog {...options} onClose={() => setOpen(false)} />}
    </>
  );
}

function NewWorkspaceDialog({ plans, countries, suffix, dbServers = [], onClose }: Options & { onClose: () => void }) {
  const action = useConsoleAction<Created>();
  const [company, setCompany] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [planKey, setPlanKey] = useState(plans[0]?.key ?? "");
  const [country, setCountry] = useState("IN");
  const [dbServer, setDbServer] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [created, setCreated] = useState<Created | null>(null);

  if (created) {
    const message = [`Your Deskzo workspace is ready at ${created.url}`, `Sign in with ${created.ownerEmail}`, `Temporary password: ${created.temporaryPassword}`, "You will choose your own password at the first sign-in."].join("\n");
    return (
      <Dialog open onClose={onClose} title="Workspace created">
        <div className="space-y-3 text-sm">
          <p className="text-muted">It is being set up — usually a minute. Pass these on to the owner. The password is shown only now.</p>
          <dl className="space-y-2">
            <div>
              <dt className="text-xs text-muted">Address</dt>
              <dd>
                <CopyField value={created.url} label="address" />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Owner</dt>
              <dd className="font-mono text-xs">{created.ownerEmail}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Temporary password</dt>
              <dd>
                <CopyField value={created.temporaryPassword} label="temporary password" />
              </dd>
            </div>
          </dl>
          <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              Copy the whole message <CopyButton value={message} label="Copy the message for the owner" />
            </span>
            <Button type="button" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} title="New workspace">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          action.run(() => consoleCreateWorkspace({ companyName: company, slug, planKey, ownerName, ownerEmail, country, dbServer }), {
            success: "Workspace created — it is being set up.",
            onDone: (data) => data && setCreated(data),
          });
        }}
      >
        <div>
          <Label htmlFor="nw-company">Company</Label>
          <Input
            id="nw-company"
            value={company}
            onChange={(e) => {
              setCompany(e.target.value);
              if (!slugTouched) setSlug(suggestSlug(e.target.value));
            }}
            placeholder="Bisleri Water Pvt Ltd"
            required
          />
        </div>
        <div>
          <Label htmlFor="nw-slug">Address</Label>
          <div className="flex items-center gap-1">
            <Input
              id="nw-slug"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
              }}
              placeholder="bisleriwater"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
            <span className="shrink-0 font-mono text-xs text-muted">{suffix}</span>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="nw-plan">Plan</Label>
            <Select id="nw-plan" value={planKey} onChange={(e) => setPlanKey(e.target.value)} required>
              {plans.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="nw-country">Country</Label>
            <Select id="nw-country" value={country} onChange={(e) => setCountry(e.target.value)}>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
        {dbServers.length > 0 && (
          <div>
            <Label htmlFor="nw-db">Database server</Label>
            <Select id="nw-db" value={dbServer} onChange={(e) => setDbServer(e.target.value)}>
              <option value="">By its country: {serverForCountry(dbServers, country)}</option>
              <option value="own">The CRM&apos;s own server</option>
              {dbServers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="nw-owner">Owner&apos;s name</Label>
            <Input id="nw-owner" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
          </div>
          <div>
            <Label htmlFor="nw-email">Owner&apos;s email</Label>
            <Input id="nw-email" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} required />
          </div>
        </div>
        {action.error && <p className="text-sm text-danger">{action.error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" size="sm" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={action.pending}>
            {action.pending ? "Creating…" : "Create workspace"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
