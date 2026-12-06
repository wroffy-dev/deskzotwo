import { isModuleEnabled } from "@/actions/module";
import { loadDigitalMenu } from "@/actions/digital-menu";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { MenuManager } from "@/components/menu/menu-manager";

/**
 * Menu (Digital menu, owner, 5 Dec 2026 — Phase 0 D, src/lib/digital-menu): the items on the workspace's view-only menu,
 * shown on its website by the menu section. Off until installed from Settings › Marketplace.
 */
export default async function Page() {
  if (!(await isModuleEnabled("digital_menu"))) return <ModuleDisabledNotice moduleKey="digital_menu" />;
  const view = await loadDigitalMenu();
  return (
    <div className="animate-fade-rise space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">Menu</h1>
        <p className="mt-1 text-sm text-muted">The dishes your customers see on your website&apos;s menu, by category — with veg, non-veg or egg, and what&apos;s sold out right now.</p>
      </div>
      <MenuManager initial={view} />
    </div>
  );
}
