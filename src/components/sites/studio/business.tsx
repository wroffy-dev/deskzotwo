import type { ReactNode } from "react";
import { BLOCK_MODULE_LABEL, PAGE_ADDRESS, sectionsForBlock } from "@/lib/sites/block-modules";
import { sectionModule } from "@/lib/sites/studio/business-sections";
import type { Section } from "@/lib/sites/studio/schema";
import { padClasses, widthClass } from "@/components/sites/studio/style";
import { fld, Inner, list, str, type Ctx } from "@/components/sites/studio/ui";
import { Head, PAD, type Render } from "@/components/sites/studio/section-parts";
import { DietMark, SAMPLE_MENU } from "@/components/sites/menu-parts";

/**
 * How a version-2 site draws the business's own sections (src/lib/sites/studio/business-sections.ts), from what its
 * modules hold now: `c.business`, read by src/lib/sites/live-blocks.ts `studioLive` for the live site, the preview and
 * the editor.
 *
 *   · No `c.business` (a design's picture in the gallery): a sample, so the design reads as it will.
 *   · The module isn't installed: nothing on the site; in the editor, a note saying what to install.
 *   · Nothing to show yet (no active reservation page named, nothing on the menu): nothing on the site; in the editor,
 *     a note saying what to do.
 */

type Shown = "sample" | "yes" | "no";

function installed(c: Ctx, s: Section): Shown {
  if (!c.business) return "sample";
  const key = sectionModule(s.type);
  return !key || c.business.installed.includes(key) ? "yes" : "no";
}

/** What the editor shows in place of a section the site leaves out, and why. Never drawn on the site itself. */
function Note({ c, s, children }: { c: Ctx; s: Section; children: ReactNode }) {
  return (
    <Inner width={widthClass(s.style.width, "normal")} className={padClasses(s.style, PAD)}>
      <Head c={c} s={s} center className="mb-6" />
      <p className="mx-auto max-w-xl rounded-[var(--r)] border-2 border-dashed border-[var(--s-line)] p-6 text-center text-sm text-[var(--s-muted)]">{children}</p>
    </Inner>
  );
}

function notInstalled(c: Ctx, s: Section): ReactNode {
  if (!c.editing) return null;
  const name = BLOCK_MODULE_LABEL[sectionModule(s.type) ?? ""] ?? "Its module";
  return (
    <Note c={c} s={s}>
      {name} isn&apos;t installed in this workspace, so your site leaves this section out. Install it from Settings › Marketplace.
    </Note>
  );
}

// ─── Reservations ───────────────────────────────────────────────────────────────────────────────────────────

/** A button to the workspace's reservation page (Reservations, /reserve/<page>), or the page itself in a frame. */
const reservation: Render = (c, s) => {
  const st = s.style;
  const p = s.props;
  const shown = installed(c, s);
  if (shown === "no") return notInstalled(c, s);
  const page = str(p.page).trim();
  const pages = c.business?.reservationPages ?? {};
  const title = PAGE_ADDRESS.test(page) ? pages[page] : undefined;
  if (shown === "yes" && !title) {
    if (!c.editing) return null;
    const yours = Object.keys(pages);
    return (
      <Note c={c} s={s}>
        {page ? `No reservation page is open at /reserve/${page}.` : "Choose the reservation page this section books on, in its settings."}{" "}
        {yours.length ? `Yours: ${yours.join(", ")}.` : "Make one in Reservations › Tables & pages first."}
      </Note>
    );
  }
  const href = shown === "yes" ? `${c.business!.origin}/reserve/${page}` : null;
  const label = str(p.label) || "Book now";
  const note = str(p.note);
  const embed = str(p.display) === "embed";
  const card = (st.layout ?? "card") === "card";
  const body =
    embed && href ? (
      <div {...fld(c, "page")} className="relative">
        <iframe src={`${href}?embed=1`} title={title ?? label} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" className="block w-full rounded-[var(--r)] border border-[var(--s-line)] bg-white" style={{ height: 760 }} />
        {c.editing && <div aria-hidden="true" className="absolute inset-0" />}
      </div>
    ) : (
      <div className="flex justify-center">
        {href ? (
          <a {...fld(c, "label")} href={href} className="studio-btn">
            {label}
          </a>
        ) : (
          <span {...fld(c, "label")} className="studio-btn">
            {label}
          </span>
        )}
      </div>
    );
  return (
    <Inner width={widthClass(st.width, embed ? "normal" : "narrow")} className={padClasses(st, PAD)}>
      <div className={card ? "rounded-[var(--r)] bg-[var(--s-card)] p-6 @3xl:p-10" : ""}>
        <Head c={c} s={s} center className="mb-8" />
        {body}
        {note && (
          <p {...fld(c, "note")} className="mt-6 text-center text-sm text-[var(--s-muted)]">
            {note}
          </p>
        )}
      </div>
    </Inner>
  );
};

