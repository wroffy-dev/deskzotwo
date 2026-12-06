import { ArrowRight, ChevronDown, Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { productById, productsFor, rupees, type Person, type Service } from "@/lib/sites/studio/data";
import { type Device, type Overlay, type Section, type SectionStyle, type SectionType, sectionDef } from "@/lib/sites/studio/schema";
import { alignClasses, blockClasses, fadeClasses, headingClasses, hideClasses, isCentered, justifyClasses, onlyOnClasses, padClasses, toneVars, widthClass } from "@/components/sites/studio/style";
import { action, Body, Btn, Buttons, Eyebrow, Frame, fld, Heading, HoursList, Icon, img, Inner, link, list, pageWith, ProductCard, productHref, str, type Ctx } from "@/components/sites/studio/ui";
import { Picture } from "@/components/sites/studio/art";
import { MenuBrowser, ProductBrowser } from "@/components/sites/studio/demo/browse";
import { ProductBuy, ProductGallery } from "@/components/sites/studio/demo/product";
import { Checkout } from "@/components/sites/studio/demo/checkout";
import { Booking } from "@/components/sites/studio/demo/booking";
import { Pickup } from "@/components/sites/studio/demo/pickup";
import { EnquiryForm } from "@/components/sites/studio/demo/enquiry";
import { Foot, Head, PAD, type Render } from "@/components/sites/studio/section-parts";
import { ELEMENT_RENDER } from "@/components/sites/studio/elements";
import { BUSINESS_RENDER } from "@/components/sites/studio/business";
import { MORE_RENDER } from "@/components/sites/studio/more-elements";
import { bgVideoSrc, ShapeEdge } from "@/components/sites/studio/effects";
import { BgVideo, SlideTimer } from "@/components/sites/studio/site-extras";

/**
 * Every section of a version-2 site, drawn from its props and style (src/lib/sites/studio/schema.ts SECTIONS) and the
 * business's data. Each type has its own layouts; spacing, alignment, heading size, width and colours come from the
 * section's style over the site's tokens. In the editor (`c.editing`) each section carries `data-sid` and each field
 * `data-field`, which is how a click on the canvas selects it, and a section hidden somewhere stays in view, faded.
 */

/** A trimmed context for the parts that run in the visitor's browser: they don't need every page. */
const lite = (c: Ctx): Ctx => ({ ...c, doc: { ...c.doc, pages: [] }, page: { ...c.page, sections: [] } });

// ─── Intro ──────────────────────────────────────────────────────────────────────────────────────────────────

const hero: Render = (c, s, first) => {
  const p = s.props;
  const st = s.style;
  const layout = st.layout ?? "fullbleed";
  const fallback = layout === "minimal" ? "center" : "start";
  const image = img(p.image);
  const note = str(p.note);
  const words = (
    <div className={`space-y-6 ${alignClasses(st, fallback)}`}>
      <Eyebrow c={c} text={str(p.eyebrow)} />
      <Heading c={c} as={first ? "h1" : "h2"} text={str(p.heading)} size={`${headingClasses(c.doc, st, "xl")} leading-[1.04]`} />
      <Body c={c} text={str(p.body)} path="body" className={`max-w-xl text-lg @5xl:text-xl ${blockClasses(st, fallback)}`} />
      <Buttons c={c} primary={action(p.primary)} secondary={action(p.secondary)} className={`pt-2 ${justifyClasses(st, fallback)}`} />
      {note && (
        <p {...fld(c, "note")} className="text-sm text-[var(--s-muted)]">
          {note}
        </p>
      )}
    </div>
  );
  const pad = padClasses(st, { top: "xl", bottom: "xl" });

  if (layout === "fullbleed") {
    const center = isCentered(st, fallback);
    return (
      <div className="relative isolate overflow-hidden">
        <Frame c={c} image={image} path="image" className="aspect-[4/3] w-full @3xl:absolute @3xl:inset-0 @3xl:-z-10 @3xl:aspect-auto @3xl:h-full" eager />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 hidden @3xl:block"
          style={{ background: center ? "color-mix(in srgb, var(--s-bg) 58%, transparent)" : "linear-gradient(90deg, var(--s-bg) 0%, color-mix(in srgb, var(--s-bg) 82%, transparent) 36%, transparent 70%)" }}
        />
        <Inner width={widthClass(st.width, "wide")} className={`${pad} flex @3xl:min-h-[34rem] @3xl:items-center @5xl:min-h-[42rem]`}>
          <div className={`max-w-xl @5xl:max-w-2xl ${blockClasses(st, fallback)}`}>{words}</div>
        </Inner>
      </div>
    );
  }
  if (layout === "split")
    return (
      <Inner width={widthClass(st.width, "wide")} className={pad}>
        <div className="grid items-center gap-10 @3xl:grid-cols-2 @5xl:gap-20">
          {words}
          <div className="relative">
            <div aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 rounded-[var(--r-img)] bg-[var(--s-card)] @3xl:translate-x-5 @3xl:translate-y-5" />
            <Frame c={c} image={image} path="image" className="relative aspect-[4/3] rounded-[var(--r-img)] @3xl:aspect-[4/5]" eager />
          </div>
        </div>
      </Inner>
    );
  if (layout === "framed")
    return (
      <Inner width={widthClass(st.width, "wide")} className={pad}>
        <div className="grid items-center gap-12 @3xl:grid-cols-[1.1fr_1fr] @5xl:gap-20">
          {words}
          <div className="relative mx-auto w-full max-w-[26rem] @max-3xl:max-w-[20rem]">
            <div aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 rounded-t-[999px] rounded-b-[var(--r-img)] border-2 border-[var(--s-accent)]" />
            <Frame c={c} image={image} path="image" className="relative aspect-[4/5] rounded-t-[999px] rounded-b-[var(--r-img)]" eager />
          </div>
        </div>
      </Inner>
    );
  return (
    <Inner width={widthClass(st.width, "narrow")} className={pad}>
      {words}
    </Inner>
  );
};

const pageIntro: Render = (c, s, first) => {
  const st = s.style;
  const layout = st.layout ?? "plain";
  const head = <Head c={c} s={s} size="l" as={first ? "h1" : "h2"} />;
  if (layout === "image")
    return (
      <Inner width={widthClass(st.width)} className={padClasses(st, { top: "l", bottom: "m" })}>
        <div className="grid items-center gap-10 @3xl:grid-cols-2">
          {head}
          <Frame c={c} image={img(s.props.image)} path="image" className="aspect-[16/10] rounded-[var(--r-img)]" eager />
        </div>
      </Inner>
    );
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, { top: "l", bottom: "m" })}>
      {head}
    </Inner>
  );
};

