"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";
import { uploadOldUnsubscribes } from "@/actions/marketing";
import { Button } from "@/components/ui/button";
import { ActionNotice } from "@/components/ui/action-notice";

const MAX_BYTES = 4 * 1024 * 1024;

/**
 * "Upload the old system's unsubscribes" (owner, 28 Nov 2026 — the DPDP toolkit, src/lib/privacy/old-unsubscribes.ts): the
 * unsubscribe, bounce and complaint lists from Mailchimp, Zoho Campaigns or whatever came before, so nobody who said no
 * there is mailed from here.
 */
export function OldUnsubscribesUpload() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const upload = (file: File) =>
    start(async () => {
      setNotice(null);
      if (file.size > MAX_BYTES) return setNotice({ tone: "error", message: "That file is over 4 MB — split it." });
      const r = await uploadOldUnsubscribes(await file.text(), file.name);
      if (!r.ok) return setNotice({ tone: "error", message: r.error });
      const d = r.data;
      const parts = [
        d.unsubscribed && `${d.unsubscribed.toLocaleString("en-IN")} unsubscribed`,
        d.bounced && `${d.bounced.toLocaleString("en-IN")} bounced`,
        d.complained && `${d.complained.toLocaleString("en-IN")} complained`,
      ].filter(Boolean);
      setNotice({
        tone: "success",
        message: `${d.addresses.toLocaleString("en-IN")} addresses are now held back (${parts.join(", ")}). ${d.contacts.toLocaleString("en-IN")} of them are contacts here, now unsubscribed from every topic.${d.invalid ? ` ${d.invalid} rows weren't addresses.` : ""}`,
      });
      router.refresh();
    });

  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface px-4 py-3 text-sm">
      <div className="font-medium text-text">Moving from another system?</div>
      <p className="text-xs text-muted">
        Upload its unsubscribes, bounces and complaints (a CSV with an Email column; a Reason or Status column saying bounce or complaint is read too),
        so nobody who said no there is mailed from here.
      </p>
      <input ref={input} type="file" accept=".csv,text/csv,.txt" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => input.current?.click()}>
        <FileUp className="h-3.5 w-3.5" aria-hidden /> {pending ? "Bringing them in…" : "Upload the old system's unsubscribes"}
      </Button>
      {notice && <ActionNotice tone={notice.tone}>{notice.message}</ActionNotice>}
    </div>
  );
}
