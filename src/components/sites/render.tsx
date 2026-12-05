import type { CSSProperties, ReactNode } from "react";
import type { RichInline, RichNode, SiteAction, SiteBlock, SiteLink } from "@/components/site/blocks/types";
import { anchorId, safeHref, safeSrc } from "@/components/site/links";
import { navOf, type SitePage, type WebsiteSpec } from "@/lib/sites/spec";
import { blockShown, DIET_LABEL, PAGE_ADDRESS, sectionsForBlock, type MenuDiet, type MenuSection, type SiteLive } from "@/lib/sites/block-modules";

/**
 * A customer's website, as visitors see it (Deskzo Sites). Server-rendered and plain on purpose: no
 * client script, no Deskzo branding, the business's own colour and font. Everything shown has passed
 * checkWebsiteSpec("publish") (src/lib/sites/spec.ts) — and links and images are checked again here
 * (safeHref, safeSrc) because content comes from people, not from code review. Text is only ever
 * rendered as text: React escapes it, and nothing here sets HTML.
 *
 * Images: a site's own uploaded files ("/media/<id>") aren't served yet, so only https images show;
 * a picture block without one shows its words alone.
 *
 * A business's own blocks (booking, menu, plans, enquiry form — src/lib/sites/block-modules.ts) draw on `live`, read
 * as the workspace when the page is shown: one whose module isn't installed is left out. Without `live` (a design's
 * preview on deskzo.com, which has no workspace) they show what they will hold, in sample words. A booking or an
 * enquiry is never taken on the site's own address, which only answers reads: the block frames, or links to, the
 * workspace's own public page for it on its CRM address — as a form's and a booking page's pop-ups already do.
 */

const FONTS: Record<string, string> = {
  inter: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  serif: "ui-serif, Georgia, 'Times New Roman', serif",
  rounded: "ui-rounded, 'SF Pro Rounded', ui-sans-serif, system-ui, sans-serif",
};

type Ctx = { accent: string; base: string; live: SiteLive | null };

/**
 * A link on the site, as rendered: the site's own paths under `base` when the site is shown somewhere other than its
 * own address (a design's preview on deskzo.com/sites/<design>), so its menu and buttons stay inside the preview.
 */
function at(href: string, ctx: Ctx): string {
  if (!ctx.base || !href.startsWith("/") || href.startsWith("//")) return href;
  return href === "/" ? ctx.base : `${ctx.base}${href}`;
}

function external(href: string): boolean {
  return /^https?:/i.test(href);
}

function Action({ action, ctx, quiet }: { action: SiteAction | undefined; ctx: Ctx; quiet?: boolean }) {
  if (!action || action.kind !== "link" || !action.label) return null;
  const safe = safeHref(action.href);
  if (!safe) return null;
  const href = at(safe, ctx);
  const style: CSSProperties = quiet ? { borderColor: ctx.accent, color: ctx.accent } : { background: ctx.accent, color: "#fff" };
  return (
    <a href={href} {...(external(href) ? { rel: "nofollow noopener noreferrer" } : {})} className={`inline-flex min-h-11 items-center rounded-lg px-5 text-[15px] font-semibold ${quiet ? "border-2" : ""}`} style={style}>
      {action.label}
    </a>
  );
}

function Inline({ value, ctx }: { value: RichInline; ctx: Ctx }) {
  if (typeof value === "string") return <>{value}</>;
  return (
    <>
      {value.map((span, i) => {
        let node: ReactNode = span.text;
        if (span.strong) node = <strong>{node}</strong>;
        if (span.em) node = <em>{node}</em>;
        const safe = span.href ? safeHref(span.href) : null;
        const href = safe ? at(safe, ctx) : null;
        return href ? (
          <a key={i} href={href} className="underline" {...(external(href) ? { rel: "nofollow noopener noreferrer" } : {})}>
            {node}
          </a>
        ) : (
          <span key={i}>{node}</span>
        );
      })}
    </>
  );
}

