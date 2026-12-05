import { note, ol, p, perm, qa, runs, task, ul } from "./_build";
import type { SeedGuide } from "./types";

/**
 * Digital menu — written from src/app/(dashboard)/menu and src/components/menu/menu-manager.tsx (the Menu page),
 * src/actions/digital-menu.ts (who may change it, what is audited), src/lib/digital-menu/menu.ts (what the website
 * shows) and the website's Menu section (src/components/sites/render.tsx, src/lib/sites/block-modules.ts).
 */
export const guide: SeedGuide = {
  slug: "help/digital-menu",
  title: "Digital menu",
  seo: {
    title: "Digital menu: your menu on your website, from your items",
    description: "How to put your items on a digital menu in {siteName}, mark them veg, non-veg or egg, mark a dish sold out, and show the menu on your website.",
    keywords: ["digital menu", "restaurant menu on website", "veg non-veg menu"],
  },
  guide: {
    module: "digital_menu",
    heading: "Digital menu",
    summary: "Your menu, made from the items you already sell: by category, marked veg, non-veg or egg, with prices and what's sold out right now — and shown on your website.",
    purpose: [
      p("The menu is a list of your own items. A dish's name, description, category and price are the item's, so the menu always says what the bill will say. On the menu you only choose which items are on it, mark each one veg, non-veg or egg, and mark a dish sold out for now."),
      p(runs("Show it on your website with a ", { b: "Menu" }, " section. The section reads the menu each time somebody opens the page, so a dish marked sold out a minute ago shows as sold out.")),
      note("The menu is for reading. Ordering from it, and a QR code for each table, aren't part of it."),
    ],
    access: [
      ul(
        runs({ b: "An admin" }, " installs Digital menu from ", { b: "Settings › Marketplace" }, ". It needs Items & Inventory, which holds the dishes."),
        runs({ b: "Everyone" }, " in a workspace where it is installed can open ", { b: "Front desk › Menu" }, ", put items on the menu and mark them, unless an admin hides the section from their role."),
      ),
      p("Nobody can change the menu while viewing the app as somebody else. Every change is in the audit log."),
    ],
    permissions: [perm("section.digitalMenu", "Shows Menu in the Front desk menu and lets people open it, put items on the menu, mark them and take them off. Every role has it until an admin unticks it for one.")],
    setup: [
      ol(
        runs("Add your dishes in ", { b: "Items & Inventory" }, " if they aren't there: a name, a category (Starters, Mains, Drinks…), a short description and a selling price."),
        runs("Install ", { b: "Digital menu" }, " from ", { b: "Settings › Marketplace" }, "."),
        runs("Open ", { b: "Front desk › Menu" }, " and put your dishes on it (below)."),
        runs("Add a ", { b: "Menu" }, " section to your website, in ", { b: "Website" }, ", and publish."),
      ),
    ],
    tasks: [
      task(
        "Put dishes on the menu",
        ol(
          runs("On ", { b: "Front desk › Menu" }, ", search your items by name or category, and select ", { b: "Search" }, ". Leave it empty to see them all."),
          "Tick the dishes to add. Only items in use that aren't on the menu already are listed.",
          runs("Choose ", { b: "Veg" }, ", ", { b: "Non-veg" }, " or ", { b: "Contains egg" }, " for them all, or leave them ", { b: "Not marked" }, "."),
          runs("Select ", { b: "Put on the menu" }, " (it says how many)."),
        ),
        p("Up to 100 at a time. The menu groups dishes by their item's category, and an item with no category goes under More, at the end."),
      ),
      task(
        "Mark a dish sold out, or back on",
        p(runs("Tick ", { b: "Sold out" }, " on its row. Untick it when it's back. Your website shows it as sold out, or leaves it out, as its Menu section says.")),
      ),
      task(
        "Change a dish's name, price or category",
        p("Change it on the item, in Items & Inventory. The menu and the website follow straight away."),
      ),
      task(
        "Take a dish off the menu",
        p("Select the bin on its row. The item itself isn't changed or deleted, and you can put it back on any time."),
      ),
      task(
        "Show the menu on your website",
        ol(
          runs("In ", { b: "Website" }, ", select ", { b: "Add a section" }, " › ", { b: "Menu" }, "."),
          runs("Give it a heading. Under ", { b: "Only these categories, in this order" }, ", list categories to show only those — or none, for the whole menu."),
          runs("Tick ", { b: "Leave prices off" }, " to show the dishes without prices, or ", { b: "Leave out sold-out dishes" }, " to show only what's there today. Otherwise a sold-out dish shows, marked as sold out."),
          "Publish the site.",
        ),
        p("While nothing is on the menu, the section isn't shown at all. If Digital menu is taken away, the section disappears from the site until it's installed again."),
      ),
    ],
    settings: [],
    faq: [
      qa("I can't see Menu in Front desk.", p("Either Digital menu isn't installed (Settings › Marketplace), or your role has had the section hidden in Settings › Access Control.")),
      qa("A dish says “Not shown: the item is no longer in use”.", p("Its item was switched off in Items & Inventory. It stays on the Menu page so you can see it, but the website never shows it. Switch the item back on, or take it off the menu.")),
      qa("Can guests order from the menu?", p("No. The menu is for reading: it shows what you serve and what it costs.")),
      qa("Why isn't a dish's price shown?", p("Its item has no selling price, or the website's Menu section has Leave prices off ticked.")),
    ],
    related: ["items", "forms"],
  },
};
