import { CalendarCheck, MessageCircle, Phone, Smile, Wheat } from "lucide-react";
import { cleanHref, docNav, mediaPath, phoneDigits, SOCIAL_LABELS, type LogoSize } from "@/lib/sites/studio/schema";
import { SocialMark } from "@/components/sites/studio/elements";
import { toneVars } from "@/components/sites/studio/style";
import { fld, HoursList, link, pageWith, type Ctx } from "@/components/sites/studio/ui";
import { BagButton, BagDrawer, FloatingBag } from "@/components/sites/studio/demo/store";
import { MobileMenu } from "@/components/sites/studio/demo/nav";

/**
 * The header and footer around every page, in three styles that each design's art direction asks for:
 *
 *   · editorial (a shop): the name centred, the menu split either side, the bag on the right; on a phone the menu
 *     folds behind a button, the name stays centred and the bag stays in reach;
 *   · clinic: the name with a mark, the menu, the phone number and "Book" always in view; on a phone a bar at the bottom
 *     keeps Call and Book under the thumb;
 *   · bakery: the name, the menu and the basket; on a phone the pages become a row of chips under the name instead of
 *     a hidden menu, and the basket floats once something is in it.
 *
 * In the editor the header and footer are marked (`data-chrome`), so a click on them opens the site's header and
 * footer settings.
 *
 * With a logo (owner, 6 Dec 2026, as Elementor's Site Identity) the logo stands where the name or the style's drawn mark
 * was, at the size chosen, and the name stays beside it unless it is switched off; the footer shows it too when asked.
 */

const LOGO_HEIGHT: Record<LogoSize, string> = { s: "h-7 @3xl:h-8", m: "h-9 @3xl:h-11", l: "h-11 @3xl:h-14" };

/** The logo as an image, never cropped. Its words are the site's name, unless the name is written beside it. */
function LogoImage({ c, named, className = "" }: { c: Ctx; named: boolean; className?: string }) {
  const h = c.doc.chrome.header;
  const src = h.logo?.media ? mediaPath(h.logo.media) : h.logo?.src;
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the business's own logo, uploaded or at its own https address
    <img src={src} alt={named ? "" : c.doc.name} className={`${LOGO_HEIGHT[h.logoSize ?? "m"]} w-auto max-w-[14rem] object-contain ${className}`} decoding="async" />
  );
}

const hasLogo = (c: Ctx) => !!(c.doc.chrome.header.logo?.media || c.doc.chrome.header.logo?.src);
const nameShown = (c: Ctx) => !hasLogo(c) || c.doc.chrome.header.showName !== false;

function navFor(c: Ctx) {
  return docNav(c.doc).map((n) => ({ ...n, href: link(c, n.href) }));
}

function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

function Announcement({ c }: { c: Ctx }) {
  const h = c.doc.chrome.header;
  if (!h.showAnnouncement || !h.announcement) return null;
  return (
    <div {...fld(c, "chrome.header.announcement")} className="studio-tone px-5 py-2.5 text-center text-xs tracking-[0.08em] @3xl:text-[13px]" style={toneVars(c.doc, { tone: c.doc.chrome.header.style === "bakery" ? "accent" : "inverse" })}>
      {h.announcement}
    </div>
  );
}

function NavLinks({ c, links, className = "" }: { c: Ctx; links: ReturnType<typeof navFor>; className?: string }) {
  return (
    <ul className={`flex items-center gap-7 ${className}`}>
      {links.map((l) => (
        <li key={l.href}>
          <a href={l.href} aria-current={l.slug === c.page.slug ? "page" : undefined} className="inline-flex min-h-11 items-center underline-offset-[6px] hover:underline aria-[current=page]:underline">
            {l.label}
          </a>
        </li>
      ))}
    </ul>
  );
}

function Wordmark({ c, className = "" }: { c: Ctx; className?: string }) {
  if (hasLogo(c)) {
    const named = nameShown(c);
    return (
      <a href={link(c, "/")} {...fld(c, "chrome.header.logo")} className={`studio-h inline-flex min-h-11 items-center gap-3 ${className}`}>
        <LogoImage c={c} named={named} />
        {named && <span className="hidden @3xl:inline">{c.doc.name}</span>}
      </a>
    );
  }
  return (
    <a href={link(c, "/")} {...fld(c, "name")} className={`studio-h inline-flex min-h-11 items-center ${className}`}>
      {c.doc.name}
    </a>
  );
}