function Rich({ nodes, ctx }: { nodes: RichNode[]; ctx: Ctx }) {
  return (
    <div className="space-y-4 text-[17px] leading-relaxed text-neutral-700">
      {nodes.map((n, i) => {
        switch (n.type) {
          case "heading":
            return n.level === 2 ? <h2 key={i} className="text-2xl font-semibold text-neutral-900">{n.text}</h2> : <h3 key={i} className="text-xl font-semibold text-neutral-900">{n.text}</h3>;
          case "paragraph":
            return <p key={i}><Inline ctx={ctx} value={n.text} /></p>;
          case "list": {
            const items = n.items.map((it, j) => <li key={j}><Inline ctx={ctx} value={it} /></li>);
            return n.ordered ? <ol key={i} className="list-decimal space-y-1 pl-6">{items}</ol> : <ul key={i} className="list-disc space-y-1 pl-6">{items}</ul>;
          }
          case "table":
            return (
              <div key={i} className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[15px]">
                  <thead><tr>{n.columns.map((c, j) => <th key={j} className="border-b p-2 font-semibold">{c}</th>)}</tr></thead>
                  <tbody>{n.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} className="border-b p-2"><Inline ctx={ctx} value={c} /></td>)}</tr>)}</tbody>
                </table>
              </div>
            );
          case "note":
            return <p key={i} className="rounded-lg bg-neutral-100 p-4"><Inline ctx={ctx} value={n.text} /></p>;
          default:
            return null;
        }
      })}
    </div>
  );
}

/** A link to another page of the business's: its button, or nothing where the address can't be used. */
function LinkButton({ link, ctx }: { link: SiteLink | undefined; ctx: Ctx }) {
  if (!link?.label) return null;
  return <Action action={{ kind: "link", label: link.label, href: link.href }} ctx={ctx} quiet />;
}

/** The square-and-dot mark Indian menus print: green for veg, red for non-veg, yellow for egg. */
function DietMark({ diet }: { diet: MenuDiet }) {
  const colour = diet === "VEG" ? "#15803d" : diet === "EGG" ? "#ca8a04" : "#b91c1c";
  return (
    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center border-2" style={{ borderColor: colour }} title={DIET_LABEL[diet]}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: colour }} aria-hidden="true" />
      <span className="sr-only">{DIET_LABEL[diet]}</span>
    </span>
  );
}

/** A page of the workspace's own, on its CRM address, in a frame. */
function Framed({ src, title, height }: { src: string; title: string; height: number }) {
  return <iframe src={src} title={title} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" className="mt-8 w-full rounded-2xl border border-neutral-200 bg-white" style={{ height }} />;
}

/** What a block shows on a design's preview, where there is no workspace to read: where its real content will come from. */
function Sample({ children }: { children: ReactNode }) {
  return <p className="mt-8 rounded-2xl border-2 border-dashed border-neutral-300 p-6 text-neutral-600">{children}</p>;
}

/** A design's preview has no menu of its own: two sample dishes show how one looks. */
const SAMPLE_MENU: MenuSection[] = [
  {
    category: "Sample",
    dishes: [
      { name: "Your dishes show here", description: "From the items on your Digital menu, with their prices.", price: null, diet: "VEG", soldOut: false },
      { name: "A sold-out dish", description: "Marked, or left out — you choose.", price: null, diet: "NON_VEG", soldOut: true },
    ],
  },
];

function Section({ children, id, tinted, ctx }: { children: ReactNode; id?: string; tinted?: boolean; ctx: Ctx }) {
  return (
    <section id={anchorId(id)} className="px-5 py-14 sm:py-20" style={tinted ? { background: `color-mix(in srgb, ${ctx.accent} 8%, white)` } : undefined}>
      <div className="mx-auto max-w-5xl">{children}</div>
    </section>
  );
}

function Head({ eyebrow, heading, intro, ctx, level = 2 }: { eyebrow?: string; heading?: string; intro?: string; ctx: Ctx; level?: 1 | 2 }) {
  const H = level === 1 ? "h1" : "h2";
  return (
    <div className="max-w-3xl space-y-3">
      {eyebrow && <p className="text-sm font-semibold uppercase tracking-wide" style={{ color: ctx.accent }}>{eyebrow}</p>}
      {heading && <H className={`${level === 1 ? "text-4xl sm:text-5xl" : "text-3xl"} font-bold tracking-tight text-neutral-900`}>{heading}</H>}
      {intro && <p className="text-lg text-neutral-600">{intro}</p>}
    </div>
  );
}

