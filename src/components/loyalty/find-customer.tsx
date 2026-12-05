"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { findLoyaltyCustomers } from "@/actions/loyalty";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type Match = { companyId: string; name: string; phone: string | null; member: boolean };

/** Any customer by name or phone — a walk-in included — to see their points or note a birthday or a referrer. */
export function FindLoyaltyCustomer() {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Match[]>([]);

  useEffect(() => {
    const query = q.trim();
    const timer = setTimeout(async () => {
      if (query.length < 2) return setFound([]);
      const result = await findLoyaltyCustomers(query);
      setFound(result.ok ? result.data : []);
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  return (
    <Card className="px-4 py-3">
      <label htmlFor="loyalty-find" className="text-xs text-muted">
        Open any customer
      </label>
      <div className="relative mt-1 max-w-md">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted" aria-hidden />
        <Input id="loyalty-find" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or phone number" className="pl-8" />
      </div>
      {found.length > 0 && (
        <ul className="mt-2 divide-y divide-line text-sm">
          {found.map((f) => (
            <li key={f.companyId} className="flex items-center justify-between gap-2 py-1.5">
              <Link href={`/loyalty/members/${f.companyId}`} className="text-text hover:underline">
                {f.name}
                {f.phone && <span className="ml-2 text-muted">{f.phone}</span>}
              </Link>
              <span className="text-xs text-muted">{f.member ? "Member" : "Not a member yet"}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
