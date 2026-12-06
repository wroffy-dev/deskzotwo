"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { adjustMemberPoints, giveMemberCode, saveMemberDates, saveMemberReferrer } from "@/actions/loyalty";
import type { MemberView } from "@/lib/loyalty/members";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

const KIND_LABEL: Record<string, string> = {
  EARN: "Earned on a bill",
  REFERRAL: "Referral",
  ADJUST: "By hand",
  REDEEM: "Redeemed",
  RESTORE: "Put back",
  REVERSE: "Taken back",
  EXPIRE: "Expired",
};

/** A customer's points and what can be done about them (Phase 0 C — src/lib/loyalty/members.ts). */
export function MemberDetail({ view, offers, manage, redeem }: { view: MemberView; offers: { id: string; name: string }[]; manage: boolean; redeem: boolean }) {
  const router = useRouter();
  const m = view.member;
  const [birthday, setBirthday] = useState(m?.birthday ?? "");
  const [anniversary, setAnniversary] = useState(m?.anniversary ?? "");
  const [referrer, setReferrer] = useState("");
  const [points, setPoints] = useState("");
  const [note, setNote] = useState("");
  const [offerId, setOfferId] = useState(offers[0]?.id ?? "");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run<T>(work: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>, done: (data: T) => string) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await work();
      if (!result.ok) return setError(result.error);
      setNotice(done(result.data));
      router.refresh();
    });
  }

  return (
    <div className="animate-fade-rise space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="text-xs text-muted">
            <Link href="/loyalty" className="hover:underline">
              Loyalty
            </Link>
          </p>
          <h1 className="text-xl font-semibold text-text">{view.name}</h1>
          {view.phone && <p className="text-sm text-muted">{view.phone}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Badge tone="brand" className="text-sm">
            {(m?.balance ?? 0).toLocaleString("en-IN")} points
          </Badge>
          {m && <span className="text-xs text-muted">{m.earned.toLocaleString("en-IN")} earned in all</span>}
        </div>
      </div>
      {m?.expiringSoon && (
        <p className="text-sm text-warning">
          {m.expiringSoon.points.toLocaleString("en-IN")} points expire on {m.expiringSoon.on}.
        </p>
      )}
      {!m && <p className="text-sm text-muted">Not a member yet: they join with their first paid bill, or when you note their birthday or who referred them.</p>}

      {(notice || error) && (
        <p role={error ? "alert" : "status"} className={error ? "text-sm text-danger" : "text-sm text-success"}>
          {error ?? notice}
        </p>
      )}

      <div className="grid grid-cols-1 gap-5 @4xl:grid-cols-2">
        <Card>
          <CardHeader className="text-sm font-medium text-text">Birthday and anniversary</CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted">An Automate workflow on &ldquo;A customer&apos;s birthday is coming up&rdquo; sends their offer, with a code only they can use.</p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1">
                <span className="block text-xs text-muted">Birthday</span>
                <Input type="date" value={birthday} onChange={(e) => setBirthday(e.target.value)} disabled={!redeem} className="h-8" />
              </label>
              <label className="space-y-1">
                <span className="block text-xs text-muted">Anniversary</span>
                <Input type="date" value={anniversary} onChange={(e) => setAnniversary(e.target.value)} disabled={!redeem} className="h-8" />
              </label>
              {redeem && (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => saveMemberDates({ companyId: view.companyId, birthday, anniversary }), () => "Saved.")}>
                  Save
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="text-sm font-medium text-text">Referrals</CardHeader>
          <CardContent className="space-y-3 text-sm">
            {m && (
              <p>
                Their code for a friend: <span className="font-mono font-medium text-text">{m.referralCode}</span>
                {m.referrals > 0 && <span className="text-muted"> · referred {m.referrals}</span>}
              </p>
            )}
            {m?.referredBy ? (
              <p className="text-muted">
                Referred by{" "}
                <Link href={`/loyalty/members/${m.referredBy.companyId}`} className="text-text hover:underline">
                  {m.referredBy.name}
                </Link>
                .
              </p>
            ) : (
              redeem && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="space-y-1">
                    <span className="block text-xs text-muted">Referred by (their friend&apos;s code)</span>
                    <Input value={referrer} onChange={(e) => setReferrer(e.target.value.toUpperCase())} placeholder="REF-…" className="h-8 uppercase" />
                  </label>
                  <Button size="sm" variant="secondary" disabled={pending || !referrer.trim()} onClick={() => run(() => saveMemberReferrer({ companyId: view.companyId, code: referrer }), () => "Referral noted — their friend earns points when this customer's first bill is paid.")}>
                    Note
                  </Button>
                </div>
              )
            )}
          </CardContent>
        </Card>

        {manage && (
          <Card>
            <CardHeader className="text-sm font-medium text-text">Give or take points</CardHeader>
            <CardContent className="flex flex-wrap items-end gap-2 text-sm">
              <label className="space-y-1">
                <span className="block text-xs text-muted">Points (minus to take)</span>
                <Input type="number" step={1} value={points} onChange={(e) => setPoints(e.target.value)} className="h-8 w-32" />
              </label>
              <label className="min-w-48 flex-1 space-y-1">
                <span className="block text-xs text-muted">Why</span>
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="A goodwill gesture" className="h-8" />
              </label>
              <Button size="sm" variant="secondary" disabled={pending || !Number(points) || note.trim().length < 3} onClick={() => run(() => adjustMemberPoints({ companyId: view.companyId, points: Number(points), note }), () => "Done.")}>
                Save
              </Button>
            </CardContent>
          </Card>
        )}

        {manage && offers.length > 0 && (
          <Card>
            <CardHeader className="text-sm font-medium text-text">Give a personal code</CardHeader>
            <CardContent className="flex flex-wrap items-end gap-2 text-sm">
              <label className="min-w-48 flex-1 space-y-1">
                <span className="block text-xs text-muted">For the offer</span>
                <Select value={offerId} onChange={(e) => setOfferId(e.target.value)} className="h-8">
                  {offers.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </label>
              <Button size="sm" variant="secondary" disabled={pending || !offerId} onClick={() => run(() => giveMemberCode({ companyId: view.companyId, offerId }), (d) => `Their code is ${d.code} — only they can use it, once.`)}>
                Give
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      {view.codes.length > 0 && (
        <Card className="overflow-x-auto">
          <CardHeader className="text-sm font-medium text-text">Their codes</CardHeader>
          <table className="w-full text-sm">
            <tbody>
              {view.codes.map((c) => (
                <tr key={c.code} className="border-t border-line">
                  <td className="px-4 py-2 font-mono">{c.code}</td>
                  <td className="px-4 py-2">{c.offer}</td>
                  <td className="px-4 py-2 text-muted">{c.reason === "GIVEN" ? "Given" : c.reason === "BIRTHDAY" ? "Birthday" : "Anniversary"}</td>
                  <td className="px-4 py-2 text-muted">{c.used ? "Used" : c.validUntil ? `Until ${c.validUntil}` : "Open"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card className="overflow-x-auto">
        <CardHeader className="text-sm font-medium text-text">Points, latest first</CardHeader>
        <table className="w-full text-sm">
          <tbody>
            {view.entries.length === 0 && (
              <tr>
                <td className="px-4 py-4 text-muted">Nothing yet.</td>
              </tr>
            )}
            {view.entries.map((e) => (
              <tr key={e.id} className="border-t border-line">
                <td className="whitespace-nowrap px-4 py-2 text-muted">{e.at.slice(0, 10)}</td>
                <td className="px-4 py-2">{KIND_LABEL[e.kind] ?? e.kind}</td>
                <td className="px-4 py-2 text-muted">
                  {e.documentId ? (
                    <Link href={`/documents/${e.documentId}`} className="hover:underline">
                      {e.note ?? "The bill"}
                    </Link>
                  ) : (
                    e.note
                  )}
                  {e.expiresAt && e.points > 0 && <span className="ml-2 text-xs">· lasts to {e.expiresAt}</span>}
                </td>
                <td className={`whitespace-nowrap px-4 py-2 text-right tabular-nums ${e.points < 0 ? "text-danger" : "text-success"}`}>
                  {e.points > 0 ? "+" : ""}
                  {e.points.toLocaleString("en-IN")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