function Block({ block, ctx, first }: { block: SiteBlock; ctx: Ctx; first: boolean }) {
  const level = first ? 1 : 2;
  switch (block.type) {
    case "hero": {
      const p = block.props;
      const src = p.media?.kind === "image" ? safeSrc(p.media.src) : null;
      return (
        <Section ctx={ctx} tinted>
          <div className="grid items-center gap-10 sm:grid-cols-[1.2fr_1fr]">
            <div className="space-y-6">
              <Head eyebrow={p.eyebrow} heading={p.heading} intro={p.subheading} ctx={ctx} level={level} />
              <div className="flex flex-wrap gap-3">
                <Action action={p.primary} ctx={ctx} />
                <Action action={p.secondary} ctx={ctx} quiet />
              </div>
              {p.note && <p className="text-sm text-neutral-500">{p.note}</p>}
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- an outside https image on a customer's site; next/image would need every host allow-listed */}
            {src?.startsWith("https:") && p.media?.kind === "image" && <img src={src} alt={p.media.alt} className="w-full rounded-2xl object-cover" loading="lazy" />}
          </div>
        </Section>
      );
    }
    case "pageHeader":
      return (
        <Section ctx={ctx} tinted>
          <Head eyebrow={block.props.eyebrow} heading={block.props.heading} intro={block.props.intro} ctx={ctx} level={level} />
        </Section>
      );
    case "featureGrid": {
      const p = block.props;
      const cols = p.columns === 2 ? "sm:grid-cols-2" : p.columns === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3";
      return (
        <Section ctx={ctx} id={p.anchor}>
          <Head eyebrow={p.eyebrow} heading={p.heading} intro={p.intro} ctx={ctx} level={level} />
          <div className={`mt-10 grid gap-5 ${cols}`}>
            {p.items.map((it, i) => (
              <div key={i} className="rounded-2xl border border-neutral-200 p-6">
                <h3 className="text-lg font-semibold text-neutral-900">{it.title}</h3>
                <p className="mt-2 text-neutral-600">{it.body}</p>
              </div>
            ))}
          </div>
        </Section>
      );
    }
    case "richText":
      return (
        <Section ctx={ctx} id={block.props.anchor}>
          <div className="max-w-3xl space-y-5">
            {block.props.heading && (level === 1 ? <h1 className="text-4xl font-bold text-neutral-900">{block.props.heading}</h1> : <h2 className="text-3xl font-bold text-neutral-900">{block.props.heading}</h2>)}
            <Rich nodes={block.props.content} ctx={ctx} />
          </div>
        </Section>
      );
    case "imageText": {
      const p = block.props;
      const src = p.media.kind === "image" ? safeSrc(p.media.src) : null;
      return (
        <Section ctx={ctx} id={p.anchor}>
          <div className="grid items-center gap-10 sm:grid-cols-2">
            <div className={`space-y-4 ${p.mediaSide === "left" ? "sm:order-2" : ""}`}>
              <Head eyebrow={p.eyebrow} heading={p.heading} intro={p.intro} ctx={ctx} level={level} />
              {(p.body ?? []).map((t, i) => <p key={i} className="text-neutral-700">{t}</p>)}
              {!!p.bullets?.length && <ul className="list-disc space-y-1 pl-6 text-neutral-700">{p.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}
              <Action action={p.action} ctx={ctx} />
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
            {src?.startsWith("https:") && p.media.kind === "image" && <img src={src} alt={p.media.alt} className="w-full rounded-2xl object-cover" loading="lazy" />}
          </div>
        </Section>
      );
    }
    case "stats":
      return (
        <Section ctx={ctx} id={block.props.anchor} tinted>
          {block.props.heading && <h2 className="text-3xl font-bold text-neutral-900">{block.props.heading}</h2>}
          <dl className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {block.props.items.map((it, i) => (
              <div key={i}>
                <dt className="text-2xl font-bold" style={{ color: ctx.accent }}>{it.value}</dt>
                <dd className="mt-1 text-neutral-600">{it.label}</dd>
              </div>
            ))}
          </dl>
        </Section>
      );
    case "faq":
      return (
        <Section ctx={ctx} id={block.props.anchor}>
          <Head eyebrow={block.props.eyebrow} heading={block.props.heading} intro={block.props.intro} ctx={ctx} level={level} />
          <div className="mt-8 divide-y divide-neutral-200 border-y border-neutral-200">
            {block.props.items.map((it, i) => (
              <details key={i} className="group py-4">
                <summary className="cursor-pointer list-none text-lg font-semibold text-neutral-900">{it.question}</summary>
                <div className="mt-2 space-y-2 text-neutral-700">{it.answer.map((a, j) => <p key={j}>{a}</p>)}</div>
              </details>
            ))}
          </div>
        </Section>
      );
    case "cta":
      return (
        <section className="px-5 py-16" style={{ background: ctx.accent }}>
          <div className="mx-auto max-w-3xl space-y-4 text-center text-white">
            <h2 className="text-3xl font-bold">{block.props.heading}</h2>
            {block.props.body && <p className="text-lg opacity-90">{block.props.body}</p>}
            {block.props.primary?.kind === "link" && safeHref(block.props.primary.href) && (
              <a href={at(safeHref(block.props.primary.href)!, ctx)} className="inline-flex min-h-11 items-center rounded-lg bg-white px-5 font-semibold" style={{ color: ctx.accent }}>
                {block.props.primary.label}
              </a>
            )}
          </div>
        </section>
      );
    case "testimonial":
      return (
        <Section ctx={ctx} id={block.props.anchor}>
          <figure className="mx-auto max-w-3xl text-center">
            <blockquote className="text-2xl font-medium text-neutral-900">“{block.props.quote}”</blockquote>
            <figcaption className="mt-4 text-neutral-600">{[block.props.name, block.props.role, block.props.company].filter(Boolean).join(" · ")}</figcaption>
          </figure>
        </Section>
      );
    case "booking": {
      const p = block.props;
      const page = p.page && PAGE_ADDRESS.test(p.page) ? p.page : "";
      const label = p.label || "Book now";
      // On the live site: the workspace's reservation page (Phase 0 B). With no page named, nothing to send anyone to.
      const href = ctx.live && page ? `${ctx.live.origin}/reserve/${page}` : null;
      if (ctx.live && !href) return null;
      return (
        <Section ctx={ctx} id={p.anchor} tinted>
          <Head eyebrow={p.eyebrow} heading={p.heading} intro={p.intro} ctx={ctx} level={level} />
          {href && p.display === "embed" ? (
            <Framed src={href} title={p.heading || label} height={760} />
          ) : href ? (
            <div className="mt-6">
              <a href={href} rel="noopener" className="inline-flex min-h-11 items-center rounded-lg px-5 text-[15px] font-semibold" style={{ background: ctx.accent, color: "#fff" }}>
                {label}
              </a>
            </div>
          ) : (
            <Sample>Bookings open here from your reservation page, /reserve/{page || "your-page"}: {label}.</Sample>
          )}
          {p.note && <p className="mt-4 text-sm text-neutral-500">{p.note}</p>}
        </Section>
      );
    }
    case "menu": {
      const p = block.props;
      const sections = ctx.live ? sectionsForBlock(ctx.live.menu ?? [], p) : SAMPLE_MENU;
      // Nothing on the menu yet (or every dish sold out and left out): no empty heading on the live site.
      if (!sections.length) return null;
      return (
        <Section ctx={ctx} id={p.anchor}>
          <Head eyebrow={p.eyebrow} heading={p.heading} intro={p.intro} ctx={ctx} level={level} />
          <div className="mt-10 space-y-10">
            {sections.map((s) => (
              <div key={s.category}>
                <h3 className="border-b pb-2 text-xl font-semibold text-neutral-900" style={{ borderColor: ctx.accent }}>{s.category}</h3>
                <ul className="mt-4 grid gap-x-10 gap-y-5 sm:grid-cols-2">
                  {s.dishes.map((d, i) => (
                    <li key={i} className={`flex gap-3 ${d.soldOut ? "opacity-60" : ""}`}>
                      {d.diet ? <span className="mt-1.5"><DietMark diet={d.diet} /></span> : <span className="w-4 shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-semibold text-neutral-900">{d.name}</span>
                          {p.showPrices !== false && d.price && <span className="shrink-0 font-semibold text-neutral-900">{d.price}</span>}
                        </div>
                        {d.description && <p className="mt-0.5 text-[15px] text-neutral-600">{d.description}</p>}
                        {d.soldOut && <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">Sold out</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {p.note && <p className="mt-8 text-sm text-neutral-500">{p.note}</p>}
        </Section>
      );
    }
    case "plans": {
      const p = block.props;
      const items = p.items.filter((it) => it.name);
      if (!items.length) return null;
      return (
        <Section ctx={ctx} id={p.anchor}>
          <Head eyebrow={p.eyebrow} heading={p.heading} intro={p.intro} ctx={ctx} level={level} />
          <div className={`mt-10 grid gap-5 ${items.length >= 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2"}`}>
            {items.map((it, i) => (
              <div key={i} className={`flex flex-col rounded-2xl p-6 ${it.highlight ? "border-2" : "border border-neutral-200"}`} style={it.highlight ? { borderColor: ctx.accent } : undefined}>
                <h3 className="text-lg font-semibold text-neutral-900">{it.name}</h3>
                <p className="mt-3">
                  <span className="text-3xl font-bold" style={{ color: ctx.accent }}>{it.price}</span>
                  {it.period && <span className="ml-1 text-neutral-600">{it.period}</span>}
                </p>
                {!!it.features?.length && (
                  <ul className="mt-4 flex-1 list-disc space-y-1 pl-5 text-neutral-700">
                    {it.features.filter(Boolean).map((f, j) => <li key={j}>{f}</li>)}
                  </ul>
                )}
                <div className="mt-5"><LinkButton link={it.link} ctx={ctx} /></div>
              </div>
            ))}
          </div>
          {p.note && <p className="mt-6 text-sm text-neutral-500">{p.note}</p>}
        </Section>
      );
    }
    case "enquiryForm": {
      const p = block.props;
      const form = PAGE_ADDRESS.test(p.form) ? p.form : "";
      // Only a form that is open on its public link: a closed or deleted one leaves no broken frame behind.
      const name = ctx.live && form ? ctx.live.forms[form] : undefined;
      if (ctx.live && !name) return null;
      const href = ctx.live ? `${ctx.live.origin}/forms/${form}` : null;
      const label = p.label || "Send an enquiry";
      return (
        <Section ctx={ctx} id={p.anchor}>
          <Head eyebrow={p.eyebrow} heading={p.heading} intro={p.intro} ctx={ctx} level={level} />
          {href && p.display !== "button" ? (
            <Framed src={`${href}?embed=1`} title={name ?? label} height={720} />
          ) : href ? (
            <div className="mt-6">
              <a href={href} rel="noopener" className="inline-flex min-h-11 items-center rounded-lg px-5 text-[15px] font-semibold" style={{ background: ctx.accent, color: "#fff" }}>
                {label}
              </a>
            </div>
          ) : (
            <Sample>Your enquiry form{form ? ` (/forms/${form})` : ""} shows here. Its answers come to you as leads.</Sample>
          )}
          {p.note && <p className="mt-4 text-sm text-neutral-500">{p.note}</p>}
        </Section>
      );
    }
    default:
      // A block type a site can't hold (src/lib/sites/spec.ts SITE_BLOCK_TYPES) never gets here; if it did, it shows nothing.
      return null;
  }
}

export function SiteView({ spec, page, banner, base = "", live = null }: { spec: WebsiteSpec; page: SitePage; banner?: ReactNode; base?: string; live?: SiteLive | null }) {
  const ctx: Ctx = { accent: spec.theme.accent, base, live };
  const nav = navOf(spec);
  // A block whose module isn't installed here is left out, as if it weren't on the page (src/lib/sites/block-modules.ts).
  const installed = new Set(live?.installed ?? []);
  const blocks = live ? page.doc.blocks.filter((b) => blockShown(b.type, installed)) : page.doc.blocks;
  return (
    <div className={`${base ? "" : "min-h-screen "}bg-white text-neutral-900`} style={{ fontFamily: FONTS[spec.theme.font] ?? FONTS.inter }}>
      {banner}
      <header className="border-b border-neutral-200">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          {/* A customer's site is its own website on its own address, not a page of this app: plain links, no client router. */}
          <a href={at("/", ctx)} className="text-xl font-bold" style={{ color: ctx.accent }}>{spec.name}</a>
          <nav aria-label="Main" className="flex flex-wrap gap-5 text-[15px] text-neutral-700">
            {nav.map((n) => (
              <a key={n.href} href={at(n.href, ctx)} aria-current={(n.href === "/" ? "home" : n.href.slice(1)) === page.slug ? "page" : undefined}>
                {n.label}
              </a>
            ))}
          </nav>
        </div>
      </header>
      <main>
        {blocks.map((b, i) => (
          <Block key={b.id} block={b} ctx={ctx} first={i === 0} />
        ))}
      </main>
      <footer className="border-t border-neutral-200 px-5 py-8 text-sm text-neutral-500">
        <div className="mx-auto max-w-5xl">© {new Date().getFullYear()} {spec.name}</div>
      </footer>
    </div>
  );
}
