"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ExternalLink } from "lucide-react";
import { saveSiteSettings, type SiteAdminView } from "@/actions/site-admin";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { OFFLINE_WORDS, type OfflineMode } from "@/lib/sites/offline";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";

/**
 * Website › Settings (owner, 6 Dec 2026 — src/actions/site-admin.ts): what the website is called here, where it lives,
 * who its enquiries go to, whether search engines may show it, and whether it is open to visitors or shows a coming-soon
 * or maintenance screen instead (as Elementor's maintenance mode, owner 6 Dec 2026). Saved together.
 */
export function SiteSettings({ site, people }: { site: SiteAdminView; people: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(site.name ?? "");
  const [owner, setOwner] = useState(site.enquiryOwnerUserId ?? "");
  const [shown, setShown] = useState(!site.searchHidden);
  const [mode, setMode] = useState<"open" | OfflineMode>(site.offline?.mode ?? "open");
  const [heading, setHeading] = useState(site.offline?.heading ?? "");
  const [words, setWords] = useState(site.offline?.text ?? "");
  const [orders, setOrders] = useState(site.takes.orders);
  const [onlinePay, setOnlinePay] = useState(site.takes.onlinePay);
  const [bookings, setBookings] = useState(site.takes.bookings);
  const [error, setError] = useState<string | null>(null);
  const offline = mode === "open" ? null : { mode, heading: heading.trim(), text: words.trim() };
  const offlineChanged = JSON.stringify(offline) !== JSON.stringify(site.offline);
  const takes = { orders, bookings, onlinePay: orders && onlinePay };
  const takesChanged = takes.orders !== site.takes.orders || takes.bookings !== site.takes.bookings || takes.onlinePay !== site.takes.onlinePay;
  const changed = name.trim() !== (site.name ?? "") || owner !== (site.enquiryOwnerUserId ?? "") || shown === site.searchHidden || offlineChanged || takesChanged;

  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveSiteSettings(site.key, { name: name.trim(), enquiryOwnerUserId: owner || null, searchHidden: !shown, ...(site.studio ? { offline, takes } : {}) });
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

      {site.studio && (
        <Card>
          <CardHeader className="text-sm font-medium text-text">Orders and bookings</CardHeader>
          <CardContent className="space-y-4 text-sm text-muted">
            <p>
              Off, the website&apos;s checkout, pickup and booking pages show how to call you instead. On, what visitors send comes to{" "}
              <span className="font-medium text-text">Website › Orders</span> and <span className="font-medium text-text">Bookings</span>, and everybody who manages the website is told.
            </p>
            {!site.published ? (
              <p className="rounded-lg border border-line bg-surface-sunken p-3 text-text">This website isn&apos;t published yet, so it takes nothing until it is. What you switch on here starts then.</p>
            ) : (
              site.sampleData && (
                <p className="rounded-lg border border-warning/40 bg-warning-bg p-3 text-warning">
                  The published website still has its design&apos;s sample products and details, so it takes nothing yet. Put in your own in Business details and publish.
                </p>
              )
            )}
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p id="site-orders-label" className="font-medium text-text">
                  Take orders
                </p>
                <p id="site-orders-help">A shop&apos;s checkout and a bakery&apos;s order to collect. Prices are worked out again when an order comes in; customers pay on delivery or at the counter unless online payment is on.</p>
              </div>
              <Switch checked={orders} onChange={setOrders} disabled={pending} aria-labelledby="site-orders-label" aria-describedby="site-orders-help" />
            </div>
            <div className={`flex items-start justify-between gap-4 border-l-2 border-line pl-4 ${orders ? "" : "opacity-60"}`}>
              <div className="space-y-1">
                <p id="site-pay-label" className="font-medium text-text">
                  Let customers pay online
                </p>
                <p id="site-pay-help">
                  Through your own payment gateway, on its payment page. The money is a deposit on the customer&apos;s account until it&apos;s settled against an invoice.{" "}
                  {site.payBlocked ?? "Your gateway is in test mode, so no real money moves."}
                </p>
              </div>
              <Switch checked={orders && onlinePay} onChange={setOnlinePay} disabled={pending || !orders || (!!site.payBlocked && !site.takes.onlinePay)} aria-labelledby="site-pay-label" aria-describedby="site-pay-help" />
            </div>
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p id="site-bookings-label" className="font-medium text-text">
                  Take appointment requests
                </p>
                <p id="site-bookings-help">A clinic&apos;s booking page. Each request waits for you to confirm or decline it. Table reservations come through the Reservations module instead.</p>
              </div>
              <Switch checked={bookings} onChange={setBookings} disabled={pending} aria-labelledby="site-bookings-label" aria-describedby="site-bookings-help" />
            </div>
          </CardContent>
        </Card>
      )}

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

      {site.studio && (
        <Card>
          <CardHeader className="text-sm font-medium text-text">Open to visitors</CardHeader>
          <CardContent className="space-y-3 text-sm text-muted">
            <fieldset className="space-y-2" disabled={pending}>
              <legend className="sr-only">What visitors see</legend>
              {(
                [
                  ["open", "Open", "Visitors see the published website."],
                  ["soon", "Coming soon", "Every address shows a coming-soon screen with your logo and how to reach you. Good while the website is being made."],
                  ["maintenance", "Down for maintenance", "Every address shows a short note that the website is being worked on and is back soon."],
                ] as const
              ).map(([value, label, help]) => (
                <label key={value} className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-brand has-[:checked]:bg-brand/5">
                  <input type="radio" name="site-offline" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-0.5 h-4 w-4 accent-[var(--color-brand)]" />
                  <span className="space-y-0.5">
                    <span className="block font-medium text-text">{label}</span>
                    <span className="block text-xs">{help}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {mode !== "open" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="site-offline-heading">Heading</Label>
                  <Input id="site-offline-heading" value={heading} maxLength={100} placeholder={OFFLINE_WORDS[mode].heading} disabled={pending} onChange={(e) => setHeading(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="site-offline-text">Words</Label>
                  <Textarea id="site-offline-text" value={words} maxLength={400} rows={3} placeholder={OFFLINE_WORDS[mode].text} disabled={pending} onChange={(e) => setWords(e.target.value)} />
                </div>
                <p className="text-xs">
                  While this is on, search engines are asked to leave the website out. You still see the whole website in the editor&apos;s preview, and publishing goes on as before.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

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
