"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import type { SitePageData } from "@/actions/site";
import { publishSite, restoreSiteRevision, rollbackSite, saveSiteDraft, startSite } from "@/actions/site";
import type { CmsIssue } from "@/lib/cms/types";
import { SITE_BLOCK_TYPES, type SiteBlockType, type WebsiteSpec } from "@/lib/sites/spec";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { confirmAction } from "@/components/ui/confirm";
import { FieldEditor, withStarter, type FieldChoices, type Json } from "@/components/sites/field-editor";
import { SITE_ONLY_BLOCK_TYPES } from "@/components/site/blocks/types";
import { BLOCK_MODULE_LABEL, blockModule, blockShown } from "@/lib/sites/block-modules";
import Link from "next/link";

/**
 * The Website page's editor (Deskzo Sites): pages on the left, the selected page's sections in the middle,
 * the selected section's fields on the right. Saves the whole draft; publishing, rollback and restore need
 * `site.publish`. The server checks everything again (src/actions/site.ts, src/lib/sites/spec.ts).
 */

const SECTION_NAMES: Record<SiteBlockType, string> = {
  hero: "Big heading with buttons",
  pageHeader: "Page heading",
  featureGrid: "Cards (services, features)",
  richText: "Text",
  imageText: "Picture and text",
  stats: "Figures or hours",
  faq: "Questions and answers",
  cta: "Call to action",
  testimonial: "A patient's or customer's words",
  booking: "Booking (tables, rooms, courts)",
  menu: "Menu",
  plans: "Plans and prices",
  enquiryForm: "Enquiry form",
};

/** What a new section starts with: the fields its checks ask for, ready to be filled in. */
const NEW_SECTION: Partial<Record<SiteBlockType, Record<string, Json>>> = {
  hero: { heading: "", subheading: "", primary: { kind: "link", label: "", href: "/contact" } },
  pageHeader: { heading: "", intro: "" },
  featureGrid: { heading: "", columns: 3, items: [{ icon: "check", title: "", body: "" }] },
  richText: { heading: "", content: [{ type: "paragraph", text: "" }] },
  stats: { heading: "", items: [{ value: "", label: "" }] },
  faq: { heading: "", items: [{ question: "", answer: [""] }] },
  cta: { heading: "", body: "", primary: { kind: "link", label: "", href: "/contact" }, variant: "band" },
  // A business's own (src/lib/sites/block-modules.ts): offered only where the module behind each is installed.
  booking: { heading: "Book a table", intro: "", page: "", display: "button", label: "Book a table", note: "" },
  menu: { heading: "Our menu", intro: "", categories: [], hidePrices: false, hideSoldOut: false, note: "" },
  plans: { heading: "Plans", intro: "", items: [{ name: "", price: "", period: "", features: [""], highlight: false, link: { label: "", href: "" } }], note: "" },
  enquiryForm: { heading: "Send us an enquiry", intro: "", form: "", display: "embed", label: "Send an enquiry", note: "" },
};

/**
 * A business's own blocks show every field they start with, even once a save has dropped the empty ones (`withStarter`).
 * The older blocks are left as they were: their starters hold buttons the block may not have any more.
 */
const KEEPS_ITS_FIELDS: ReadonlySet<string> = new Set(SITE_ONLY_BLOCK_TYPES);

/** How a booking or an enquiry shows on the site. */
const DISPLAY_CHOICES = [
  { value: "button", label: "A button to the page" },
  { value: "embed", label: "On the page itself" },
] as const;

/**
 * A button left with no words and no address (a plan's, say) is taken out before saving: the publish check would
 * otherwise ask for both, for a button nobody meant to add.
 */
function withoutEmptyLinks<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutEmptyLinks) as T;
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const link = k === "link" && v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    if (link && !String(link.label ?? "").trim() && !String(link.href ?? "").trim()) continue;
    out[k] = withoutEmptyLinks(v);
  }
  return out as T;
}

function sectionTitle(block: { type: string; props: Record<string, unknown> }): string {
  const heading = typeof block.props.heading === "string" && block.props.heading.trim() ? block.props.heading : "";
  return heading || SECTION_NAMES[block.type as SiteBlockType] || block.type;
}

