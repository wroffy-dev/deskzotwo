import type { ReactNode } from "react";
import { Check, CircleAlert, CircleCheck, Globe, Info, Mail, MapPin, Phone, TriangleAlert } from "lucide-react";
import { cleanHref, SOCIAL_LABELS, SOCIAL_NETWORKS, videoEmbed, type Action, type SocialNetwork } from "@/lib/sites/studio/schema";
import { alignClasses, blockClasses, isCentered, justifyClasses, padClasses, toneVars, widthClass } from "@/components/sites/studio/style";
import { action, Body, Btn, Frame, fld, Heading, Icon, img, Inner, link, list, str, type Ctx } from "@/components/sites/studio/ui";
import { Picture } from "@/components/sites/studio/art";
import { Head, PAD, type Render } from "@/components/sites/studio/section-parts";
import { CountUp, Slides, TabSet } from "@/components/sites/studio/widgets";

/**
 * Elementor's basic elements as sections (owner, 6 Dec 2026 — "check all features Elementor has and let's have all of
 * them"; docs/notes/sites-elementor-gaps.md): a picture, a video, a map, social links, buttons, a space or line,
 * numbers, testimonials, an icon list, logos, tabs, progress bars, a notice, a slideshow and a price table. Their
 * fields are in src/lib/sites/studio/schema.ts SECTIONS; the parts that run in the browser in ./widgets.tsx.
 *
 * Embeds are YouTube's privacy-enhanced player, Vimeo's with Do Not Track and Google's keyless map, framed lazily and
 * sent the page's origin (YouTube refuses to play without it; the site's own policy sends no referrer at all). In the
 * editor a frame has a cover over it: a click on the canvas selects, and never reaches the frame.
 */

/** A link a visitor may follow, from what was typed (`cleanHref`): the site's own paths inside a preview, null for none. */
function safeLink(c: Ctx, raw: unknown): string | null {
  const href = cleanHref(str(raw));
  return href ? link(c, href) : null;
}

const outside = (href: string) => /^https?:\/\//.test(href);

/** An embedded player or map in a box of its shape; in the editor, covered so clicks select the section. */
function Embed({ c, path, src, title, className, placeholder }: { c: Ctx; path: string; src: string | null; title: string; className: string; placeholder: string }) {
  if (!src && !c.editing) return null;
  return (
    <div {...fld(c, path)} className={`relative overflow-hidden bg-[var(--s-card)] ${className}`}>
      {src ? (
        <iframe src={src} title={title} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen className="absolute inset-0 h-full w-full border-0" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[var(--s-muted)]">{placeholder}</span>
      )}
      {c.editing && <div aria-hidden="true" className="absolute inset-0" />}
    </div>
  );
}

// ─── Picture ────────────────────────────────────────────────────────────────────────────────────────────────