function EditorialHeader({ c }: { c: Ctx }) {
  const links = navFor(c);
  const half = Math.ceil(links.length / 2);
  return (
    <div className="mx-auto grid max-w-[90rem] grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 py-3 @3xl:px-10 @5xl:py-5">
      <div className="flex items-center">
        <MobileMenu name={c.doc.name} links={links} current={c.page.slug} action={null} phone={c.data.business.phone} />
        <nav aria-label="Main" className="hidden text-[13px] uppercase tracking-[0.16em] @5xl:block">
          <NavLinks c={c} links={links.slice(0, half)} />
        </nav>
      </div>
      <Wordmark c={c} className="justify-center whitespace-nowrap text-center text-lg uppercase tracking-[0.12em] @3xl:text-3xl @3xl:tracking-[0.22em]" />
      <div className="flex items-center justify-end gap-6">
        <nav aria-label="More" className="hidden text-[13px] uppercase tracking-[0.16em] @5xl:block">
          <NavLinks c={c} links={links.slice(half)} />
        </nav>
        <BagButton label="Bag" compact />
      </div>
    </div>
  );
}

function ClinicHeader({ c }: { c: Ctx }) {
  const links = navFor(c);
  const action = c.doc.chrome.header.action;
  const phone = c.data.business.phone;
  return (
    <div className="mx-auto flex max-w-[90rem] items-center justify-between gap-6 px-5 py-3 @3xl:px-10 @5xl:py-4">
      <a href={link(c, "/")} className="inline-flex min-h-11 items-center gap-3">
        {hasLogo(c) ? (
          <span {...fld(c, "chrome.header.logo")} className="inline-flex">
            <LogoImage c={c} named={nameShown(c)} />
          </span>
        ) : (
          <span aria-hidden="true" className="inline-flex h-10 w-10 items-center justify-center rounded-[var(--r)] bg-[var(--c-accent)] text-[var(--c-on-accent)]">
            <Smile className="h-5 w-5" strokeWidth={1.8} />
          </span>
        )}
        {nameShown(c) && (
          <span {...fld(c, "name")} className="studio-h text-lg leading-tight @3xl:text-xl">
            {c.doc.name}
          </span>
        )}
      </a>
      <nav aria-label="Main" className="hidden text-[15px] font-medium @5xl:block">
        <NavLinks c={c} links={links} className="gap-8" />
      </nav>
      <div className="flex items-center gap-3">
        {phone && (
          <a href={telHref(phone)} className="hidden min-h-11 items-center gap-2 text-[15px] font-medium @5xl:inline-flex">
            <Phone className="h-4 w-4" aria-hidden="true" /> {phone}
          </a>
        )}
        {/* Tablet and up only. The "!" is needed: studio.css gives .studio-btn its own display, which beats Tailwind's "hidden". */}
        {action && (
          <a {...fld(c, "chrome.header.action")} href={link(c, action.href)} className="studio-btn !hidden !min-h-11 @3xl:!inline-flex">
            {action.label}
          </a>
        )}
        <MobileMenu name={c.doc.name} links={links} current={c.page.slug} action={action ? { label: action.label, href: link(c, action.href) } : null} phone={phone} />
      </div>
    </div>
  );
}

