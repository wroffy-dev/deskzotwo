import Link from "next/link";
import { ArrowRight, MapPin } from "lucide-react";
import type { SiteRenderContext } from "@/components/site/blocks/types";
import { CookieSettingsButton } from "@/components/site/cookie-notice";
import { linkShown } from "@/components/site/links";
import { Container, SiteAnchor } from "@/components/site/ui";
import { DeskzoWordmark } from "@/components/brand/deskzo-logo";
import { SITES_CTA, SITES_FOOTER_COLUMNS, SITES_PRODUCT } from "@/components/sites/chrome/nav";
import { parseEmailAddress } from "@/lib/email-verification";

/**
 * Deskzo Sites' footer, on every page under deskzo.com/sites (src/components/sites/chrome/switch.tsx): dark, like the
 * Sites pages' tops, with the Sites columns (./nav.ts). What the privacy notice promises on every page of the site is
 * here as in the main footer (src/components/site/footer.tsx): privacy requests, cookie settings and the grievance
 * officer, from the site's settings.
 */
export function SitesFooter({ ctx, year }: { ctx: Pick<SiteRenderContext, "settings" | "hiddenPaths">; year: number }) {
  const { settings } = ctx;
  const officer = settings.privacy?.officer?.trim();
  const privacyEmail = parseEmailAddress(settings.privacy?.email ?? "");
  const columns = SITES_FOOTER_COLUMNS.map((c) => ({ ...c, links: c.links.filter((l) => linkShown(l.href, ctx)) })).filter((c) => c.links.length);
  const link = "text-[15px] text-[#c3cad5] transition-colors hover:text-white hover:underline";
  return (
    <footer className="bg-[#0b0e14] text-[#c3cad5]">
      <Container className="py-14 sm:py-16">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="flex flex-col items-start gap-4">
            <div className="flex items-center gap-2.5">
              <Link href="/" aria-label={settings.siteName} className="rounded-md">
                <DeskzoWordmark tone="white" title={settings.siteName} className="h-[22px]" />
              </Link>
              <span aria-hidden="true" className="h-5 w-px bg-white/25" />
              <Link href={SITES_PRODUCT.href} className="text-lg font-semibold tracking-tight text-white hover:underline">
                {SITES_PRODUCT.name}
              </Link>
            </div>
            <p className="max-w-xs text-[15px] leading-6 text-[#aeb6c2]">Websites made for your kind of business, with every enquiry straight into your Deskzo workspace.</p>
            <Link href={SITES_CTA.href} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-4 text-[15px] font-semibold text-[#0b0e14] transition-colors hover:bg-white/90">
              {SITES_CTA.label}
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4">
            {columns.map((column) => (
              <nav key={column.title} aria-label={column.title} className="min-w-0">
                <h2 className="text-sm font-semibold text-white">{column.title}</h2>
                <ul className="mt-4 space-y-3">
                  {column.links.map((l) => (
                    <li key={l.href}>
                      <SiteAnchor href={l.href} className={link}>
                        {l.label}
                      </SiteAnchor>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="mt-12 flex flex-col gap-4 border-t border-white/10 pt-6 text-sm text-[#aeb6c2] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <p>
              © {year} {settings.siteName}
            </p>
            <SiteAnchor href="/privacy" className="hover:text-white">
              Privacy
            </SiteAnchor>
            <SiteAnchor href="/terms" className="hover:text-white">
              Terms
            </SiteAnchor>
            <SiteAnchor href="/privacy/request" className="hover:text-white">
              Privacy requests
            </SiteAnchor>
            <CookieSettingsButton className="hover:text-white" />
          </div>
          <p className="inline-flex items-center gap-2">
            <MapPin aria-hidden="true" className="h-4 w-4" />
            Websites served from India
          </p>
        </div>
        {officer && (
          <p className="mt-3 text-xs text-[#aeb6c2]">
            Grievance officer: {officer}
            {privacyEmail && (
              <>
                {" — "}
                <a href={`mailto:${privacyEmail.local}@${privacyEmail.domain}`} className="hover:text-white">
                  {privacyEmail.local}@{privacyEmail.domain}
                </a>
              </>
            )}
          </p>
        )}
      </Container>
    </footer>
  );
}