// ─── Shop ───────────────────────────────────────────────────────────────────────────────────────────────────

const productGrid: Render = (c, s) => {
  const p = s.props;
  const st = s.style;
  const layout = st.layout ?? "grid";
  const filters = p.filters === true;
  const products = productsFor(c.data, { ids: list<string>(p.products), collection: str(p.collection) || undefined, limit: Number(str(p.limit)) || 8 });
  const pad = padClasses(st, PAD);
  const empty = products.length === 0 && <p className="py-10 text-center text-[var(--s-muted)]">No products to show yet. Add them under Products.</p>;

  if (layout === "feature")
    return (
      <Inner width={widthClass(st.width, "wide")} className={pad}>
        <div className="grid gap-10 @5xl:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] @5xl:gap-20">
          <div className="space-y-6 @5xl:sticky @5xl:top-32 @5xl:self-start">
            <Head c={c} s={s} />
            <Btn c={c} a={action(p.action)} path="action" second />
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-10 @3xl:gap-x-6">
            {products.map((x) => (
              <ProductCard key={x.id} c={c} p={x} sizes="text-xl" />
            ))}
            {empty}
          </div>
        </div>
      </Inner>
    );
  if (layout === "rail")
    return (
      <Inner width={widthClass(st.width, "wide")} className={pad}>
        <Head c={c} s={s} actionKey="action" className="mb-8" />
        <div className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-4 @3xl:-mx-10 @3xl:gap-6 @3xl:px-10">
          {products.map((x) => (
            <div key={x.id} className="w-[70%] shrink-0 snap-start @3xl:w-[34%] @5xl:w-[23%]">
              <ProductCard c={c} p={x} />
            </div>
          ))}
        </div>
        {empty}
      </Inner>
    );
  return (
    <Inner width={widthClass(st.width, "wide")} className={pad}>
      <Head c={c} s={s} actionKey="action" className="mb-10" />
      {filters ? (
        <ProductBrowser c={lite(c)} products={products} columns="4" />
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-10 @3xl:grid-cols-3 @3xl:gap-x-6 @5xl:grid-cols-4">
          {products.map((x) => (
            <ProductCard key={x.id} c={c} p={x} />
          ))}
        </div>
      )}
      {empty}
      <Foot c={c} s={s} />
    </Inner>
  );
};