export function SiteEditor({ data }: { data: SitePageData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const site = data.site;
  const [spec, setSpec] = useState<WebsiteSpec | null>(site?.draft ?? null);
  const [version, setVersion] = useState(site?.draftVersion ?? 0);
  const [dirty, setDirty] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [blockIndex, setBlockIndex] = useState(0);
  const [issues, setIssues] = useState<CmsIssue[]>([]);
  const [mobile, setMobile] = useState(false);
  const readOnly = !data.mayEdit || pending;
  const installed = useMemo(() => new Set(data.blocks.installed), [data.blocks.installed]);
  const choices: FieldChoices = useMemo(() => ({ display: DISPLAY_CHOICES, form: data.blocks.forms }), [data.blocks.forms]);

  const page = spec?.pages[pageIndex] ?? null;
  const block = page?.doc.blocks[blockIndex] ?? null;
  const issuesHere = useMemo(() => issues.filter((i) => i.path.startsWith(`pages[${pageIndex}]`)), [issues, pageIndex]);

  if (!site || !spec) return <StartSite data={data} />;

  function change(next: WebsiteSpec) {
    setSpec(next);
    setDirty(true);
  }
  function changeBlocks(fn: (blocks: WebsiteSpec["pages"][number]["doc"]["blocks"]) => WebsiteSpec["pages"][number]["doc"]["blocks"]) {
    if (!spec || !page) return;
    change({ ...spec, pages: spec.pages.map((p, i) => (i === pageIndex ? { ...p, doc: { ...p.doc, blocks: fn(p.doc.blocks) } } : p)) });
  }
  function move(from: number, to: number) {
    if (!page || to < 0 || to >= page.doc.blocks.length) return;
    changeBlocks((blocks) => {
      const next = [...blocks];
      const [b] = next.splice(from, 1);
      next.splice(to, 0, b);
      return next;
    });
    setBlockIndex(to);
  }
  function addSection(type: SiteBlockType) {
    const props = NEW_SECTION[type];
    if (!props || !page) return;
    changeBlocks((blocks) => [...blocks, { id: crypto.randomUUID().slice(0, 8), type, props } as unknown as (typeof blocks)[number]]);
    setBlockIndex(page.doc.blocks.length);
  }

  function save(then?: (savedVersion: number) => void) {
    if (!spec) return;
    start(async () => {
      const out = await saveSiteDraft(withoutEmptyLinks(spec), version, data.key);
      if (!out.ok) {
        setIssues(out.issues ?? []);
        toast.error(out.error);
        return;
      }
      setIssues([]);
      setVersion(out.data.draftVersion);
      setDirty(false);
      if (then) then(out.data.draftVersion);
      else toast.success("Saved");
    });
  }
  function publish() {
    const go = (v: number) =>
      start(async () => {
        const out = await publishSite(v, "", data.key);
        if (!out.ok) {
          setIssues(out.issues ?? []);
          toast.error(out.error);
          return;
        }
        setIssues([]);
        toast.success(`Published: version ${out.data.number} is live`);
        router.refresh();
      });
    if (dirty) save(go);
    else go(version);
  }
  function back() {
    start(async () => {
      const out = await rollbackSite(data.key);
      if (!out.ok) return void toast.error(out.error);
      toast.success(`Version ${out.data.number} is live again`);
      router.refresh();
    });
  }
  async function restore(revisionId: string, number: number) {
    if (dirty && !(await confirmAction({ title: "Replace your unsaved changes?", message: `Version ${number} will replace what you haven't saved yet.`, confirmLabel: "Replace them", danger: true }))) return;
    start(async () => {
      const out = await restoreSiteRevision(revisionId, version, data.key);
      if (!out.ok) return void toast.error(out.error);
      toast.success(`Version ${number} is in the draft. Check it, then publish.`);
      window.location.reload();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <Badge tone={site.live ? "green" : "default"}>{site.live ? `Live: version ${site.live.number}` : "Not published yet"}</Badge>
          <span>
            Design: {site.template.key} v{site.template.version}
          </span>
          <span>{dirty ? "Unsaved changes" : "All changes saved"}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setMobile((m) => !m)} aria-pressed={mobile}>
            {mobile ? "Desktop view" : "Phone view"}
          </Button>
          {data.mayEdit && (
            <Button variant="secondary" size="sm" disabled={!dirty || pending} onClick={() => save()}>
              Save
            </Button>
          )}
          {data.mayPublish && (
            <Button size="sm" disabled={pending} onClick={publish}>
              Publish
            </Button>
          )}
        </div>
      </div>

      {issues.length > 0 && (
        <Card>
          <CardContent className="space-y-1 py-3 text-sm">
            <p className="font-medium text-danger">Fix these first:</p>
            <ul className="list-disc pl-5 text-text">
              {issues.slice(0, 12).map((i, n) => (
                <li key={n}>
                  {i.message} <span className="text-muted">({i.path})</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)_340px]">
        <Card>
          <CardContent className="space-y-3 py-4">
            <div className="space-y-1">
              <Label htmlFor="site-name">Business name</Label>
              <Input id="site-name" value={spec.name} disabled={readOnly} onChange={(e) => change({ ...spec, name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="site-accent">Brand colour</Label>
              <input id="site-accent" type="color" className="h-9 w-full cursor-pointer rounded-md border border-line" value={spec.theme.accent} disabled={readOnly} onChange={(e) => change({ ...spec, theme: { ...spec.theme, accent: e.target.value } })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="site-page">Page</Label>
              <Select id="site-page" value={pageIndex} onChange={(e) => { setPageIndex(Number(e.target.value)); setBlockIndex(0); }}>
                {spec.pages.map((p, i) => (
                  <option key={p.slug} value={i}>
                    {p.doc.title || p.slug} ({p.slug === "home" ? "/" : `/${p.slug}`})
                  </option>
                ))}
              </Select>
            </div>
            <ol className="space-y-1" aria-label="Sections">
              {page?.doc.blocks.map((b, i) => (
                <li key={b.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setBlockIndex(i)}
                    className={`min-h-9 flex-1 truncate rounded-md border px-2 text-left text-sm ${i === blockIndex ? "border-brand bg-brand-subtle text-brand" : "border-line bg-surface text-text"} ${issuesHere.some((x) => x.blockId === b.id) ? "ring-1 ring-danger" : ""}`}
                  >
                    {sectionTitle(b as unknown as { type: string; props: Record<string, unknown> })}
                  </button>
                  {!readOnly && (
                    <>
                      <Button variant="ghost" size="icon" aria-label="Move up" onClick={() => move(i, i - 1)}><ArrowUp className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" aria-label="Move down" onClick={() => move(i, i + 1)}><ArrowDown className="h-4 w-4" /></Button>
                    </>
                  )}
                </li>
              ))}
            </ol>
            {!readOnly && (
              <div className="space-y-1">
                <Label htmlFor="site-add">Add a section</Label>
                <Select id="site-add" value="" onChange={(e) => e.target.value && addSection(e.target.value as SiteBlockType)}>
                  <option value="">Choose…</option>
                  {SITE_BLOCK_TYPES.filter((t) => NEW_SECTION[t] && blockShown(t, installed)).map((t) => (
                    <option key={t} value={t}>{SECTION_NAMES[t]}</option>
                  ))}
                </Select>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <CardContent className="flex justify-center bg-surface-sunken py-4">
            <div className="w-full space-y-0 overflow-hidden rounded-lg border border-line bg-white text-black" style={{ maxWidth: mobile ? 390 : 880 }}>
              <div className="border-b px-4 py-3 text-sm font-semibold" style={{ color: spec.theme.accent }}>{spec.name || "Your business"}</div>
              {page?.doc.blocks.map((b, i) => {
                const props = b.props as unknown as Record<string, unknown>;
                return (
                  <button key={b.id} type="button" onClick={() => setBlockIndex(i)} className={`block w-full px-5 py-6 text-left ${i === blockIndex ? "outline outline-2 -outline-offset-2" : ""}`} style={{ outlineColor: spec.theme.accent }}>
                    {typeof props.eyebrow === "string" && props.eyebrow && <span className="block text-xs uppercase tracking-wide" style={{ color: spec.theme.accent }}>{props.eyebrow}</span>}
                    <span className="block text-lg font-semibold">{sectionTitle(b as unknown as { type: string; props: Record<string, unknown> })}</span>
                    {!blockShown(b.type, installed) && <span className="mt-1 block text-xs text-neutral-500">Not shown on your site: {BLOCK_MODULE_LABEL[blockModule(b.type) ?? ""] ?? "its module"} isn&apos;t installed.</span>}
                    {typeof (props.subheading ?? props.intro ?? props.body) === "string" && <span className="mt-1 block text-sm text-neutral-600">{String(props.subheading ?? props.intro ?? props.body)}</span>}
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-3 py-4">
              {block ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-text">{SECTION_NAMES[block.type as SiteBlockType] ?? block.type}</h2>
                    {!readOnly && (
                      <Button variant="ghost" size="sm" onClick={() => { changeBlocks((blocks) => blocks.filter((_, i) => i !== blockIndex)); setBlockIndex(Math.max(0, blockIndex - 1)); }}>
                        <Trash2 className="mr-1 h-4 w-4" /> Remove
                      </Button>
                    )}
                  </div>
                  <BlockNotes type={block.type} installed={installed} data={data} />
                  <FieldEditor
                    value={KEEPS_ITS_FIELDS.has(block.type) ? withStarter(NEW_SECTION[block.type as SiteBlockType], block.props as unknown as Json) : (block.props as unknown as Json)}
                    path={`b${blockIndex}`}
                    disabled={readOnly}
                    choices={choices}
                    onChange={(next) => changeBlocks((blocks) => blocks.map((b, i) => (i === blockIndex ? ({ ...b, props: next } as unknown as typeof b) : b)))}
                  />
                </>
              ) : (
                <p className="text-sm text-muted">This page has no sections yet. Add one on the left.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-2 py-4 text-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-text">Published versions</h2>
                {data.mayPublish && site.canRollback && (
                  <Button variant="secondary" size="sm" disabled={pending} onClick={back}>Go back one version</Button>
                )}
              </div>
              {data.revisions.length === 0 ? (
                <p className="text-muted">Nothing published yet.</p>
              ) : (
                <ul className="space-y-1">
                  {data.revisions.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2">
                      <span>
                        Version {r.number} · {new Date(r.publishedAt).toLocaleString()} {r.live && <Badge tone="green">Live</Badge>}
                      </span>
                      {data.mayPublish && (
                        <Button variant="ghost" size="sm" disabled={pending} onClick={() => void restore(r.id, r.number)}>Copy to draft</Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** What a business's own block needs said: that it won't show until its module is installed, or where its content comes from. */
function BlockNotes({ type, installed, data }: { type: string; installed: ReadonlySet<string>; data: SitePageData }) {
  const key = blockModule(type);
  if (key && !installed.has(key)) {
    return (
      <p className="rounded-md border border-warning/40 bg-warning-bg px-3 py-2 text-xs text-warning">
        Not shown on your site until {BLOCK_MODULE_LABEL[key] ?? key} is installed.{" "}
        <Link href="/settings/marketplace" className="underline">
          Settings › Marketplace
        </Link>
      </p>
    );
  }
  const hint =
    type === "menu"
      ? data.blocks.menuCategories.length
        ? `From the items on your Digital menu. Its categories: ${data.blocks.menuCategories.join(", ")}.`
        : "From the items on your Digital menu — nothing is on it yet, so this shows nothing until you add dishes on the Menu page."
      : type === "enquiryForm"
        ? data.blocks.forms.length
          ? "Answers go where the form sends them — a lead, where the form makes one."
          : "No form is open on a public link yet. Make one in Marketing › Forms & events."
        : type === "booking"
          ? "Shows your reservation page, /reserve/<its address>, from Reservations."
          : type === "plans"
            ? "Written here, for now: plans aren't read from anywhere else yet."
            : null;
  return hint ? <p className="text-xs text-muted">{hint}</p> : null;
}

function StartSite({ data }: { data: SitePageData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const designs = data.catalogue.flatMap((c) => c.templates.map((t) => ({ ...t, category: c.name })));
  if (!data.mayEdit) return <p className="text-sm text-muted">The website hasn&apos;t been started yet. Somebody who can edit it starts it from a design.</p>;
  if (!designs.length) return <p className="text-sm text-muted">No designs are available yet.</p>;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {designs.map((d) => (
        <Card key={d.key}>
          <CardContent className="space-y-2 py-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-text">{d.name}</h2>
              <Badge tone={d.tier === "FREE" ? "green" : "amber"}>{d.tier === "FREE" ? "Free" : "Premium"}</Badge>
            </div>
            <p className="text-sm text-muted">{d.summary || d.category}</p>
            <Button
              size="sm"
              disabled={pending || d.tier !== "FREE"}
              onClick={() =>
                start(async () => {
                  const out = await startSite(d.key);
                  if (!out.ok) return void toast.error(out.error);
                  router.refresh();
                })
              }
            >
              Start with this design
            </Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
