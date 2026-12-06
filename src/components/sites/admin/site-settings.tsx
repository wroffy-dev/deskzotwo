"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ExternalLink } from "lucide-react";
import { saveSiteSettings, type SiteAdminView } from "@/actions/site-admin";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";

/**
 * Website › Settings (owner, 6 Dec 2026 — src/actions/site-admin.ts): what the website is called here, where it lives,
 * who its enquiries go to, and whether search engines may show it. Saved together.
 */
export function SiteSettings({ site, people }: { site: SiteAdminView; people: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(site.name ?? "");
  const [owner, setOwner] = useState(site.enquiryOwnerUserId ?? "");
  const [shown, setShown] = useState(!site.searchHidden);
  const [error, setError] = useState<string | null>(null);
  const changed = name.trim() !== (site.name ?? "") || owner !== (site.enquiryOwnerUserId ?? "") || shown === site.searchHidden;

  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveSiteSettings(site.key, { name: name.trim(), enquiryOwnerUserId: owner || null, searchHidden: !shown });
      if (!r.ok) return setError(r.error);
      toast.success("Website settings saved.");
      router.refresh();
    });

  return (
    <div className="max-w-2xl space-y-4">
      <Card>
        <CardHeader className="text-sm font-medium text-text">Name and address</CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="max-w-sm space-y-1.5">
            <Label htmlFor="site-name">Name in Deskzo</Label>
            <Input id="site-name" value={name} maxLength={80} placeholder={site.siteName} onChange={(e) => setName(e.target.value)} aria-describedby="site-name-help" />
            <p id="site-name-help" className="text-xs text-muted">
              What your websites are listed as here. Visitors see the name set in the editor, {site.siteName}.
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-medium text-text">Address</p>
            {site.address ? (
              <p className="flex flex-wrap items-center gap-2 text-muted">
                <span className="font-mono">{site.address.replace(/^https?:\/\//, "")}</span>
                {site.published && (
                  <a href={site.address} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-brand hover:underline">
                    Open <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                )}
              </p>
            ) : (
              <p className="text-muted">Websites aren&apos;t switched on for this server yet.</p>
            )}
            <p className="text-xs text-muted">Using your own domain, such as www.yourbusiness.com, isn&apos;t available yet.</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="text-sm font-medium text-text">Enquiries</CardHeader>
        <CardContent className="space-y-2 text-sm text-muted">
          <p>
            {site.leadsOn
              ? "Each message from the website's enquiry form becomes a lead. It goes by the lead assignment rules, as any website enquiry does, or to one person."
              : "Your plan has no Leads, so each message is saved as a contact, and the person chosen here is told about it."}
          </p>
          <Select aria-label="Who the website's enquiries go to" className="max-w-xs" value={owner} disabled={pending} onChange={(e) => setOwner(e.target.value)}>
            <option value="">The lead assignment rules</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="text-sm font-medium text-text">Search engines</CardHeader>
        <CardContent className="space-y-2 text-sm text-muted">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p id="site-search-label" className="font-medium text-text">
                Show this website in search engines
              </p>
              <p id="site-search-help">
                On, Google and AI search can find and show it. Off, it stays at its address for anyone you send it to, but its pages ask search engines to leave it out.
                While it still has its design&apos;s sample details it&apos;s left out anyway.
              </p>
            </div>
            <Switch checked={shown} onChange={setShown} disabled={pending} aria-labelledby="site-search-label" aria-describedby="site-search-help" />
          </div>
        </CardContent>
      </Card>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button disabled={pending || !changed} onClick={save}>
        {pending ? "Saving…" : "Save settings"}
      </Button>
    </div>
  );
}
