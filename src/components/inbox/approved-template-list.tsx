"use client";

import { useEffect, useState } from "react";
import { listApprovedTemplates } from "@/actions/whatsapp-templates";
import type { ApprovedTemplate } from "@/lib/inbox/templates-shared";

/**
 * The WhatsApp templates Meta approved (Settings › Customer inbox › WhatsApp templates), fetched once a page, for every
 * field a template's name is typed into: the inbox after 24 hours, campaigns, quick messages, payment reminders. Typing
 * still works — a template made in WhatsApp Manager and not yet synced is sent all the same.
 */

let cached: Promise<ApprovedTemplate[]> | null = null;

export function useApprovedTemplates(): ApprovedTemplate[] {
  const [list, setList] = useState<ApprovedTemplate[]>([]);
  useEffect(() => {
    let live = true;
    cached ??= listApprovedTemplates().catch(() => []);
    void cached.then((rows) => live && setList(rows));
    return () => {
      live = false;
    };
  }, []);
  return list;
}

/** A `<datalist>` of the approved names, for an input's `list` attribute. */
export function ApprovedTemplateList({ id }: { id: string }) {
  const list = useApprovedTemplates();
  return (
    <datalist id={id}>
      {list.map((t) => (
        <option key={t.name} value={t.name}>
          {t.body.length > 80 ? `${t.body.slice(0, 79)}…` : t.body}
        </option>
      ))}
    </datalist>
  );
}
