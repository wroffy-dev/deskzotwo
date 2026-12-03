import { workspacePack } from "@/lib/country-pack";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { formatRupees } from "@/lib/accounts/money";
import { cn } from "@/lib/utils";
import { shortMoney } from "@/lib/collections/chase";
import type { GlanceCard } from "@/actions/accounts-reports";

/**
 * "Accounts at a glance" (owner, 22 Oct 2026): what needs looking at across the books and the stock, each figure
 * a link to the page that deals with it. Only the cards this person may follow are here (`accountsGlance`).
 */
export function GlanceStrip({ cards }: { cards: GlanceCard[] }) {
  if (cards.length === 0) return null;
  // On a phone (owner, 29 Nov 2026), the cards with nothing in them fold into one line under the rest.
  const quiet = cards.filter((c) => c.value === 0);
  return (
    <section aria-labelledby="accounts-glance" className="mt-4">
      <h2 id="accounts-glance" className="text-sm font-medium text-text">
        Accounts at a glance
      </h2>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 max-md:gap-2">
        {cards.map((c) => (
          <Link key={c.key} href={c.href} className={cn("block", c.value === 0 && "max-md:hidden")}>
            <Card className="h-full px-4 py-3 transition-colors hover:bg-surface-sunken max-md:px-3 max-md:py-2.5">
              <div className="text-xs uppercase tracking-wide text-subtle max-md:normal-case max-md:tracking-normal">{c.label}</div>
              {/* Short money on a phone: ₹61.8L. */}
              {c.kind === "money" && (
                <div className={cn("mt-1 text-base font-semibold tabular-nums md:hidden", c.tone === "danger" && c.value !== 0 ? "text-danger" : c.tone === "warning" && c.value !== 0 ? "text-warning" : "text-text")} title={formatRupees(c.value)}>
                  {shortMoney(c.value)}
                </div>
              )}
              <div
                className={cn(
                  "mt-1 text-lg font-semibold tabular-nums",
                  c.kind === "money" && "max-md:hidden",
                  c.tone === "danger" && c.value !== 0 ? "text-danger" : c.tone === "warning" && c.value !== 0 ? "text-warning" : "text-text",
                )}
              >
                {c.kind === "money" ? formatRupees(c.value) : c.value.toLocaleString(workspacePack().india ? "en-IN" : "en-US")}
              </div>
              {c.hint && <div className="mt-0.5 text-xs text-muted max-md:truncate">{c.hint}</div>}
            </Card>
          </Link>
        ))}
      </div>
      {quiet.length > 0 && (
        <p className="mt-2 text-xs text-muted md:hidden">
          Nothing waiting: {quiet.map((c) => c.label.toLowerCase()).join(", ")} ✓
        </p>
      )}
    </section>
  );
}