const picture: Render = (c, s, first) => {
  const st = s.style;
  const layout = st.layout ?? "contained";
  const image = img(s.props.image);
  const caption = str(s.props.caption);
  const href = safeLink(c, s.props.href);
  const banner = layout === "banner";
  const shown = image ? (
    banner ? (
      <div {...fld(c, "image")} className="aspect-[4/3] overflow-hidden @3xl:aspect-[21/9]">
        <Picture image={image} className="h-full w-full" eager={first} />
      </div>
    ) : (
      <div {...fld(c, "image")} className="overflow-hidden rounded-[var(--r-img)]">
        <Picture image={image} className="block h-auto w-full" eager={first} />
      </div>
    )
  ) : (
    <Frame c={c} image={null} path="image" className={banner ? "aspect-[21/9]" : "aspect-[16/9] rounded-[var(--r-img)]"} />
  );
  const figure = (
    <figure className="space-y-3">
      {href ? (
        <a href={href} className="block transition-opacity hover:opacity-90" {...(outside(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
          {shown}
          {outside(href) && <span className="sr-only"> (opens in a new tab)</span>}
        </a>
      ) : (
        shown
      )}
      {caption && (
        <figcaption {...fld(c, "caption")} className={`text-sm text-[var(--s-muted)] ${banner ? "px-5 @3xl:px-10" : ""} ${alignClasses(st, "center")}`}>
          {caption}
        </figcaption>
      )}
    </figure>
  );
  if (banner) return <div className={padClasses(st, { top: "none", bottom: "none" })}>{figure}</div>;
  return (
    <Inner width={layout === "small" ? "max-w-md" : widthClass(st.width)} className={padClasses(st, { top: "m", bottom: "m" })}>
      {figure}
    </Inner>
  );
};

// ─── Video ──────────────────────────────────────────────────────────────────────────────────────────────────

const video: Render = (c, s) => {
  const st = s.style;
  const v = videoEmbed(s.props.video);
  const caption = str(s.props.caption);
  const name = str(s.props.heading) || "Video";
  const player = (
    <figure className="space-y-3">
      <Embed c={c} path="video" src={v?.embed ?? null} title={`${name} (${v?.provider === "vimeo" ? "Vimeo" : "YouTube"} video)`} className="aspect-video rounded-[var(--r-img)]" placeholder="Paste a YouTube or Vimeo address under Content." />
      {caption && (
        <figcaption {...fld(c, "caption")} className="text-sm text-[var(--s-muted)]">
          {caption}
        </figcaption>
      )}
    </figure>
  );
  if (st.layout === "side")
    return (
      <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
        <div className="grid items-center gap-10 @3xl:grid-cols-[2fr_3fr] @5xl:gap-16">
          <Head c={c} s={s} />
          {player}
        </div>
      </Inner>
    );
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} center className="mb-10" />
      {player}
    </Inner>
  );
};

// ─── Map ────────────────────────────────────────────────────────────────────────────────────────────────────

const MAP_HEIGHT: Record<string, string> = { s: "h-64", m: "h-80 @3xl:h-[26rem]", l: "h-96 @3xl:h-[34rem]" };

const map: Render = (c, s) => {
  const st = s.style;
  const b = c.data.business;
  const place = str(s.props.place).trim() || b.address.join(", ");
  const src = place ? `https://www.google.com/maps?q=${encodeURIComponent(place)}&output=embed` : null;
  const open = place ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}` : null;
  const height = MAP_HEIGHT[str(s.props.height)] ?? MAP_HEIGHT.m!;
  const frame = <Embed c={c} path="place" src={src} title={`Map: ${place}`} className={`${height} rounded-[var(--r-img)]`} placeholder="Add your address in the business details, or type a place under Content." />;
  const directions = open && (
    <a href={open} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline underline-offset-4">
      <MapPin className="h-4 w-4" aria-hidden="true" /> Open in Google Maps<span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
  if (st.layout === "side")
    return (
      <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
        <div className="grid items-center gap-10 @3xl:grid-cols-2 @5xl:gap-16">
          <div className="space-y-6">
            <Head c={c} s={s} />
            {place && (
              <address {...fld(c, "place")} className="not-italic leading-relaxed text-[var(--s-muted)]">
                {str(s.props.place).trim() ? place : b.address.map((l) => <span key={l} className="block">{l}</span>)}
              </address>
            )}
            {directions}
          </div>
          {frame}
        </div>
      </Inner>
    );
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-8" />
      {frame}
      <div className="mt-3">{directions}</div>
    </Inner>
  );
};

// ─── Social links ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * Each network's mark, in letters: the networks' own logos are their trademarks, and lucide's brand icons are
 * deprecated (as src/components/companies/company-links.tsx does). Website, email and phone have icons.
 */
const SOCIAL_MARK: Record<SocialNetwork, string> = { instagram: "IG", facebook: "f", youtube: "YT", x: "X", linkedin: "in", whatsapp: "WA", pinterest: "P", threads: "@", google: "G", website: "", email: "", phone: "" };

export function SocialMark({ network, className = "" }: { network: SocialNetwork; className?: string }) {
  if (network === "website") return <Globe className={`h-[1.1em] w-[1.1em] ${className}`} aria-hidden="true" />;
  if (network === "email") return <Mail className={`h-[1.1em] w-[1.1em] ${className}`} aria-hidden="true" />;
  if (network === "phone") return <Phone className={`h-[1.1em] w-[1.1em] ${className}`} aria-hidden="true" />;
  return (
    <span aria-hidden="true" className={`font-bold leading-none tracking-tight ${className}`}>
      {SOCIAL_MARK[network]}
    </span>
  );
}

const socialLinks: Render = (c, s) => {
  const st = s.style;
  const names = st.layout === "names";
  const items = list<Record<string, unknown>>(s.props.profiles).flatMap((it, i) => {
    const network = (SOCIAL_NETWORKS as readonly string[]).includes(str(it.network)) ? (str(it.network) as SocialNetwork) : "website";
    const href = safeLink(c, it.href);
    return href || c.editing ? [{ i, network, href }] : [];
  });
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, { top: "m", bottom: "m" })}>
      <Head c={c} s={s} center className="mb-6" />
      <ul className={`flex flex-wrap gap-3 ${justifyClasses(st, "center")}`}>
        {items.map(({ i, network, href }) => {
          const label = SOCIAL_LABELS[network];
          const away = href ? outside(href) : false;
          const look = names
            ? "inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--s-line)] px-4 text-sm font-medium transition-colors hover:border-[var(--s-accent)] hover:text-[var(--s-accent)]"
            : "inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--s-accent)] text-sm text-[var(--s-on-accent)] transition-opacity hover:opacity-85";
          const inside = (
            <>
              <SocialMark network={network} />
              {names ? <span>{label}</span> : <span className="sr-only">{label}</span>}
              {away && <span className="sr-only"> (opens in a new tab)</span>}
            </>
          );
          return (
            <li key={i} {...fld(c, `profiles.${i}.href`)}>
              {href ? (
                <a href={href} className={look} {...(away ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  {inside}
                </a>
              ) : (
                <span className={`${look} opacity-50`} title="Add the address under Content">
                  {inside}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Inner>
  );
};

// ─── Buttons ────────────────────────────────────────────────────────────────────────────────────────────────

const buttons: Render = (c, s) => {
  const st = s.style;
  const stack = st.layout === "stack";
  const items = list<Record<string, unknown>>(s.props.buttons);
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, { top: "m", bottom: "m" })}>
      <div className={stack ? `flex flex-col gap-3 ${alignClasses(st, "center")} ${isCentered(st, "center") ? "items-center" : "items-start"}` : `flex flex-wrap gap-3 ${justifyClasses(st, "center")}`}>
        {items.map((it, i) => {
          const a = action(it.action);
          if (!a)
            return c.editing ? (
              <span key={i} {...fld(c, `buttons.${i}.action`)} className="studio-btn-2 opacity-50">
                Add the button&rsquo;s words and page
              </span>
            ) : null;
          return <Btn key={i} c={c} a={a} path={`buttons.${i}.action`} second={str(it.look) === "outline"} className={stack ? "min-w-[14rem] justify-center" : ""} />;
        })}
      </div>
    </Inner>
  );
};

// ─── Space or line ──────────────────────────────────────────────────────────────────────────────────────────

const divider: Render = (c, s) => {
  const st = s.style;
  const layout = st.layout ?? "space";
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, { top: "m", bottom: "m" })}>
      {layout === "line" && <hr className="border-0 border-t border-[var(--s-line)]" />}
      {layout === "short" && <hr className={`w-16 border-0 border-t-2 border-[var(--s-accent)] ${blockClasses(st, "center")}`} />}
      {layout === "dots" && (
        <div role="separator" className="flex justify-center gap-3 text-[var(--s-accent)]">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-1.5 w-1.5 rounded-full bg-current" />
          ))}
        </div>
      )}
      {layout === "space" && c.editing && <p className="text-center text-xs text-[var(--s-muted)] opacity-70">Space</p>}
    </Inner>
  );
};

// ─── Numbers ────────────────────────────────────────────────────────────────────────────────────────────────

const stats: Render = (c, s) => {
  const st = s.style;
  const cards = st.layout === "cards";
  const items = list<Record<string, unknown>>(s.props.numbers);
  const count = s.props.countUp === true && !c.editing;
  const cols = items.length >= 4 ? "grid-cols-2 @5xl:grid-cols-4" : items.length === 3 ? "grid-cols-2 @3xl:grid-cols-3" : "grid-cols-2";
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} center className="mb-10" />
      <dl className={`grid gap-4 @3xl:gap-6 ${cols} ${items.length === 1 ? "!grid-cols-1" : ""}`}>
        {items.map((it, i) => (
          <div key={i} className={`flex flex-col-reverse gap-2 ${cards ? "rounded-[var(--r)] bg-[var(--s-card)] p-6 @3xl:p-8" : "py-2"} ${alignClasses(st, "center")}`}>
            <dt {...fld(c, `numbers.${i}.label`)} className="text-[var(--s-muted)]">
              {str(it.label)}
            </dt>
            <dd {...fld(c, `numbers.${i}.value`)} className="studio-h text-4xl text-[var(--s-accent)] [font-variant-numeric:tabular-nums_lining-nums] @3xl:text-5xl">
              <CountUp value={str(it.value)} enabled={count} />
            </dd>
          </div>
        ))}
      </dl>
    </Inner>
  );
};

// ─── Testimonials ───────────────────────────────────────────────────────────────────────────────────────────

/** Customers' words as they gave them: no stars and no review markup for search engines, which would be the business rating itself. */
const testimonials: Render = (c, s) => {
  const st = s.style;
  const layout = st.layout ?? "cards";
  const items = list<Record<string, unknown>>(s.props.reviews);
  const card = (it: Record<string, unknown>, i: number, big = false) => {
    const photo = img(it.photo);
    return (
      <figure className={`flex h-full flex-col justify-between gap-6 rounded-[var(--r)] bg-[var(--s-card)] ${big ? "p-8 @3xl:p-12" : "p-6 @3xl:p-8"}`}>
        <blockquote {...fld(c, `reviews.${i}.quote`)} className={`whitespace-pre-line text-pretty leading-relaxed ${big ? "studio-h text-2xl @3xl:text-3xl" : "text-lg"}`}>
          <span aria-hidden="true" className="studio-h mr-1 text-[var(--s-accent)]">
            “
          </span>
          {str(it.quote) || (c.editing ? "What they said…" : "")}
          <span aria-hidden="true" className="studio-h text-[var(--s-accent)]">
            ”
          </span>
        </blockquote>
        <figcaption className="flex items-center gap-3">
          {(photo || c.editing) && <Frame c={c} image={photo} path={`reviews.${i}.photo`} className="h-12 w-12 shrink-0 rounded-full [&_span]:text-[0px]" />}
          <span className="min-w-0">
            <span {...fld(c, `reviews.${i}.name`)} className="block font-semibold">
              {str(it.name) || (c.editing ? "Their name" : "")}
            </span>
            {str(it.detail) && (
              <span {...fld(c, `reviews.${i}.detail`)} className="block text-sm text-[var(--s-muted)]">
                {str(it.detail)}
              </span>
            )}
          </span>
        </figcaption>
      </figure>
    );
  };
  return (
    <Inner width={widthClass(st.width, layout === "stack" ? "narrow" : "normal")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} center className="mb-10" />
      {layout === "rail" ? (
        <ul className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-4 @3xl:-mx-10 @3xl:gap-6 @3xl:px-10">
          {items.map((it, i) => (
            <li key={i} className="w-[85%] shrink-0 snap-start @3xl:w-[45%] @5xl:w-[32%]">
              {card(it, i)}
            </li>
          ))}
        </ul>
      ) : (
        <ul className={layout === "stack" ? "space-y-6" : `grid gap-4 @3xl:gap-6 ${items.length === 1 ? "" : items.length === 2 ? "@3xl:grid-cols-2" : "@3xl:grid-cols-2 @5xl:grid-cols-3"}`}>
          {items.map((it, i) => (
            <li key={i}>{card(it, i, layout === "stack" || items.length === 1)}</li>
          ))}
        </ul>
      )}
    </Inner>
  );
};

// ─── Icon list ──────────────────────────────────────────────────────────────────────────────────────────────

const iconList: Render = (c, s) => {
  const st = s.style;
  const layout = st.layout ?? "one";
  const items = list<Record<string, unknown>>(s.props.items);
  const ul = layout === "inline" ? `flex flex-wrap gap-x-8 gap-y-3 ${justifyClasses(st, "start")}` : layout === "two" ? "grid gap-x-10 gap-y-4 @3xl:grid-cols-2" : "space-y-4";
  return (
    <Inner width={widthClass(st.width, layout === "one" ? "narrow" : "normal")} className={padClasses(st, { top: "m", bottom: "m" })}>
      <Head c={c} s={s} className="mb-8" />
      <ul className={ul}>
        {items.map((it, i) => {
          const href = safeLink(c, it.href);
          const words = (
            <span {...fld(c, `items.${i}.text`)} className="text-lg leading-snug">
              {str(it.text)}
            </span>
          );
          return (
            <li key={i} className="flex items-start gap-3">
              <span {...fld(c, `items.${i}.icon`)} className="mt-0.5 shrink-0 text-[var(--s-accent)]">
                <Icon name={it.icon} />
              </span>
              {href ? (
                <a href={href} className="underline-offset-4 hover:underline" {...(outside(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  {words}
                </a>
              ) : (
                words
              )}
            </li>
          );
        })}
      </ul>
    </Inner>
  );
};

// ─── Logos ──────────────────────────────────────────────────────────────────────────────────────────────────

const logos: Render = (c, s) => {
  const st = s.style;
  const grid = st.layout === "grid";
  const grey = s.props.grey === true;
  const items = list<Record<string, unknown>>(s.props.logos);
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, { top: "m", bottom: "m" })}>
      <Head c={c} s={s} center className="mb-8" />
      <ul className={grid ? "grid grid-cols-2 gap-4 @3xl:grid-cols-3 @5xl:grid-cols-4" : `flex flex-wrap items-center gap-x-12 gap-y-8 ${justifyClasses(st, "center")}`}>
        {items.map((it, i) => {
          const image = img(it.image);
          const href = safeLink(c, it.href);
          const logo = (
            <div {...fld(c, `logos.${i}.image`)} className={`${grid ? "h-16 w-full" : "h-12 w-32 @3xl:h-14 @3xl:w-40"} ${grey ? "opacity-70 grayscale transition hover:opacity-100 hover:grayscale-0" : ""}`}>
              {image ? <Picture image={image} className="h-full w-full" contain /> : c.editing && <span className="flex h-full w-full items-center justify-center rounded-[var(--r)] bg-[var(--s-card)] text-xs text-[var(--s-muted)]">Choose a logo</span>}
            </div>
          );
          if (!image && !c.editing) return null;
          return (
            <li key={i} className={grid ? "flex items-center justify-center rounded-[var(--r)] bg-[var(--s-card)] p-6" : ""}>
              {href ? (
                <a href={href} className="block" {...(outside(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  {logo}
                  {outside(href) && <span className="sr-only"> (opens in a new tab)</span>}
                </a>
              ) : (
                logo
              )}
            </li>
          );
        })}
      </ul>
    </Inner>
  );
};

// ─── Tabs ───────────────────────────────────────────────────────────────────────────────────────────────────

const tabs: Render = (c, s) => {
  const st = s.style;
  const items = list<Record<string, unknown>>(s.props.tabs).map((t) => ({ title: str(t.title), body: str(t.body) }));
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-8" />
      <TabSet tabs={items} side={st.layout === "side"} editing={c.editing} />
    </Inner>
  );
};

// ─── Progress bars ──────────────────────────────────────────────────────────────────────────────────────────

const progress: Render = (c, s) => {
  const st = s.style;
  const thin = st.layout === "thin";
  const items = list<Record<string, unknown>>(s.props.bars);
  return (
    <Inner width={widthClass(st.width, "narrow")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-8" />
      <ul className="space-y-6">
        {items.map((it, i) => {
          const pct = Math.max(0, Math.min(100, Number(str(it.percent)) || 0));
          return (
            <li key={i} className="space-y-2">
              <p className="flex items-baseline justify-between gap-4 font-medium">
                <span {...fld(c, `bars.${i}.label`)}>{str(it.label)}</span>
                <span {...fld(c, `bars.${i}.percent`)} className="tabular-nums text-[var(--s-muted)]">
                  {pct}%
                </span>
              </p>
              <div aria-hidden="true" className={`overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--s-fg)_12%,transparent)] ${thin ? "h-1.5" : "h-3"}`}>
                <div className="h-full rounded-full bg-[var(--s-accent)]" style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </Inner>
  );
};

// ─── Notice ─────────────────────────────────────────────────────────────────────────────────────────────────

const NOTICE: Record<string, { hue: string; icon: ReactNode; said: string }> = {
  info: { hue: "#2563eb", icon: <Info className="h-6 w-6" aria-hidden="true" />, said: "For information" },
  success: { hue: "#15803d", icon: <CircleCheck className="h-6 w-6" aria-hidden="true" />, said: "Good news" },
  warning: { hue: "#b45309", icon: <TriangleAlert className="h-6 w-6" aria-hidden="true" />, said: "Please note" },
  important: { hue: "#b91c1c", icon: <CircleAlert className="h-6 w-6" aria-hidden="true" />, said: "Important" },
};

const notice: Render = (c, s) => {
  const st = s.style;
  const p = s.props;
  const kind = NOTICE[str(p.kind)] ?? NOTICE.info!;
  const bar = st.layout === "bar";
  const inside = (
    <div className={`flex gap-4 ${bar ? "flex-col @3xl:flex-row @3xl:items-center" : "items-start"}`}>
      <span {...fld(c, "kind")} className="shrink-0" style={{ color: kind.hue }}>
        {kind.icon}
        <span className="sr-only">{kind.said}: </span>
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <Heading c={c} as="h2" text={str(p.heading)} size="text-xl" />
        <Body c={c} text={str(p.body)} path="body" />
      </div>
      <Btn c={c} a={action(p.action)} path="action" second className="shrink-0" />
    </div>
  );
  const box = { borderColor: kind.hue, background: `color-mix(in srgb, ${kind.hue} 9%, var(--s-bg))` };
  if (bar)
    return (
      <div className={`border-y-2 ${padClasses(st, { top: "s", bottom: "s" })}`} style={box}>
        <Inner width={widthClass(st.width)}>{inside}</Inner>
      </div>
    );
  return (
    <Inner width={widthClass(st.width, "narrow")} className={padClasses(st, { top: "m", bottom: "m" })}>
      <div className="rounded-[var(--r)] border-l-4 p-5 @3xl:p-6" style={box}>
        {inside}
      </div>
    </Inner>
  );
};

// ─── Slideshow ──────────────────────────────────────────────────────────────────────────────────────────────

const slider: Render = (c, s) => {
  const st = s.style;
  const contained = st.layout === "contained";
  const slides = list<Record<string, unknown>>(s.props.slides).map((it) => {
    const a = action(it.action);
    const href = a ? cleanHref(a.href) : null;
    const act: Action | null = a && href ? { label: a.label, href: link(c, href) } : null;
    return { image: img(it.image), title: str(it.title), text: str(it.text), action: act };
  });
  const show = <Slides slides={slides} autoplay={s.props.autoplay === true} tall={!contained} editing={c.editing} label={slides.find((x) => x.title)?.title || "Slideshow"} />;
  if (!contained) return <div className={padClasses(st, { top: "none", bottom: "none" })}>{show}</div>;
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <div className="overflow-hidden rounded-[var(--r-img)]">{show}</div>
    </Inner>
  );
};

// ─── Price table ────────────────────────────────────────────────────────────────────────────────────────────

const priceTable: Render = (c, s) => {
  const st = s.style;
  const asList = st.layout === "list";
  const plans = list<Record<string, unknown>>(s.props.plans);
  const note = str(s.props.note);
  const features = (it: Record<string, unknown>, i: number) => {
    const lines = str(it.features)
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return null;
    return (
      <ul {...fld(c, `plans.${i}.features`)} className="space-y-2.5">
        {lines.map((l, j) => (
          <li key={j} className="flex items-start gap-2.5">
            <Check className="mt-1 h-4 w-4 shrink-0 text-[var(--s-accent)]" aria-hidden="true" />
            <span>{l}</span>
          </li>
        ))}
      </ul>
    );
  };
  const price = (it: Record<string, unknown>, i: number) => (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <span {...fld(c, `plans.${i}.price`)} className="studio-h text-4xl [font-variant-numeric:lining-nums]">
        {str(it.price) || (c.editing ? "₹—" : "")}
      </span>
      {str(it.period) && (
        <span {...fld(c, `plans.${i}.period`)} className="text-[var(--s-muted)]">
          {str(it.period)}
        </span>
      )}
    </p>
  );
  const cols = plans.length >= 4 ? "@3xl:grid-cols-2 @5xl:grid-cols-4" : plans.length === 3 ? "@5xl:grid-cols-3" : plans.length === 2 ? "@3xl:grid-cols-2" : "";
  return (
    <Inner width={widthClass(st.width, asList ? "narrow" : plans.length >= 4 ? "wide" : "normal")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} center className="mb-10" />
      <ul className={asList ? "divide-y divide-[var(--s-line)] border-y border-[var(--s-line)]" : `grid items-stretch gap-4 @3xl:gap-6 ${cols} ${plans.length === 1 ? "mx-auto max-w-md" : ""}`}>
        {plans.map((it, i) => {
          const featured = it.featured === true;
          const btn = <Btn c={c} a={action(it.action)} path={`plans.${i}.action`} second={!featured} className={asList ? "shrink-0" : "w-full justify-center"} />;
          if (asList)
            return (
              <li key={i} className="flex flex-col gap-4 py-6 @3xl:flex-row @3xl:items-start @3xl:justify-between">
                <div className="space-y-2">
                  <p className="flex items-center gap-2">
                    <span {...fld(c, `plans.${i}.name`)} className="studio-h text-2xl">
                      {str(it.name)}
                    </span>
                    {featured && <span className="rounded-full bg-[var(--s-accent)] px-2.5 py-0.5 text-xs font-semibold text-[var(--s-on-accent)]">Recommended</span>}
                  </p>
                  {str(it.summary) && (
                    <p {...fld(c, `plans.${i}.summary`)} className="text-[var(--s-muted)]">
                      {str(it.summary)}
                    </p>
                  )}
                  {features(it, i)}
                </div>
                <div className="flex shrink-0 flex-col items-start gap-3 @3xl:items-end">
                  {price(it, i)}
                  {btn}
                </div>
              </li>
            );
          return (
            <li
              key={i}
              className={`studio-tone relative flex flex-col gap-6 rounded-[var(--r)] p-6 @3xl:p-8 ${featured ? "shadow-lg ring-2 ring-[var(--s-accent)]" : "bg-[var(--s-card)]"}`}
              style={featured ? toneVars(c.doc, { tone: "inverse" }) : undefined}
            >
              {featured && <span className="absolute -top-3 left-6 rounded-full bg-[var(--s-accent)] px-3 py-1 text-xs font-semibold text-[var(--s-on-accent)]">Recommended</span>}
              <div className="space-y-2">
                <p {...fld(c, `plans.${i}.name`)} className="studio-h text-2xl">
                  {str(it.name)}
                </p>
                {str(it.summary) && (
                  <p {...fld(c, `plans.${i}.summary`)} className="text-[var(--s-muted)]">
                    {str(it.summary)}
                  </p>
                )}
              </div>
              {price(it, i)}
              <div className="flex-1">{features(it, i)}</div>
              {btn}
            </li>
          );
        })}
      </ul>
      {note && (
        <p {...fld(c, "note")} className={`mt-6 text-sm text-[var(--s-muted)] ${alignClasses(st, "center")}`}>
          {note}
        </p>
      )}
    </Inner>
  );
};

/** The basic elements' drawings, by section type: src/components/sites/studio/sections.tsx adds them to the rest. */
export const ELEMENT_RENDER = { picture, video, map, socialLinks, buttons, divider, stats, testimonials, iconList, logos, tabs, progress, notice, slider, priceTable } satisfies Record<string, Render>;
