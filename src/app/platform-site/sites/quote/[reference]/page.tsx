import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs, ButtonLink, Container } from "@/components/site/ui";
import { formatMoney } from "@/lib/billing/money";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { configureHref, quoteSignupHref } from "@/lib/sites/configurator";
import { intervalWord, lineTerms, monthsWord, QUOTE_REFERENCE } from "@/lib/sites/estimate";
import { sitesDomain } from "@/lib/sites/host";
import { quoteByReference } from "@/lib/sites/quote";

/**
 * A locked Deskzo Sites estimate, deskzo.com/sites/quote/<reference> (docs/notes/sites-flow-map.md B08): its lines
 * as priced when it was locked, what is paid first and what renews, and until when it holds. The reference is the
 * key — twelve random characters — so it can be kept, sent to a partner, or quoted to sales; it shows no more than
 * the choices made. From here a free design goes on to signing up with it (B09); a premium design is asked about,
 * as buying one at signup isn't built yet. Never indexed.
 */

export const metadata: Metadata = { title: "Your website estimate", robots: { index: false, follow: false } };

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const withGst = (amount: number, percent: number) => Math.round((amount * (100 + percent)) / 100);

export default async function SiteQuotePage({ params }: PageProps<"/platform-site/sites/quote/[reference]">) {
  const { reference } = await params;
  const ref = String(reference).toUpperCase();
  if (!QUOTE_REFERENCE.test(ref) || !controlConfigured()) notFound();
  const quote = await quoteByReference(controlDb(), ref);
  if (!quote) notFound();
  const money = (amount: number) => formatMoney(amount, quote.currency);
  const every = intervalWord(quote.interval);

  return (
    <Container className="max-w-3xl space-y-8 py-10 sm:py-14">
      <div className="space-y-3">
        <Breadcrumbs trail={[{ name: "Deskzo Sites", href: "/sites" }, { name: quote.templateName, href: `/sites/${quote.templateKey}` }]} current={`Estimate ${quote.reference}`} />
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Your website estimate</h1>
        <p className="text-sm text-muted">
          Estimate <span className="font-mono font-medium text-text">{quote.reference}</span> · {quote.templateName}, version {quote.templateVersion}
          {quote.businessName ? ` · for ${quote.businessName}` : ""} · made {day(quote.createdAt)}
        </p>
      </div>

      {quote.used ? (
        <p className="rounded-base border border-line bg-surface-sunken px-4 py-3 text-sm text-text">This estimate has been used to sign up. Sign in to your workspace to carry on.</p>
      ) : quote.expired ? (
        <p role="status" className="rounded-base border border-warning/40 bg-warning-bg px-4 py-3 text-sm text-text">
          This estimate held its prices until {day(quote.expiresAt)}. Prices may have changed since: see today&apos;s estimate before going on.
        </p>
      ) : (
        <p className="rounded-base border border-line bg-surface-sunken px-4 py-3 text-sm text-text">
          These prices hold until {day(quote.expiresAt)}. Nothing has been charged.
        </p>
      )}

      <div className="rounded-xl border border-line bg-surface p-5 shadow-sm sm:p-7">
        <table className="w-full text-sm">
          <caption className="sr-only">What the estimate is made of</caption>
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th scope="col" className="py-2 font-medium">
                Item
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Price, before GST
              </th>
            </tr>
          </thead>
          <tbody>
            {quote.lines.map((l, i) => (
              <tr key={i} className="border-b border-line">
                <td className="py-2.5">
                  <span className="block text-text">{l.name}</span>
                  <span className="block text-xs text-muted">{lineTerms({ ...l, note: null }, money) || "Once"}</span>
                </td>
                <td className="py-2.5 text-right tabular-nums text-text">{money(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="mt-4 space-y-1 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="font-medium text-text">First payment{quote.termMonths ? `, for ${monthsWord(quote.termMonths)}` : ""}</dt>
            <dd className="tabular-nums font-semibold text-text">{money(quote.firstPayment)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">
              Then every {every}
              {quote.termMonths ? " after them" : ""}
            </dt>
            <dd className="tabular-nums text-text">{money(quote.renewal)}</dd>
          </div>
          <p className="pt-1 text-xs text-muted">
            Before GST at {quote.gstPercent}%: {money(withGst(quote.firstPayment, quote.gstPercent))} first, then {money(withGst(quote.renewal, quote.gstPercent))} every {every}, with GST.
          </p>
        </dl>
        <p className="mt-4 text-sm text-muted">
          Address: {quote.address === "OWN" ? `${quote.ownDomain}, pointed at your site once it's made` : `yourbusiness.${sitesDomain() ?? "deskzo.site"}, named when you sign up`}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {quote.used ? null : quote.expired ? (
          <ButtonLink href={configureHref(quote.templateKey, "review")} label="See today's estimate" size="lg" />
        ) : quote.premium ? (
          <ButtonLink href="/contact?topic=sales" label="Ask about this design" size="lg" />
        ) : (
          <ButtonLink href={quoteSignupHref(quote.templateKey, quote.reference, quote.businessName)} label="Create your account" size="lg" arrow />
        )}
        {!quote.used && <ButtonLink href={configureHref(quote.templateKey)} label="Change your choices" tone="secondary" size="lg" />}
      </div>
      {!quote.used && !quote.expired && (
        <p className="text-sm text-muted">
          {quote.premium
            ? `A premium design is bought with help from our team for now: write to us quoting ${quote.reference}.`
            : "Signing up starts your workspace with this design, and keeps this estimate with it."}
        </p>
      )}
    </Container>
  );
}