const collectionTiles: Render = (c, s) => {
  const st = s.style;
  const items = list<Record<string, unknown>>(s.props.items);
  const cards = (st.layout ?? "tiles") === "cards";
  const cols = items.length === 2 ? "@3xl:grid-cols-2" : items.length === 3 ? "@3xl:grid-cols-3" : "@3xl:grid-cols-2 @5xl:grid-cols-4";
  return (
    <Inner width={widthClass(st.width, "wide")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-10" />
      <ul className={`grid grid-cols-2 gap-4 @3xl:gap-6 ${cols}`}>
        {items.map((it, i) => {
          const href = link(c, str(it.href) || "/");
          return cards ? (
            <li key={i} className="group relative space-y-3">
              <Frame c={c} image={img(it.image)} path={`items.${i}.image`} className="aspect-[4/3] rounded-[var(--r-img)]" />
              <h3 {...fld(c, `items.${i}.title`)} className="studio-h flex items-center gap-2 text-xl">
                <a href={href} className="after:absolute after:inset-0 after:content-['']">
                  {str(it.title)}
                </a>
                <ArrowRight className="h-4 w-4 transition-transform motion-safe:group-hover:translate-x-1" aria-hidden="true" />
              </h3>
              {str(it.text) && (
                <p {...fld(c, `items.${i}.text`)} className="text-sm text-[var(--s-muted)]">
                  {str(it.text)}
                </p>
              )}
            </li>
          ) : (
            <li key={i} className="group relative aspect-[3/4] overflow-hidden rounded-[var(--r-img)] bg-[var(--s-card)]">
              <Frame c={c} image={img(it.image)} path={`items.${i}.image`} className="absolute inset-0 transition-transform duration-700 motion-safe:group-hover:scale-[1.04]" />
              <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 space-y-1 p-4 text-white @3xl:p-6">
                <h3 {...fld(c, `items.${i}.title`)} className="studio-h text-2xl @3xl:text-3xl">
                  <a href={href} className="after:absolute after:inset-0 after:content-['']">
                    {str(it.title)}
                  </a>
                </h3>
                {str(it.text) && (
                  <p {...fld(c, `items.${i}.text`)} className="text-sm text-white/85">
                    {str(it.text)}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Inner>
  );
};

const routine: Render = (c, s) => {
  const st = s.style;
  const steps = list<Record<string, unknown>>(s.props.steps);
  const down = (st.layout ?? "steps") === "list";
  return (
    <Inner width={widthClass(st.width, "wide")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} actionKey="action" className="mb-12" />
      <ol className={down ? "divide-y divide-[var(--s-line)] border-y border-[var(--s-line)]" : "grid gap-10 @3xl:grid-cols-2 @5xl:grid-cols-4 @5xl:gap-8"}>
        {steps.map((step, i) => {
          const product = productById(c.data, str(step.product));
          const number = <span className="studio-h text-4xl text-[var(--s-muted)] [font-variant-numeric:lining-nums] @5xl:text-5xl">{String(i + 1).padStart(2, "0")}</span>;
          const label = (
            <p {...fld(c, `steps.${i}.label`)} className="text-xs font-semibold uppercase tracking-[0.18em]">
              {str(step.label)}
            </p>
          );
          const note = str(step.note) && (
            <p {...fld(c, `steps.${i}.note`)} className="text-sm leading-relaxed text-[var(--s-muted)]">
              {str(step.note)}
            </p>
          );
          const named = product && (
            <p className="studio-h text-xl leading-snug">
              <a href={productHref(c, product)} className="underline-offset-4 hover:underline">
                {product.name}
              </a>
              <span className="ml-2 font-[family-name:var(--f-b)] text-sm tabular-nums text-[var(--s-muted)]">{rupees(product.price)}</span>
            </p>
          );
          return down ? (
            <li key={i} className="grid grid-cols-[5rem_1fr] items-center gap-5 py-6 @3xl:grid-cols-[4rem_8rem_1fr] @3xl:gap-8">
              <span className="hidden @3xl:block">{number}</span>
              <div className="aspect-square overflow-hidden rounded-[var(--r-img)] bg-[var(--s-card)]">{product && <Picture image={product.image} className="h-full w-full" decorative />}</div>
              <div className="space-y-2">
                {label}
                {named}
                {note}
              </div>
            </li>
          ) : (
            <li key={i} className="space-y-4">
              <div className="flex items-baseline gap-3 border-b border-[var(--s-line)] pb-3">
                {number}
                {label}
              </div>
              {product && (
                <div className="aspect-[4/3] overflow-hidden rounded-[var(--r-img)] bg-[var(--s-card)]">
                  <Picture image={product.image} className="h-full w-full" decorative />
                </div>
              )}
              {named}
              {note}
            </li>
          );
        })}
      </ol>
      <Foot c={c} s={s} />
    </Inner>
  );
};

const productDetail: Render = (c, s) => {
  const st = s.style;
  const product = c.product ?? c.data.products[0] ?? null;
  if (!product) return <Inner width="max-w-3xl" className="py-20 text-center text-[var(--s-muted)]">Add a product to see this page.</Inner>;
  const stacked = st.layout === "stacked";
  const shop = c.doc.pages.find((p) => p.kind === "standard" && p.sections.some((x) => x.type === "productGrid" || x.type === "menu") && p.slug !== "home");
  const notice =
    c.doc.vertical === "bakery" && product.noticeHours > 0
      ? `Needs ${product.noticeHours >= 24 && product.noticeHours % 24 === 0 ? `${product.noticeHours / 24} day${product.noticeHours === 24 ? "" : "s"}` : `${product.noticeHours} hours`}' notice. The earliest pickup time is shown when you choose one.`
      : null;
  const buy = <ProductBuy product={product} addLabel={str(s.props.addLabel) || "Add to bag"} note={str(s.props.deliveryNote)} showDetails={s.props.showDetails === true} noticeText={notice} />;
  return (
    <Inner width={widthClass(st.width, "wide")} className={padClasses(st, { top: "m", bottom: "l" })}>
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-[var(--s-muted)]">
        <ol className="flex flex-wrap gap-2">
          <li>
            <a href={link(c, "/")} className="hover:underline">
              Home
            </a>
          </li>
          {shop && (
            <li className="before:mr-2 before:content-['/']">
              <a href={link(c, `/${shop.slug}`)} className="hover:underline">
                {shop.title}
              </a>
            </li>
          )}
          <li className="before:mr-2 before:content-['/']" aria-current="page">
            {product.name}
          </li>
        </ol>
      </nav>
      {stacked ? (
        <div className="mx-auto max-w-2xl space-y-10">
          <ProductGallery images={[product.image, ...product.gallery]} name={product.name} />
          {buy}
        </div>
      ) : (
        <div className="grid gap-10 @3xl:grid-cols-2 @5xl:grid-cols-[7fr_5fr] @5xl:gap-16">
          <div className="@3xl:sticky @3xl:top-28 @3xl:self-start">
            <ProductGallery images={[product.image, ...product.gallery]} name={product.name} />
          </div>
          {buy}
        </div>
      )}
    </Inner>
  );
};

/** Where an order or a booking is sent from: the page's address ("" for home) and the section's id (src/lib/sites/order-form.ts). */
const placeOf = (c: Ctx, s: { id: string }) => ({ page: c.page.slug === "home" ? "" : c.page.slug, section: s.id });

const checkout: Render = (c, s) => (
  <Inner width={widthClass(s.style.width, "normal")} className={padClasses(s.style, { top: "m", bottom: "l" })}>
    <Checkout heading={str(s.props.heading) || "Checkout"} note={str(s.props.note)} data={{ shipping: c.data.shipping, business: c.data.business }} shopHref={pageWith(c.doc, "productGrid", "/")} place={placeOf(c, s)} />
  </Inner>
);

const promise: Render = (c, s) => {
  const st = s.style;
  const items = list<Record<string, unknown>>(s.props.items);
  const grid = st.layout === "grid";
  return (
    <Inner width={widthClass(st.width, "wide")} className={padClasses(st, { top: "m", bottom: "m" })}>
      {str(s.props.heading) && <Heading c={c} text={str(s.props.heading)} size={headingClasses(c.doc, st, "m")} className={`mb-8 ${alignClasses(st, "start")}`} />}
      <ul className={`grid gap-6 ${grid ? "@3xl:grid-cols-2" : "grid-cols-2 @5xl:grid-cols-4"} ${grid ? "" : "gap-y-8"}`}>
        {items.map((it, i) => (
          <li key={i} className={`flex gap-3 ${grid ? "rounded-[var(--r)] bg-[var(--s-card)] p-6" : "flex-col @3xl:flex-row"}`}>
            <span {...fld(c, `items.${i}.icon`)} className="text-[var(--s-accent)]">
              <Icon name={it.icon} className="h-6 w-6" />
            </span>
            <span className="space-y-1">
              <span {...fld(c, `items.${i}.title`)} className="block font-semibold">
                {str(it.title)}
              </span>
              {str(it.text) && (
                <span {...fld(c, `items.${i}.text`)} className="block text-sm text-[var(--s-muted)]">
                  {str(it.text)}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Inner>
  );
};

// ─── Clinic ─────────────────────────────────────────────────────────────────────────────────────────────────

function serviceMeta(sv: Service, prices: boolean) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--s-muted)]">
      <span className="inline-flex items-center gap-1">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" /> About {sv.durationMin} min
      </span>
      {prices && <span className="tabular-nums">{sv.priceFrom !== null ? `From ${rupees(sv.priceFrom)}` : "Priced at your visit"}</span>}
    </span>
  );
}

const services: Render = (c, s) => {
  const st = s.style;
  const ids = list<string>(s.props.services);
  const all = ids.length ? ids.map((id) => c.data.services.find((x) => x.id === id)).filter((x): x is Service => !!x) : c.data.services;
  const prices = s.props.showPrices === true;
  const book = pageWith(c.doc, "bookingFlow", "");
  const bookLink = (sv: Service) =>
    book && (
      <a href={link(c, `${book}?s=${sv.id}`)} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-[var(--s-accent)] underline-offset-4 hover:underline">
        Book<span className="sr-only"> {sv.name}</span> <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </a>
    );
  if (st.layout === "list") {
    const groups = [...new Set(all.map((x) => x.category))];
    return (
      <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
        <Head c={c} s={s} actionKey="action" className="mb-10" />
        <div className="space-y-12">
          {groups.map((g) => (
            <section key={g} aria-label={g} className="grid gap-4 @5xl:grid-cols-[14rem_1fr] @5xl:gap-12">
              <h3 className="studio-h text-xl text-[var(--s-muted)]">{g}</h3>
              <ul className="divide-y divide-[var(--s-line)] border-y border-[var(--s-line)]">
                {all
                  .filter((x) => x.category === g)
                  .map((sv) => (
                    <li key={sv.id} className="flex flex-col gap-2 py-5 @3xl:flex-row @3xl:items-center @3xl:justify-between @3xl:gap-8">
                      <div className="space-y-1">
                        <p className="text-lg font-semibold">{sv.name}</p>
                        <p className="text-[var(--s-muted)]">{sv.summary}</p>
                        {serviceMeta(sv, prices)}
                      </div>
                      {bookLink(sv)}
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      </Inner>
    );
  }
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} actionKey="action" className="mb-10" />
      <ul className="grid gap-4 @3xl:grid-cols-2 @5xl:grid-cols-3">
        {all.map((sv) => (
          <li key={sv.id} className="flex flex-col gap-3 rounded-[var(--r)] bg-[var(--s-card)] p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--s-muted)]">{sv.category}</p>
            <p className="studio-h text-xl">{sv.name}</p>
            <p className="flex-1 text-[var(--s-muted)]">{sv.summary}</p>
            {serviceMeta(sv, prices)}
            {bookLink(sv)}
          </li>
        ))}
      </ul>
      <Foot c={c} s={s} />
    </Inner>
  );
};

function personDays(p: Person) {
  const short = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => p.days.includes(d));
  return order.length === 6 && !order.includes(0) ? "Monday to Saturday" : order.map((d) => short[d]).join(", ");
}

const team: Render = (c, s) => {
  const st = s.style;
  const ids = list<string>(s.props.people);
  const people = ids.length ? ids.map((id) => c.data.people.find((x) => x.id === id)).filter((x): x is Person => !!x) : c.data.people;
  const bio = s.props.showBio === true;
  const book = pageWith(c.doc, "bookingFlow", "");
  const row = st.layout === "row";
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-10" />
      <ul className={row ? "divide-y divide-[var(--s-line)]" : "grid gap-8 @3xl:grid-cols-2 @5xl:grid-cols-3"}>
        {people.map((p) => (
          <li key={p.id} className={row ? "grid gap-6 py-8 @3xl:grid-cols-[14rem_1fr] @3xl:gap-10" : "space-y-4"}>
            <div className={`overflow-hidden rounded-[var(--r-img)] bg-[var(--s-card)] ${row ? "aspect-square max-w-[14rem]" : "aspect-[4/5]"}`}>
              <Picture image={p.image} className="h-full w-full" />
            </div>
            <div className="space-y-2">
              <p className="studio-h text-2xl">{p.name}</p>
              <p className="font-medium text-[var(--s-accent)]">{p.role}</p>
              {p.qualifications && <p className="text-sm text-[var(--s-muted)]">{p.qualifications}</p>}
              {bio && p.bio && <p className="leading-relaxed text-[var(--s-muted)]">{p.bio}</p>}
              <p className="text-sm text-[var(--s-muted)]">
                {p.languages.length > 0 && <>Speaks {p.languages.join(", ")} · </>}
                {personDays(p)}
              </p>
              {book && (
                <a href={link(c, `${book}?p=${p.id}`)} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-[var(--s-accent)] underline-offset-4 hover:underline">
                  Book with {p.name.split(" ").slice(0, 2).join(" ")} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Inner>
  );
};

/** A plain drawing of a few streets and a pin: where the business is, without loading a map service. */
function AreaDrawing({ area }: { area: string }) {
  return (
    <svg viewBox="0 0 400 300" className="h-full w-full" role="img" aria-label={`A simple drawing of the streets around ${area || "the business"}`}>
      <rect width="400" height="300" fill="var(--s-card)" />
      <g stroke="var(--s-bg)" strokeLinecap="round">
        <path d="M-10 92 L410 70" strokeWidth="18" />
        <path d="M-10 214 L410 238" strokeWidth="14" />
        <path d="M120 -10 L150 310" strokeWidth="14" />
        <path d="M282 -10 L262 310" strokeWidth="20" />
        <path d="M150 150 L262 150" strokeWidth="8" />
      </g>
      <g fill="var(--s-line)">
        <rect x="20" y="118" width="80" height="70" rx="6" />
        <rect x="170" y="176" width="70" height="30" rx="6" />
        <rect x="300" y="100" width="80" height="100" rx="6" />
        <rect x="170" y="96" width="70" height="36" rx="6" />
      </g>
      <circle cx="40" cy="40" r="22" fill="color-mix(in srgb, var(--s-accent) 18%, var(--s-card))" />
      <g transform="translate(206 150)">
        <circle r="30" fill="color-mix(in srgb, var(--s-accent) 20%, transparent)" />
        <path d="M0 -4 C0 -22 -16 -26 -16 -40 A16 16 0 0 1 16 -40 C16 -26 0 -22 0 -4 Z" fill="var(--s-accent)" />
        <circle cy="-40" r="6" fill="var(--s-on-accent)" />
      </g>
      {area && (
        <text x="206" y="196" textAnchor="middle" fontSize="15" fontWeight="600" fill="var(--s-fg)" style={{ fontFamily: "var(--f-b)" }}>
          {area}
        </text>
      )}
    </svg>
  );
}

const visit: Render = (c, s) => {
  const st = s.style;
  const b = c.data.business;
  const mapsHref = b.address.length ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address.join(", "))}` : "";
  const address = (
    <div className="space-y-2">
      <p className="flex items-center gap-2 font-semibold">
        <MapPin className="h-4 w-4 text-[var(--s-accent)]" aria-hidden="true" /> Address
      </p>
      <address className="not-italic leading-relaxed text-[var(--s-muted)]">
        {b.address.map((l) => (
          <span key={l} className="block">
            {l}
          </span>
        ))}
      </address>
      {b.directions && <p className="text-sm text-[var(--s-muted)]">{b.directions}</p>}
      {mapsHref && (
        <a href={mapsHref} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline underline-offset-4" target="_blank" rel="noopener noreferrer">
          Get directions<span className="sr-only"> (opens a map in a new tab)</span>
        </a>
      )}
    </div>
  );
  const hours = (
    <div className="space-y-2">
      <p className="flex items-center gap-2 font-semibold">
        <Clock className="h-4 w-4 text-[var(--s-accent)]" aria-hidden="true" /> Hours
      </p>
      <HoursList data={c.data} className="text-sm" />
    </div>
  );
  const contact = (
    <div className="space-y-2">
      <p className="flex items-center gap-2 font-semibold">
        <Phone className="h-4 w-4 text-[var(--s-accent)]" aria-hidden="true" /> Contact
      </p>
      {b.phone && (
        <a href={`tel:${b.phone.replace(/\s/g, "")}`} className="block min-h-11 py-2 underline-offset-4 hover:underline">
          {b.phone}
        </a>
      )}
      {b.email && (
        <a href={`mailto:${b.email}`} className="flex min-h-11 items-center gap-2 underline-offset-4 hover:underline">
          <Mail className="h-4 w-4" aria-hidden="true" /> {b.email}
        </a>
      )}
      {b.parking && <p className="text-sm text-[var(--s-muted)]">Parking: {b.parking}</p>}
      {b.access && <p className="text-sm text-[var(--s-muted)]">Access: {b.access}</p>}
    </div>
  );
  const btn = <Btn c={c} a={action(s.props.action)} path="action" />;
  if (st.layout === "cards")
    return (
      <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
        <Head c={c} s={s} className="mb-10" />
        <div className="grid gap-4 @3xl:grid-cols-3">
          {[address, hours, contact].map((x, i) => (
            <div key={i} className="rounded-[var(--r)] bg-[var(--s-card)] p-6">
              {x}
            </div>
          ))}
        </div>
        <div className="mt-8">{btn}</div>
      </Inner>
    );
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <div className="grid gap-12 @3xl:grid-cols-2 @5xl:gap-20">
        <div className="space-y-8">
          <Head c={c} s={s} />
          <div className="grid gap-8 @5xl:grid-cols-2">
            {address}
            {hours}
            {contact}
          </div>
          {btn}
        </div>
        {s.props.showMap === true && (
          <div {...fld(c, "showMap")} className="aspect-[4/3] overflow-hidden rounded-[var(--r-img)] @3xl:aspect-auto @3xl:min-h-[24rem]">
            <AreaDrawing area={b.area} />
          </div>
        )}
      </div>
    </Inner>
  );
};

const bookingFlow: Render = (c, s) => (
  <Inner width={widthClass(s.style.width, "normal")} className={padClasses(s.style, { top: "m", bottom: "l" })}>
    <Booking heading={str(s.props.heading) || "Book an appointment"} intro={str(s.props.intro)} note={str(s.props.note)} data={{ services: c.data.services, people: c.data.people, hours: c.data.hours, booking: c.data.booking, business: c.data.business }} place={placeOf(c, s)} />
  </Inner>
);

// ─── Bakery ─────────────────────────────────────────────────────────────────────────────────────────────────

const menu: Render = (c, s) => {
  const st = s.style;
  const p = s.props;
  const collection = str(p.collection);
  const products = productsFor(c.data, { collection: collection || undefined, limit: Number(str(p.limit)) || 24 });
  return (
    <Inner width={widthClass(st.width, "wide")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} actionKey="action" className="mb-8" />
      <MenuBrowser c={lite(c)} products={products} layout={st.layout ?? "grid"} chips={p.chips === true && !collection} />
      <Foot c={c} s={s} />
    </Inner>
  );
};

const pickupOrder: Render = (c, s) => (
  <Inner width={widthClass(s.style.width, "normal")} className={padClasses(s.style, { top: "m", bottom: "l" })}>
    <Pickup heading={str(s.props.heading) || "Your order"} intro={str(s.props.intro)} note={str(s.props.note)} data={{ hours: c.data.hours, pickup: c.data.pickup, business: c.data.business, products: c.data.products }} menuHref={pageWith(c.doc, "menu", "/")} place={placeOf(c, s)} />
  </Inner>
);

// ─── Enquiries ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The enquiry form (owner, 6 Dec 2026 — src/lib/sites/enquiry-form.ts): in a card, or beside the business's phone, email
 * and WhatsApp. What it sends becomes a lead on the published site only.
 */
const enquiryForm: Render = (c, s) => {
  const st = s.style;
  const p = s.props;
  const b = c.data.business;
  const form = (
    <EnquiryForm
      sectionId={s.id}
      page={c.page.slug}
      askMessage={p.askMessage !== false}
      button={str(p.button)}
      thanks={str(p.thanks)}
      buttonField={fld(c, "button")}
    />
  );
  if ((st.layout ?? "card") === "split") {
    const whatsapp = b.whatsapp.replace(/\D/g, "");
    return (
      <Inner width={widthClass(st.width, "wide")} className={padClasses(st, PAD)}>
        <div className="grid gap-10 @3xl:grid-cols-2 @3xl:items-start">
          <div className="space-y-6">
            <Head c={c} s={s} />
            <ul className="space-y-1 text-[var(--s-muted)]">
              {b.phone && (
                <li>
                  <a href={`tel:${b.phone.replace(/\s/g, "")}`} className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline">
                    <Phone className="h-4 w-4 text-[var(--s-accent)]" aria-hidden="true" /> {b.phone}
                  </a>
                </li>
              )}
              {b.email && (
                <li>
                  <a href={`mailto:${b.email}`} className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline">
                    <Mail className="h-4 w-4 text-[var(--s-accent)]" aria-hidden="true" /> {b.email}
                  </a>
                </li>
              )}
              {whatsapp && (
                <li>
                  <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline">
                    <MessageCircle className="h-4 w-4 text-[var(--s-accent)]" aria-hidden="true" /> WhatsApp<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </li>
              )}
            </ul>
          </div>
          {form}
        </div>
      </Inner>
    );
  }
  return (
    <Inner width={widthClass(st.width, "narrow")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} center className="mb-8" />
      {form}
    </Inner>
  );
};

// ─── Story ──────────────────────────────────────────────────────────────────────────────────────────────────

const story: Render = (c, s) => {
  const st = s.style;
  const p = s.props;
  const layout = st.layout ?? "imageRight";
  const paras = list<string>(p.body);
  const words = (
    <div className={`space-y-5 ${alignClasses(st, "start")}`}>
      <Eyebrow c={c} text={str(p.eyebrow)} />
      <Heading c={c} text={str(p.heading)} size={headingClasses(c.doc, st, "l")} />
      {paras.map((t, i) => (
        <p key={i} {...fld(c, `body.${i}`)} className="text-pretty leading-relaxed text-[var(--s-muted)] @5xl:text-lg">
          {t}
        </p>
      ))}
      <Btn c={c} a={action(p.action)} path="action" second className="mt-2" />
    </div>
  );
  if (layout === "overlap")
    return (
      <Inner width={widthClass(st.width, "wide")} className={padClasses(st, PAD)}>
        <div className="grid items-center @3xl:grid-cols-12">
          <Frame c={c} image={img(p.image)} path="image" className="aspect-[4/3] rounded-[var(--r-img)] @3xl:col-span-7 @3xl:col-start-1 @3xl:row-start-1 @3xl:aspect-[5/4]" />
          <div className="relative -mt-12 mx-4 rounded-[var(--r)] bg-[var(--s-bg)] p-6 shadow-[0_20px_60px_-30px_rgba(0,0,0,.35)] @3xl:col-span-6 @3xl:col-start-7 @3xl:row-start-1 @3xl:m-0 @3xl:p-10 @5xl:p-14">{words}</div>
        </div>
      </Inner>
    );
  const left = layout === "imageLeft";
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <div className="grid items-center gap-10 @3xl:grid-cols-2 @5xl:gap-20">
        <Frame c={c} image={img(p.image)} path="image" className={`aspect-[4/3] rounded-[var(--r-img)] @3xl:aspect-[4/5] ${left ? "" : "@3xl:order-2"}`} />
        {words}
      </div>
    </Inner>
  );
};

const features: Render = (c, s) => {
  const st = s.style;
  const items = list<Record<string, unknown>>(s.props.items);
  const layout = st.layout ?? "cards";
  const cols = str(s.props.columns) === "2" ? "@3xl:grid-cols-2" : str(s.props.columns) === "4" ? "@3xl:grid-cols-2 @5xl:grid-cols-4" : "@3xl:grid-cols-2 @5xl:grid-cols-3";
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-10 @5xl:mb-14" />
      <ul className={layout === "list" ? "grid gap-x-12 @3xl:grid-cols-2" : `grid gap-4 @3xl:gap-6 ${cols}`}>
        {items.map((it, i) => {
          const href = str(it.href);
          const title = (
            <span {...fld(c, `items.${i}.title`)} className="studio-h block text-xl leading-snug">
              {href ? (
                <a href={link(c, href)} className="after:absolute after:inset-0 after:content-['']">
                  {str(it.title)}
                </a>
              ) : (
                str(it.title)
              )}
            </span>
          );
          const text = str(it.text) && (
            <span {...fld(c, `items.${i}.text`)} className="block whitespace-pre-line leading-relaxed text-[var(--s-muted)]">
              {str(it.text)}
            </span>
          );
          if (layout === "list")
            return (
              <li key={i} className="relative flex gap-4 border-b border-[var(--s-line)] py-6">
                <span {...fld(c, `items.${i}.icon`)} className="mt-0.5 text-[var(--s-accent)]">
                  <Icon name={it.icon} className="h-6 w-6" />
                </span>
                <span className="space-y-1.5">
                  {title}
                  {text}
                </span>
              </li>
            );
          if (layout === "numbered")
            return (
              <li key={i} className="relative space-y-3 border-t border-[var(--s-line)] pt-6">
                <span className="studio-h block text-3xl text-[var(--s-accent)] [font-variant-numeric:lining-nums]">{String(i + 1).padStart(2, "0")}</span>
                {title}
                {text}
              </li>
            );
          return (
            <li key={i} className={`relative space-y-3 rounded-[var(--r)] bg-[var(--s-card)] p-6 @5xl:p-8 ${href ? "transition-shadow hover:shadow-md" : ""}`}>
              <span {...fld(c, `items.${i}.icon`)} className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--s-bg)] text-[var(--s-accent)]">
                <Icon name={it.icon} />
              </span>
              {title}
              {text}
              {href && (
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--s-accent)]" aria-hidden="true">
                  More <ArrowRight className="h-4 w-4" />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Inner>
  );
};

const steps: Render = (c, s) => {
  const st = s.style;
  const items = list<Record<string, unknown>>(s.props.items);
  const column = st.layout === "column";
  const cols = items.length >= 4 ? "@3xl:grid-cols-2 @5xl:grid-cols-4" : items.length === 3 ? "@3xl:grid-cols-3" : "@3xl:grid-cols-2";
  return (
    <Inner width={widthClass(st.width, column ? "narrow" : "normal")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-10 @5xl:mb-14" />
      <ol className={column ? "relative space-y-10 border-l border-[var(--s-line)] pl-8" : `grid gap-8 ${cols}`}>
        {items.map((it, i) => (
          <li key={i} className="relative space-y-2">
            <span className={`flex h-10 w-10 items-center justify-center rounded-full bg-[var(--s-accent)] text-sm font-semibold text-[var(--s-on-accent)] ${column ? "absolute -left-[3.3rem] top-0" : ""}`}>{i + 1}</span>
            <p {...fld(c, `items.${i}.title`)} className={`studio-h text-xl ${column ? "" : "pt-2"}`}>
              {str(it.title)}
            </p>
            {str(it.text) && (
              <p {...fld(c, `items.${i}.text`)} className="leading-relaxed text-[var(--s-muted)]">
                {str(it.text)}
              </p>
            )}
          </li>
        ))}
      </ol>
    </Inner>
  );
};

const gallery: Render = (c, s) => {
  const st = s.style;
  const images = list<Record<string, unknown>>(s.props.images);
  const mosaic = (st.layout ?? "mosaic") === "mosaic";
  return (
    <Inner width={widthClass(st.width, "wide")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-10" />
      <ul className={mosaic ? "grid auto-rows-[10rem] grid-cols-2 gap-3 @3xl:auto-rows-[14rem] @5xl:grid-cols-4 @5xl:gap-4" : "-mx-5 flex snap-x gap-3 overflow-x-auto px-5 pb-3 @3xl:mx-0 @3xl:grid @3xl:grid-cols-4 @3xl:overflow-visible @3xl:px-0"}>
        {images.map((it, i) => (
          <li key={i} className={mosaic ? (i === 0 ? "col-span-2 row-span-2" : i === 3 ? "@5xl:col-span-2" : "") : "w-[70%] shrink-0 snap-start @3xl:w-auto"}>
            <figure className="flex h-full flex-col gap-2">
              <Frame c={c} image={img(it.image)} path={`images.${i}.image`} className={`${mosaic ? "min-h-0 flex-1" : "aspect-[4/5]"} rounded-[var(--r-img)]`} />
              {str(it.caption) && (
                <figcaption {...fld(c, `images.${i}.caption`)} className="text-sm text-[var(--s-muted)]">
                  {str(it.caption)}
                </figcaption>
              )}
            </figure>
          </li>
        ))}
      </ul>
    </Inner>
  );
};

const quote: Render = (c, s) => {
  const st = s.style;
  const p = s.props;
  const text = (
    <figure className="space-y-6">
      <blockquote {...fld(c, "text")} className="studio-h text-pretty text-2xl italic leading-snug @3xl:text-3xl @5xl:text-4xl">
        “{str(p.text)}”
      </blockquote>
      {str(p.by) && (
        <figcaption {...fld(c, "by")} className="text-sm font-medium text-[var(--s-muted)]">
          — {str(p.by)}
        </figcaption>
      )}
    </figure>
  );
  if (st.layout === "side")
    return (
      <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
        <div className="grid items-center gap-10 @3xl:grid-cols-[2fr_3fr]">
          <Frame c={c} image={img(p.image)} path="image" className="aspect-square rounded-[var(--r-img)]" />
          {text}
        </div>
      </Inner>
    );
  return (
    <Inner width={widthClass(st.width, "narrow")} className={`${padClasses(st, PAD)} ${alignClasses(st, "center")}`}>
      {text}
    </Inner>
  );
};

const text: Render = (c, s) => (
  <Inner width={widthClass(s.style.width, "narrow")} className={padClasses(s.style, { top: "m", bottom: "m" })}>
    <Heading c={c} text={str(s.props.heading)} size={headingClasses(c.doc, s.style, "m")} className="mb-6" />
    <div className="space-y-4">
      {list<string>(s.props.body).map((t, i) => (
        <p key={i} {...fld(c, `body.${i}`)} className="whitespace-pre-line leading-relaxed text-[var(--s-muted)]">
          {t}
        </p>
      ))}
    </div>
  </Inner>
);

const faq: Render = (c, s) => {
  const st = s.style;
  const items = list<Record<string, unknown>>(s.props.items);
  const two = st.layout === "twoColumn";
  const qs = (
    <div className="divide-y divide-[var(--s-line)] border-y border-[var(--s-line)]">
      {items.map((it, i) => (
        <details key={i} name={`faq-${s.id}`} className="group" open={c.editing && i === 0 ? true : undefined}>
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-lg font-medium [&::-webkit-details-marker]:hidden">
            <span {...fld(c, `items.${i}.q`)}>{str(it.q)}</span>
            <ChevronDown className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p {...fld(c, `items.${i}.a`)} className="whitespace-pre-line pb-5 pr-8 leading-relaxed text-[var(--s-muted)]">
            {str(it.a)}
          </p>
        </details>
      ))}
    </div>
  );
  return (
    <Inner width={widthClass(st.width, two ? "normal" : "narrow")} className={padClasses(st, PAD)}>
      {two ? (
        <div className="grid gap-8 @5xl:grid-cols-[2fr_3fr] @5xl:gap-16">
          <Head c={c} s={s} />
          {qs}
        </div>
      ) : (
        <>
          <Head c={c} s={s} className="mb-8" />
          {qs}
        </>
      )}
    </Inner>
  );
};

const cta: Render = (c, s) => {
  const st = s.style;
  const p = s.props;
  const layout = st.layout ?? "band";
  const fallback = layout === "split" ? "start" : "center";
  const words = (
    <div className={`space-y-5 ${alignClasses(st, fallback)}`}>
      <Heading c={c} text={str(p.heading)} size={headingClasses(c.doc, st, "l")} />
      <Body c={c} text={str(p.body)} path="body" className={`max-w-xl text-lg ${blockClasses(st, fallback)}`} />
      <Buttons c={c} primary={action(p.primary)} secondary={action(p.secondary)} className={`pt-2 ${justifyClasses(st, fallback)}`} />
    </div>
  );
  if (layout === "card")
    return (
      <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
        <div className="studio-tone rounded-[var(--r)] px-6 py-12 @3xl:px-16 @3xl:py-16" style={toneVars(c.doc, { tone: "accent" })}>
          {words}
        </div>
      </Inner>
    );
  if (layout === "split")
    return (
      <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
        <div className="grid items-center gap-10 @3xl:grid-cols-2">
          {words}
          <Frame c={c} image={img(p.image)} path="image" className="aspect-[4/3] rounded-[var(--r-img)]" />
        </div>
      </Inner>
    );
  return (
    <Inner width={widthClass(st.width, "narrow")} className={padClasses(st, PAD)}>
      {words}
    </Inner>
  );
};

const RENDER: Record<SectionType, Render> = {
  hero,
  pageIntro,
  productGrid,
  collectionTiles,
  routine,
  productDetail,
  checkout,
  promise,
  services,
  team,
  visit,
  bookingFlow,
  menu,
  pickupOrder,
  story,
  features,
  steps,
  gallery,
  quote,
  text,
  faq,
  enquiryForm,
  cta,
  ...ELEMENT_RENDER,
  ...BUSINESS_RENDER,
  ...MORE_RENDER,
};

/** The tone a section is drawn in when its style doesn't say: a call to action's band is the brand colour. */
function fallbackTone(s: Section): SectionStyle["tone"] {
  return s.type === "cta" && (s.style.layout ?? "band") === "band" ? "accent" : "base";
}

const DEVICE_NAMES: Record<Device, string> = { desktop: "desktop", tablet: "tablet", mobile: "phone" };

/** One section, in its colours, hidden where its style says (faded instead, in the editor). */
/** How dark a background picture's overlay is. */
const OVERLAY_OPACITY: Record<Overlay, number> = { none: 0, light: 0.25, medium: 0.45, strong: 0.65 };

/**
 * A section's background picture (owner, 6 Dec 2026, as Elementor's classic background): behind everything in the
 * section, cropped to cover it, darkened by the overlay so the words over it stay readable. Decorative: what it shows
 * isn't said to screen readers.
 */
/**
 * What is behind a section's words: its picture (moving slower than the page, if asked), its video over the picture
 * where one plays, and the darkening over both.
 */
function Backdrop({ style, first, video, editing }: { style: SectionStyle; first: boolean; video: string | null; editing: boolean }) {
  const opacity = OVERLAY_OPACITY[style.overlay ?? "medium"];
  // A slideshow (owner, 6 Dec 2026): the background picture and the others, taking turns; in the editor the first only.
  const slides = style.bgImage && style.bgSlides?.length && !editing ? [style.bgImage, ...style.bgSlides] : null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {slides ? (
        <div className={`relative h-full w-full ${style.parallax ? "studio-parallax" : ""}`}>
          {slides.map((image, i) => (
            <div key={i} className="studio-slide absolute inset-0" style={{ opacity: i === 0 ? 1 : 0 }}>
              <Picture image={image} className="h-full w-full" eager={first && i === 0} decorative />
            </div>
          ))}
          <SlideTimer />
        </div>
      ) : (
        style.bgImage && (
          <div className={`h-full w-full ${style.parallax ? "studio-parallax" : ""}`}>
            <Picture image={style.bgImage} className="h-full w-full" eager={first} decorative />
          </div>
        )
      )}
      {video && <BgVideo src={video} title="Background video" />}
      {opacity > 0 && <div className="absolute inset-0" style={{ background: `rgba(0, 0, 0, ${opacity})` }} />}
    </div>
  );
}

/** Stays on screen while the page scrolls (studio.css), on the site only: in the editor every section stays put. */
const STICKY_CLASS = { top: "studio-sticky-top", bottom: "studio-sticky-bottom" } as const;

export function SectionView({ c, s, first }: { c: Ctx; s: Section; first: boolean }) {
  if (s.hidden && !c.editing) return null;
  const render = RENDER[s.type];
  if (!render) return null;
  const video = s.style.bgVideo ? bgVideoSrc(s.style.bgVideo) : null;
  const backdrop = !!s.style.bgImage || !!video;
  const { shapeTop, shapeBottom, shapeTone } = s.style;
  // Sections come into view on the site, never in the editor, where every section stays put to be worked on.
  const motion = c.editing ? undefined : s.style.motion;
  const layered = backdrop || !!shapeTop || !!shapeBottom || !!motion;
  return (
    <section
      id={s.id}
      data-sid={c.editing ? s.id : undefined}
      data-type={c.editing ? s.type : undefined}
      aria-label={c.editing ? sectionDef(s.type).label : undefined}
      className={`studio-tone relative ${layered ? "isolate" : ""} ${c.editing ? fadeClasses(s) : hideClasses(s)} ${s.hidden ? "opacity-40" : ""} ${s.style.sticky && !c.editing ? STICKY_CLASS[s.style.sticky] : ""}`}
      style={toneVars(c.doc, s.style, fallbackTone(s))}
    >
      {backdrop && <Backdrop style={s.style} first={first} video={video} editing={c.editing} />}
      {shapeTop && <ShapeEdge shape={shapeTop} edge="top" tone={shapeTone} />}
      {shapeBottom && <ShapeEdge shape={shapeBottom} edge="bottom" tone={shapeTone} />}
      {layered ? (
        <div className="relative" data-motion={motion}>
          {render(c, s, first)}
        </div>
      ) : (
        render(c, s, first)
      )}
      {c.editing && (s.hidden || (s.hideOn ?? []).length > 0) && (
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex gap-1.5">
          {s.hidden && <span className="rounded bg-black/75 px-2 py-1 text-xs font-medium text-white">Hidden everywhere</span>}
          {(s.hideOn ?? []).map((d) => (
            <span key={d} className={`${onlyOnClasses(d)} rounded bg-black/75 px-2 py-1 text-xs font-medium text-white`}>
              Hidden on {DEVICE_NAMES[d]}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
