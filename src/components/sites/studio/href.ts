/**
 * A site link as rendered: the site's own paths under `base` when it is shown inside a preview ("/sites/atelier/preview"
 * + "/shop"). Anchors, mail, phone and other sites' addresses are left as they are. Shared by the server-rendered
 * sections and the browser-side parts, so it lives apart from both.
 */
export function siteHref(base: string, href: string): string {
  if (!base || !href.startsWith("/") || href.startsWith("//")) return href;
  return href === "/" ? base : `${base}${href}`;
}