function BakeryHeader({ c }: { c: Ctx }) {
  const links = navFor(c);
  const action = c.doc.chrome.header.action;
  return (
    <>
      <div className="mx-auto flex max-w-[90rem] items-center justify-between gap-6 px-5 py-3 @3xl:px-10 @5xl:py-4">
        <a href={link(c, "/")} className="inline-flex min-h-11 items-center gap-2">
          {hasLogo(c) ? (
            <span {...fld(c, "chrome.header.logo")} className="inline-flex">
              <LogoImage c={c} named={nameShown(c)} />
            </span>
          ) : (
            <Wheat className="h-6 w-6 text-[var(--c-accent)]" aria-hidden="true" strokeWidth={1.6} />
          )}
          {nameShown(c) && (
            <span {...fld(c, "name")} className="studio-h text-xl @3xl:text-2xl">
              {c.doc.name}
            </span>
          )}
        </a>
        <nav aria-label="Main" className="hidden text-[15px] font-medium @5xl:block">
          <NavLinks c={c} links={links} />
        </nav>
        <div className="flex items-center gap-2">
          <BagButton label="Basket" compact />
          {action && (
            <a {...fld(c, "chrome.header.action")} href={link(c, action.href)} className="studio-btn !hidden !min-h-11 @3xl:!inline-flex">
              {action.label}
            </a>
          )}
        </div>
      </div>
      <nav aria-label="Pages" className="border-t border-[var(--c-line)] @5xl:hidden">
        <ul className="flex gap-2 overflow-x-auto px-5 py-2 [scrollbar-width:none] @3xl:px-10">
          {links.map((l) => (
            <li key={l.href} className="shrink-0">
              <a href={l.href} aria-current={l.slug === c.page.slug ? "page" : undefined} className="studio-chip !min-h-10 whitespace-nowrap text-sm">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

export function SiteHeader({ c }: { c: Ctx }) {
  const h = c.doc.chrome.header;
  const store = c.doc.vertical === "store";
  const bakery = c.doc.vertical === "bakery";
  return (
    <>
      <header data-chrome={c.editing ? "header" : undefined} data-studio-header="" className={`${h.sticky && !c.editing ? "sticky top-0" : "relative"} z-40 border-b border-[var(--c-line)] bg-[var(--c-bg)] text-[var(--c-text)]`}>
        <Announcement c={c} />
        {h.style === "clinic" ? <ClinicHeader c={c} /> : h.style === "bakery" ? <BakeryHeader c={c} /> : <EditorialHeader c={c} />}
      </header>
      {(store || bakery) && (
        <BagDrawer
          shipping={store ? c.data.shipping : { methods: [], freeOver: null }}
          checkoutHref={store ? pageWith(c.doc, "checkout", "/") : pageWith(c.doc, "pickupOrder", "/")}
          title={store ? "Your bag" : "Your order"}
          actionLabel={store ? "Checkout" : "Choose a pickup time"}
        />
      )}
    </>
  );
}

export function SiteFooter({ c }: { c: Ctx }) {
  const f = c.doc.chrome.footer;
  const b = c.data.business;
  const links = navFor(c);
  const style = c.doc.chrome.header.style;
  const tone = style === "editorial" ? "inverse" : "surface";
  return (
    <footer data-chrome={c.editing ? "footer" : undefined} className="studio-tone mt-auto" style={toneVars(c.doc, { tone })}>
      <div className="mx-auto grid max-w-[90rem] gap-10 px-5 py-14 @3xl:grid-cols-2 @3xl:px-10 @5xl:grid-cols-[2fr_1fr_1fr_1fr] @5xl:py-20">
        <div className="space-y-4">
          {f.showLogo && hasLogo(c) && <LogoImage c={c} named={nameShown(c)} />}
          {(!f.showLogo || nameShown(c)) && (
            <p {...fld(c, "name")} className={`studio-h ${style === "editorial" ? "text-3xl uppercase tracking-[0.2em]" : "text-2xl"}`}>
              {c.doc.name}
            </p>
          )}
          {f.blurb && (
            <p {...fld(c, "chrome.footer.blurb")} className="max-w-sm leading-relaxed text-[var(--s-muted)]">
              {f.blurb}
            </p>
          )}
          <FooterSocial c={c} />
        </div>
        <nav aria-label="Footer">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--s-muted)]">Pages</p>
          <ul className="space-y-1">
            <li>
              <a href={link(c, "/")} className="inline-flex min-h-10 items-center hover:underline">
                Home
              </a>
            </li>
            {links
              .filter((l) => l.slug !== "home")
              .map((l) => (
                <li key={l.href}>
                  <a href={l.href} className="inline-flex min-h-10 items-center hover:underline">
                    {l.label}
                  </a>
                </li>
              ))}
          </ul>
        </nav>
        <div className="space-y-2">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--s-muted)]">Contact</p>
          {b.phone && (
            <a href={telHref(b.phone)} className="block hover:underline">
              {b.phone}
            </a>
          )}
          {b.email && (
            <a href={`mailto:${b.email}`} className="block break-all hover:underline">
              {b.email}
            </a>
          )}
          {b.address.length > 0 && (
            <address className="pt-2 text-sm not-italic leading-relaxed text-[var(--s-muted)]">
              {b.address.map((l) => (
                <span key={l} className="block">
                  {l}
                </span>
              ))}
            </address>
          )}
        </div>
        {f.showHours && c.data.hours.length > 0 ? (
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--s-muted)]">Hours</p>
            <HoursList data={c.data} className="text-sm" />
          </div>
        ) : (
          <div />
        )}
      </div>
      <div className="border-t border-[var(--s-line)]">
        <div className="mx-auto flex max-w-[90rem] flex-col gap-2 px-5 py-5 text-xs text-[var(--s-muted)] @3xl:flex-row @3xl:justify-between @3xl:px-10">
          <p>
            © {new Date().getFullYear()} {c.doc.name}
          </p>
          {f.note && <p {...fld(c, "chrome.footer.note")}>{f.note}</p>}
        </div>
      </div>
    </footer>
  );
}

