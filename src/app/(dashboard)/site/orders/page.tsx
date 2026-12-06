import Link from "next/link";
import { notFound } from "next/navigation";
import { isModuleEnabled } from "@/actions/module";
import { loadSiteAdmin } from "@/actions/site-admin";
import { loadSiteOrders } from "@/actions/site-orders";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SitesBar } from "@/components/sites/admin/sites-bar";
import { OrderList } from "@/components/sites/admin/order-list";
import { SITE_ORDERS_PER_PAGE } from "@/lib/sites/site-orders-admin";
import { siteQuery } from "@/lib/sites/keys";

export const metadata = { title: "Website orders" };
export const dynamic = "force-dynamic";

/**
 * Website › Orders (roadmap Phase 1, 6 Dec 2026 — src/lib/sites/site-orders-admin.ts): what the website's checkout and
 * pickup order brought in, the open ones first, each with its customer's CRM record. `site.publish` opens it, as
 * Enquiries: customers' names, numbers and addresses aren't for somebody who only edits the pages.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ site?: string | string[]; page?: string | string[]; show?: string | string[] }> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const sp = await searchParams;
  const siteKey = typeof sp.site === "string" ? sp.site : undefined;
  const page = Math.max(1, Math.min(10_000, Number(typeof sp.page === "string" ? sp.page : 1) || 1));
  const filter = sp.show === "all" ? "all" : "open";
  const admin = await loadSiteAdmin(siteKey);
  if (!admin || !admin.mayPublish) notFound();
  const result = await loadSiteOrders(admin.key, page, filter);
  const q = siteQuery(admin.key);
  const href = (opts: { page?: number; show?: string }) => {
    const p = new URLSearchParams(q ? q.slice(1) : "");
    if ((opts.show ?? filter) === "all") p.set("show", "all");
    if (opts.page && opts.page > 1) p.set("page", String(opts.page));
    const s = p.toString();
    return `/site/orders${s ? `?${s}` : ""}`;
  };
  const pages = result.ok ? Math.max(1, Math.ceil(result.data.total / SITE_ORDERS_PER_PAGE)) : 1;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">Orders</h1>
        <p className="mt-1 text-sm text-muted">
          Orders placed on {admin.name || admin.siteName}. Each customer is also a customer in the CRM, found or added by their mobile number.{" "}
          {admin.takes.orders ? "" : (
            <>
              The website isn&apos;t taking orders: switch them on in{" "}
              <Link href={`/site/settings${q}`} className="font-medium text-brand hover:underline">
                Website settings
              </Link>
              .
            </>
          )}
        </p>
      </div>
      <SitesBar current={admin.key} path="/site/orders" />
      <nav aria-label="Which orders" className="flex gap-2 text-sm">
        {(
          [
            ["open", `Open${result.ok ? ` (${result.data.open})` : ""}`],
            ["all", "All"],
          ] as const
        ).map(([value, label]) => (
          <Link key={value} href={href({ show: value })} aria-current={filter === value ? "page" : undefined} className={`rounded-full border px-3 py-1 ${filter === value ? "border-brand bg-brand/5 font-medium text-brand" : "border-line text-muted hover:text-text"}`}>
            {label}
          </Link>
        ))}
      </nav>
      {!result.ok ? (
        <p className="text-sm text-danger">{result.error}</p>
      ) : result.data.total === 0 ? (
        <div className="space-y-2 rounded-xl border border-dashed border-line-strong p-6 text-sm text-muted">
          <p className="font-medium text-text">{filter === "open" ? "No open orders" : "No orders yet"}</p>
          <p>Orders from the website&apos;s checkout or pickup page come here, newest first.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted">
            {result.data.total} {result.data.total === 1 ? "order" : "orders"}
            {pages > 1 ? ` · page ${page} of ${pages}` : ""}
          </p>
          <OrderList siteKey={admin.key} rows={result.data.rows} />
          {pages > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-between text-sm">
              {page > 1 ? (
                <Link href={href({ page: page - 1 })} className="font-medium text-brand hover:underline">
                  Newer
                </Link>
              ) : (
                <span />
              )}
              {page < pages && (
                <Link href={href({ page: page + 1 })} className="font-medium text-brand hover:underline">
                  Older
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