// ─── Digital menu ───────────────────────────────────────────────────────────────────────────────────────────

/** The menu as it is now, by category: each dish's veg, non-veg or egg mark, its price, and whether it's sold out. */
const digitalMenu: Render = (c, s) => {
  const st = s.style;
  const p = s.props;
  const shown = installed(c, s);
  if (shown === "no") return notInstalled(c, s);
  const menu = shown === "sample" ? SAMPLE_MENU : (c.business!.menu ?? []);
  const categories = list<unknown>(p.categories).filter((x): x is string => typeof x === "string");
  const sections = shown === "sample" ? menu : sectionsForBlock(menu, { categories, hideSoldOut: p.hideSoldOut === true });
  if (!sections.length) {
    if (!c.editing) return null;
    return (
      <Note c={c} s={s}>
        {menu.length
          ? "None of the categories named here has a dish to show. Check their names against Digital menu, or leave the list empty for the whole menu."
          : "Nothing is on your menu yet. Dishes you add in Digital menu show here."}
      </Note>
    );
  }
  const prices = p.hidePrices !== true;
  const note = str(p.note);
  const columns = (st.layout ?? "columns") === "columns" && sections.length > 1;
  return (
    <Inner width={widthClass(st.width, columns ? "wide" : "normal")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} center className="mb-10" />
      <div {...fld(c, "categories")} className={columns ? "grid gap-x-12 gap-y-10 @3xl:grid-cols-2" : "space-y-10"}>
        {sections.map((sec) => (
          <div key={sec.category}>
            <h3 className="studio-h border-b border-[var(--s-line)] pb-3 text-2xl">{sec.category}</h3>
            <ul className="divide-y divide-[var(--s-line)]">
              {sec.dishes.map((d, i) => (
                <li key={i} className="flex gap-3 py-4">
                  {d.diet ? (
                    <span className="mt-1">
                      <DietMark diet={d.diet} />
                    </span>
                  ) : (
                    <span className="w-4 shrink-0" aria-hidden="true" />
                  )}
                  <div className={`min-w-0 flex-1 ${d.soldOut ? "text-[var(--s-muted)]" : ""}`}>
                    <p className="flex items-baseline justify-between gap-4">
                      <span className="font-medium">{d.name}</span>
                      {prices && d.price && <span className="shrink-0 [font-variant-numeric:tabular-nums]">{d.price}</span>}
                    </p>
                    {d.description && <p className="mt-1 text-sm text-[var(--s-muted)]">{d.description}</p>}
                    {d.soldOut && <p className="mt-1.5 text-xs font-semibold uppercase tracking-wide">Sold out</p>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {note && (
        <p {...fld(c, "note")} className="mt-10 text-center text-sm text-[var(--s-muted)]">
          {note}
        </p>
      )}
    </Inner>
  );
};

export const BUSINESS_RENDER = { reservation, digitalMenu } satisfies Record<string, Render>;
