import { DIET_LABEL, type MenuDiet, type MenuSection } from "@/lib/sites/block-modules";

/**
 * What both website editors draw a Digital menu with: the first editor's menu block (../render.tsx) and the studio's
 * menu section (./studio/business.tsx). No state and nothing server-only.
 */

/** The square-and-dot mark Indian menus print: green for veg, red for non-veg, yellow for egg. */
export function DietMark({ diet }: { diet: MenuDiet }) {
  const colour = diet === "VEG" ? "#15803d" : diet === "EGG" ? "#ca8a04" : "#b91c1c";
  return (
    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center border-2" style={{ borderColor: colour }} title={DIET_LABEL[diet]}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: colour }} aria-hidden="true" />
      <span className="sr-only">{DIET_LABEL[diet]}</span>
    </span>
  );
}

/** A design's preview has no menu of its own: two sample dishes show how one looks. */
export const SAMPLE_MENU: MenuSection[] = [
  {
    category: "Sample",
    dishes: [
      { name: "Your dishes show here", description: "From the items on your Digital menu, with their prices.", price: null, diet: "VEG", soldOut: false },
      { name: "A sold-out dish", description: "Marked, or left out — you choose.", price: null, diet: "NON_VEG", soldOut: true },
    ],
  },
];