/** The footer's links to the business elsewhere (owner, 6 Dec 2026), as round marks; an unusable address is left out. */
function FooterSocial({ c }: { c: Ctx }) {
  const links = (c.doc.chrome.footer.social ?? []).flatMap((s, i) => {
    const href = cleanHref(s.href);
    return href || c.editing ? [{ ...s, i, href: href ? link(c, href) : undefined }] : [];
  });
  if (links.length === 0) return null;
  return (
    <ul {...fld(c, "chrome.footer.social")} aria-label="Find us elsewhere" className="flex flex-wrap gap-2 pt-1">
      {links.map((s) => (
        <li key={s.i}>
          <a
            href={s.href}
            aria-label={SOCIAL_LABELS[s.network]}
            title={SOCIAL_LABELS[s.network]}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--s-line)] text-sm transition-colors hover:border-[var(--s-fg)]"
            {...(s.href && /^https?:\/\//.test(s.href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            <SocialMark network={s.network} />
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * The button in the corner of every page (owner, 6 Dec 2026, as Elementor's floating buttons): WhatsApp opens a chat
 * with the first message written, Call rings the number. It rides the bottom of the screen, above a phone's bottom
 * bar and basket; in the editor a click on it opens its settings.
 */
export function ChatButton({ c }: { c: Ctx }) {
  const chat = c.doc.chrome.chat;
  if (!chat) return null;
  const digits = phoneDigits(chat.number);
  if (!digits && !c.editing) return null;
  const whatsapp = chat.kind === "whatsapp";
  const href = !digits ? undefined : whatsapp ? `https://wa.me/${digits}${chat.message ? `?text=${encodeURIComponent(chat.message)}` : ""}` : `tel:+${digits}`;
  const label = whatsapp ? "Chat with us on WhatsApp" : "Call us";
  return (
    <div data-chrome={c.editing ? "footer" : undefined} className="pointer-events-none sticky bottom-0 z-30 h-0">
      <a
        {...fld(c, "chrome.chat")}
        href={href}
        aria-label={label}
        title={label}
        {...(whatsapp && href ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className="studio-focus pointer-events-auto absolute bottom-[max(6rem,calc(var(--studio-cookie-h,0px)+1rem))] right-4 inline-flex h-14 w-14 items-center justify-center rounded-full shadow-[0_10px_30px_rgba(0,0,0,0.25)] transition-transform hover:scale-105 @3xl:bottom-[max(1.5rem,calc(var(--studio-cookie-h,0px)+1rem))] @3xl:right-6"
        style={whatsapp ? { background: "#128c7e", color: "#ffffff" } : { background: "var(--c-accent)", color: "var(--c-on-accent)" }}
      >
        {whatsapp ? <MessageCircle className="h-7 w-7" aria-hidden="true" /> : <Phone className="h-6 w-6" aria-hidden="true" />}
      </a>
    </div>
  );
}

/** What stays at the bottom of a phone's screen: Call and Book for a clinic, the basket for a shop or bakery. */
export function PhoneBar({ c }: { c: Ctx }) {
  if (c.doc.vertical !== "clinic") return <FloatingBag label={c.doc.vertical === "bakery" ? "Basket" : "Bag"} />;
  const book = pageWith(c.doc, "bookingFlow", "");
  const phone = c.data.business.phone;
  if (!book && !phone) return null;
  return (
    <div className="sticky bottom-0 z-30 grid grid-cols-2 gap-2 border-t border-[var(--c-line)] bg-[var(--c-bg)] p-3 @3xl:hidden">
      {phone ? (
        <a href={telHref(phone)} className="studio-btn-2 !min-h-12">
          <Phone className="h-4 w-4" aria-hidden="true" /> Call
        </a>
      ) : (
        <span />
      )}
      {book && c.page.slug !== book.replace(/^\//, "") && (
        <a href={link(c, book)} className="studio-btn !min-h-12">
          <CalendarCheck className="h-4 w-4" aria-hidden="true" /> Book
        </a>
      )}
    </div>
  );
}
