"use client";

import { useId, useState } from "react";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { confirmAction } from "@/components/ui/confirm";
import { Picture } from "@/components/sites/studio/art";
import { PicturePicker } from "@/components/sites/studio/editor/fields";
import { blankPerson, blankService, newDataId, withoutService } from "@/lib/sites/business-data";
import { DAY_NAMES, rupees, type Person, type Service, type SiteData } from "@/lib/sites/studio/data";
import { CountInput, FieldRow, ItemPanel, ItemTools, ListDetail, MoneyInput, moved } from "@/components/sites/admin/business/fields";

/**
 * Website › Business details › Services and Team: what a clinic's treatments page, its booking screens and its team
 * page show. A service's price is where it starts ("from ₹600"), or none when it is priced at the visit.
 */

type Change = (next: SiteData) => void;

/** Monday first, as a week is read here. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function ServicesTab({ data, onChange, disabled }: { data: SiteData; onChange: Change; disabled: boolean }) {
  const [openId, setOpenId] = useState<string | null>(data.services[0]?.id ?? null);
  const open = data.services.find((s) => s.id === openId) ?? null;
  const index = open ? data.services.indexOf(open) : -1;
  const categories = [...new Set(data.services.map((s) => s.category).filter(Boolean))];
  const set = (patch: Partial<Service>) => open && onChange({ ...data, services: data.services.map((s) => (s.id === open.id ? { ...s, ...patch } : s)) });
  const add = () => {
    const id = newDataId("service", data.services.map((s) => s.id));
    onChange({ ...data, services: [...data.services, blankService(id, open?.category ?? categories[0] ?? "General")] });
    setOpenId(id);
  };
  const remove = async () => {
    if (!open) return;
    const ok = await confirmAction({ title: `Delete ${open.name || "this service"}?`, message: "It leaves the website's pages and booking screens, and the team's profiles. This happens when you save.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    const next = withoutService(data, open.id);
    onChange(next);
    setOpenId(next.services[Math.max(0, index - 1)]?.id ?? null);
  };
  return (
    <ListDetail
      items={data.services}
      openId={openId}
      onOpen={setOpenId}
      onAdd={add}
      addLabel="Add a service"
      emptyText="No services yet. Add what you offer, how long it takes and the price it starts at."
      title={(s, i) => s.name.trim() || `Untitled service ${i + 1}`}
      meta={(s) => `${s.category} · ${s.durationMin} min · ${s.priceFrom === null ? "priced at the visit" : `from ${rupees(s.priceFrom)}`}`}
      matches={(s, q) => `${s.name} ${s.category}`.toLowerCase().includes(q)}
      disabled={disabled}
    >
      {open ? (
        <ItemPanel heading={open.name.trim() || "Untitled service"} disabled={disabled} tools={<ItemTools index={index} count={data.services.length} name={open.name || "this service"} disabled={disabled} onMove={(by) => onChange({ ...data, services: moved(data.services, index, by) })} onDelete={() => void remove()} />}>
          <ServiceFields key={open.id} service={open} set={set} categories={categories} />
        </ItemPanel>
      ) : (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">{data.services.length ? "Choose a service to change it." : "Add your first service."}</p>
      )}
    </ListDetail>
  );
}

function ServiceFields({ service: s, set, categories }: { service: Service; set: (patch: Partial<Service>) => void; categories: string[] }) {
  const id = useId();
  const priced = s.priceFrom !== null;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label="Name" htmlFor={`${id}-name`} error={s.name.trim() ? null : "A name is needed."}>
          <Input id={`${id}-name`} value={s.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
        </FieldRow>
        <FieldRow label="Group" htmlFor={`${id}-cat`} help="Services are listed by group, like General or Orthodontics.">
          <Input id={`${id}-cat`} value={s.category} maxLength={40} list={`${id}-cats`} onChange={(e) => set({ category: e.target.value })} />
          <datalist id={`${id}-cats`}>
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </FieldRow>
      </div>
      <FieldRow label="What it involves" htmlFor={`${id}-sum`} help="A sentence or two, as you'd tell a patient.">
        <Textarea id={`${id}-sum`} rows={3} value={s.summary} maxLength={300} onChange={(e) => set({ summary: e.target.value })} />
      </FieldRow>
      <div className="grid gap-4 sm:grid-cols-3">
        <CountInput label="How long it takes" suffix="minutes" min={5} max={480} value={s.durationMin} onChange={(n) => set({ durationMin: n })} />
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-text">Show a price</p>
          <Switch checked={priced} onChange={(v) => set({ priceFrom: v ? (s.priceFrom ?? 0) : null })} aria-label="Show a starting price" />
          <p className="text-xs text-muted">{priced ? "Shown as the price it starts at." : "Shown as priced at the visit, after an assessment."}</p>
        </div>
        {priced && <MoneyInput label="Starts at" value={s.priceFrom} onChange={(v) => set({ priceFrom: v ?? 0 })} />}
      </div>
    </div>
  );
}

export function TeamTab({ data, onChange, disabled }: { data: SiteData; onChange: Change; disabled: boolean }) {
  const [openId, setOpenId] = useState<string | null>(data.people[0]?.id ?? null);
  const open = data.people.find((p) => p.id === openId) ?? null;
  const index = open ? data.people.indexOf(open) : -1;
  const set = (patch: Partial<Person>) => open && onChange({ ...data, people: data.people.map((p) => (p.id === open.id ? { ...p, ...patch } : p)) });
  const add = () => {
    const id = newDataId("person", data.people.map((p) => p.id));
    onChange({ ...data, people: [...data.people, blankPerson(id)] });
    setOpenId(id);
  };
  const remove = async () => {
    if (!open) return;
    const ok = await confirmAction({ title: `Delete ${open.name || "this person"}?`, message: "Their profile leaves the website, and patients can't choose them when booking. This happens when you save.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    const rest = data.people.filter((p) => p.id !== open.id);
    onChange({ ...data, people: rest });
    setOpenId(rest[Math.max(0, index - 1)]?.id ?? null);
  };
  return (
    <ListDetail
      items={data.people}
      openId={openId}
      onOpen={setOpenId}
      onAdd={add}
      addLabel="Add a person"
      emptyText="Nobody yet. Add the people your customers will see, with the days they're in."
      title={(p, i) => p.name.trim() || `Untitled person ${i + 1}`}
      meta={(p) => p.role || "No role yet"}
      thumb={(p) => (
        <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-line bg-surface-sunken">
          <Picture image={p.image} className="h-full w-full" decorative />
        </span>
      )}
      matches={(p, q) => `${p.name} ${p.role}`.toLowerCase().includes(q)}
      disabled={disabled}
    >
      {open ? (
        <ItemPanel heading={open.name.trim() || "Untitled person"} disabled={disabled} tools={<ItemTools index={index} count={data.people.length} name={open.name || "this person"} disabled={disabled} onMove={(by) => onChange({ ...data, people: moved(data.people, index, by) })} onDelete={() => void remove()} />}>
          <PersonFields key={open.id} person={open} set={set} services={data.services} />
        </ItemPanel>
      ) : (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">{data.people.length ? "Choose a person to change their profile." : "Add the first person."}</p>
      )}
    </ListDetail>
  );
}

function PersonFields({ person: p, set, services }: { person: Person; set: (patch: Partial<Person>) => void; services: Service[] }) {
  const id = useId();
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label="Name" htmlFor={`${id}-name`} error={p.name.trim() ? null : "A name is needed."}>
          <Input id={`${id}-name`} value={p.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
        </FieldRow>
        <FieldRow label="Role" htmlFor={`${id}-role`} help="Like Dentist, children's dentistry.">
          <Input id={`${id}-role`} value={p.role} maxLength={80} onChange={(e) => set({ role: e.target.value })} />
        </FieldRow>
      </div>
      <FieldRow label="About them" htmlFor={`${id}-bio`}>
        <Textarea id={`${id}-bio`} rows={4} value={p.bio} maxLength={600} onChange={(e) => set({ bio: e.target.value })} />
      </FieldRow>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label="Qualifications" htmlFor={`${id}-q`} help="Only what they hold, like BDS, MDS (Orthodontics).">
          <Input id={`${id}-q`} value={p.qualifications} maxLength={160} onChange={(e) => set({ qualifications: e.target.value })} />
        </FieldRow>
        <FieldRow label="Languages" htmlFor={`${id}-lang`} help="With commas between them.">
          <Input
            id={`${id}-lang`}
            defaultValue={p.languages.join(", ")}
            onChange={(e) =>
              set({
                languages: e.target.value
                  .split(",")
                  .map((l) => l.trim().slice(0, 30))
                  .filter(Boolean)
                  .slice(0, 6),
              })
            }
          />
        </FieldRow>
      </div>
      <PicturePicker label="Photo" value={p.image} path={`${p.id}.image`} onChange={(v) => set({ image: v })} help="A photo you have their permission to use, or leave it out." />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-text">Days they&apos;re in</legend>
        <div className="flex flex-wrap gap-2">
          {WEEK.map((d) => {
            const on = p.days.includes(d);
            return (
              <label key={d} className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${on ? "border-brand bg-brand-subtle text-brand" : "border-line text-text hover:bg-surface-sunken"}`}>
                <input type="checkbox" className="sr-only" checked={on} onChange={(e) => set({ days: e.target.checked ? [...p.days, d] : p.days.filter((x) => x !== d) })} />
                <span aria-hidden="true">{DAY_NAMES[d]!.slice(0, 3)}</span>
                <span className="sr-only">{DAY_NAMES[d]}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {services.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-text">What they do</legend>
          <p className="text-xs text-muted">The services patients can book with them.</p>
          <div className="grid gap-x-5 gap-y-1.5 sm:grid-cols-2">
            {services.map((s) => (
              <label key={s.id} className="inline-flex min-h-8 items-center gap-2 text-sm text-text">
                <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={p.services.includes(s.id)} onChange={(e) => set({ services: e.target.checked ? [...p.services, s.id].slice(0, 40) : p.services.filter((x) => x !== s.id) })} />
                {s.name || "Untitled service"}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
