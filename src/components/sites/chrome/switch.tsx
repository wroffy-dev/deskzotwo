"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

/**
 * deskzo.com/sites and every page under it, by address. The browser's address is /sites/…; on the server, behind the
 * proxy's rewrite into the site's folder, it may read /platform-site/sites/… — both are the same page, so the answer is
 * the same either side and the page hydrates without a mismatch.
 */
export function onSitesPath(pathname: string): boolean {
  return /^(?:\/platform-site)?\/sites(?:\/|$)/.test(pathname);
}

/**
 * The site's frame is one layout for every page of the public site, and a layout stays put when a visitor moves between
 * pages, so the server can't choose the header once for the address it was first asked for. Both are drawn there; this
 * shows the one for the page in the browser now, and changes it as the visitor moves between Sites and the rest.
 */
export function SitesChromeSwitch({ sites, other }: { sites: ReactNode; other: ReactNode }) {
  const pathname = usePathname() ?? "";
  return <>{onSitesPath(pathname) ? sites : other}</>;
}
