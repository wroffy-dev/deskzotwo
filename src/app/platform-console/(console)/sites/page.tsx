import type { Metadata } from "next";
import { LayoutTemplate, Tags } from "lucide-react";
import { Banner } from "@/components/console/kit/banner";
import { EmptyState } from "@/components/console/kit/empty-state";
import { PageHeader } from "@/components/console/kit/page-header";
import { Panel } from "@/components/console/kit/panel";
import { CategoryTable, DesignTable, NewCategoryButton, NewDesignButton } from "@/components/console/sites/sites-panels";
import { plural } from "@/lib/console-shared/format";
import { PAGE_ROLES } from "@/lib/console-shared/nav";
import { capsFor } from "@/lib/console-shared/roles";
import { consoleStaff } from "@/lib/platform/console-page";
import { sitesCatalogueBoard } from "@/lib/sites/console-data";

export const metadata: Metadata = { title: "Sites catalogue" };

/**
 * Sites catalogue: the Deskzo Sites designs a new customer's website is made from (src/lib/sites/catalogue.ts),
 * as deskzo.com/sites lists them — every category and design, on sale or not, with the version on offer and the
 * drafts waiting. Every staff member may look; owners and admins add, change and take off sale (the buttons are
 * drawn for them alone, and the actions check again). A design's versions are on its own page.
 */
export default async function ConsoleSitesPage() {
  const staff = await consoleStaff(PAGE_ROLES.sites);
  const caps = capsFor(staff.role);
  const board = await sitesCatalogueBoard();
  const c = board.counts;
  const categories = board.categories.map((x) => ({ id: x.id, key: x.key, name: x.name, active: x.active }));

  return (
    <>
      <PageHeader
        title="Sites catalogue"
        subtitle={`${plural(c.designs, "design")} in ${plural(c.categories, "category", "categories")} · ${c.onOffer} on offer · ${plural(c.drafts, "draft")} waiting`}
        actions={
          caps.manage ? (
            <>
              <NewCategoryButton />
              <NewDesignButton categories={categories} />
            </>
          ) : undefined
        }
      />

      <div className="space-y-6">
        <Banner tone="info" icon={<LayoutTemplate className="h-4 w-4" />} title="A site keeps the version it was made from.">
          Taking a design or category off sale, or publishing a new version, changes what new customers get — never a site already made. A published version never
          changes: a change is a new version, a draft until it is published.
        </Banner>

        <Panel title="Designs" description="In the order deskzo.com/sites lists them. Open one for its versions." padded={false}>
          {board.designs.length > 0 ? (
            <DesignTable rows={board.designs} manage={caps.manage} />
          ) : (
            <EmptyState
              icon={<LayoutTemplate className="h-5 w-5" />}
              title="No designs yet."
              body={categories.length === 0 ? "Add a category first, then a design in it." : "Add a design, then publish its first version."}
              action={caps.manage ? categories.length === 0 ? <NewCategoryButton /> : <NewDesignButton categories={categories} /> : undefined}
            />
          )}
        </Panel>

        <Panel title="Categories" description="An industry, as deskzo.com/sites groups its designs. A category off sale takes all its designs with it." padded={false}>
          {board.categories.length > 0 ? (
            <CategoryTable rows={board.categories} manage={caps.manage} />
          ) : (
            <EmptyState icon={<Tags className="h-5 w-5" />} title="No categories yet." body="A design belongs to one: “Dental clinics”, “Restaurants”…" action={caps.manage ? <NewCategoryButton /> : undefined} />
          )}
        </Panel>
      </div>
    </>
  );
}
