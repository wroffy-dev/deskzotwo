import { z } from "zod";
import { db } from "@/lib/db";
import { leadStages } from "@/lib/pipeline/server";
import { ACTIONS, actorRefusal } from "@/lib/automate/registry";
import { TRIGGERS, triggerPaths } from "@/lib/automate/triggers";
import { LIVE_IN_TEST } from "@/lib/automate/engine";
import { FIELD_HINTS, humanize, type FieldKind, type RecordKind } from "@/lib/automate/field-hints";
import type { ActionRisk } from "@/lib/automate/action-types";
import { connectorLevelOf, connectorRefusal } from "@/lib/automate/limits";
import { limitsHere } from "@/lib/automate/usage";
import { getModuleDefinition } from "@/lib/modules";
import { moduleAvailableForTenant } from "@/lib/modules-access";

/**
 * Everything the builder offers (Deskzo Automate, Phase 3), as plain data for the browser: the
 * triggers with every field they carry, the actions with their fields — generated from each action's
 * own input schema, so the form and the check that runs it never disagree — whether the workflow's
 * owner may use each one now — and whether the workspace's plan has it (its connectors, Phase 7) — and
 * the people, pipelines and stages to choose from.
 */

export type FieldSpec = {
  name: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  default?: unknown;
  hint?: string;
  record?: RecordKind;
  options?: { value: string; label: string }[];
  special?: { value: string; label: string }[];
  showWhen?: Record<string, string[]>;
  provider?: string;
  min?: number;
  max?: number;
};

export type ActionSpec = { key: string; label: string; description: string; module: string; risk: ActionRisk; available: boolean; why: string | null; fields: FieldSpec[]; outputs: string[]; liveInTest: boolean };
/**
 * `offered: false` — its module waits to be installed and isn't (src/lib/automate/triggers.ts `module`): kept in the
 * catalogue so a workflow already using it still reads its fields, left out of the pickers for anything new.
 */
export type TriggerSpec = { type: string; label: string; group: string; event: boolean; paths: { ref: string; label: string }[]; offered?: false };
export type Catalog = {
  triggers: TriggerSpec[];
  actions: ActionSpec[];
  people: { id: string; name: string }[];
  pipelines: { id: string; name: string; stages: { id: string; label: string }[] }[];
  /** Outside apps the owner may use: their own, and those shared with the workspace. */
  connections: { id: string; name: string; provider: string }[];
  /** The workspace's roles, for an approval anybody with a role may decide. */
  roles: { key: string; name: string }[];
  /** Saved email templates (Marketing › Templates), for an email step to send one. */
  emailTemplates: { id: string; name: string }[];
  /** The item master's categories, brands and product families, by name — what a rule on them picks from. */
  products: { categories: string[]; brands: string[]; families: { name: string; brand: string }[] };
};

const GROUPS: Record<string, string> = { schedule: "Time", manual: "Time", webhook: "Outside apps", lead: "Leads", ticket: "Tickets", document: "Money", invoice: "Money", payment: "Money", order: "Orders", renewal: "Orders", form: "Forms and bookings", booking: "Forms and bookings", task: "Tasks", person: "People", website: "Leads", smartlist: "Smart Lists" };

type JsonProp = { type?: string; enum?: string[]; default?: unknown; minimum?: number; maximum?: number; maxLength?: number; format?: string; items?: JsonProp };

/**
 * The triggers whose module waits to be installed from Settings › Marketplace (`offUntilInstalled`) and isn't — or is
 * switched on but no longer in the plan (a paid add-on given up), which leaves it as unusable as never installed.
 */
export async function triggersWaitingToInstall(): Promise<Set<string>> {
  const out = new Set<string>();
  for (const t of TRIGGERS) {
    if (t.module && getModuleDefinition(t.module)?.offUntilInstalled && !(await moduleAvailableForTenant(t.module))) out.add(t.type);
  }
  return out;
}

/** An action's fields, from its input schema and the builder's hints. */
export function fieldsOf(key: string, input: z.ZodType): FieldSpec[] {
  const schema = z.toJSONSchema(input, { io: "input", unrepresentable: "any" }) as { properties?: Record<string, JsonProp>; required?: string[] };
  const hints = FIELD_HINTS[key] ?? {};
  return Object.entries(schema.properties ?? {}).map(([name, prop]) => {
    const hint = hints[name] ?? {};
    const kind: FieldKind =
      hint.kind ??
      (prop.enum
        ? "enum"
        : prop.type === "boolean"
          ? "boolean"
          : prop.type === "integer" || prop.type === "number"
            ? "number"
            : prop.type === "array"
              ? "list"
              : prop.type === "object"
                ? "json"
                : prop.format === "date-time"
                  ? "datetime"
                  : (prop.maxLength ?? 0) > 400
                    ? "longText"
                    : "text");
    return {
      name,
      label: hint.label ?? humanize(name),
      kind,
      required: (schema.required ?? []).includes(name) && prop.default === undefined,
      ...(prop.default !== undefined ? { default: prop.default } : {}),
      ...(hint.hint ? { hint: hint.hint } : {}),
      ...(hint.record ? { record: hint.record } : {}),
      ...(prop.enum ? { options: prop.enum.map((value) => ({ value, label: hint.options?.[value] ?? humanize(value) })) } : {}),
      ...(hint.special ? { special: hint.special } : {}),
      ...(hint.showWhen ? { showWhen: hint.showWhen } : {}),
      ...(hint.provider ? { provider: hint.provider } : {}),
      ...(prop.minimum !== undefined ? { min: prop.minimum } : {}),
      ...(prop.maximum !== undefined ? { max: prop.maximum } : {}),
    };
  });
}

/** The builder's catalogue, for a workflow owned by `ownerId` (whose access decides what is available). */
export async function builderCatalog(ownerId: string): Promise<Catalog> {
  const [people, pipeline, connections, roles, emailTemplates, categories, brands, families] = await Promise.all([
    db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    leadStages().catch(() => null),
    db.automationConnection.findMany({ where: { OR: [{ ownerUserId: ownerId }, { sharedWithWorkspace: true }] }, orderBy: { name: "asc" }, select: { id: true, name: true, provider: true } }).catch(() => []),
    db.role.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { key: true, name: true } }),
    db.marketingTemplate.findMany({ where: { channel: "EMAIL", active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }).catch(() => []),
    db.itemCategory.findMany({ orderBy: { name: "asc" }, select: { name: true } }).catch(() => []),
    db.brand.findMany({ orderBy: { name: "asc" }, select: { name: true } }).catch(() => []),
    db.productFamily.findMany({ orderBy: [{ brand: { name: "asc" } }, { name: "asc" }], select: { name: true, brand: { select: { name: true } } } }).catch(() => []),
  ]);
  const limits = await limitsHere();
  const waiting = await triggersWaitingToInstall();
  const actions: ActionSpec[] = [];
  for (const action of ACTIONS) {
    // The least the action needs: a webhook call to an address is level 0 whatever a saved connection would need.
    const refusal = connectorRefusal(connectorLevelOf(action.key, {}), limits) ?? (await actorRefusal(ownerId, action as never));
    actions.push({
      key: action.key,
      label: action.label,
      description: action.description,
      module: action.module,
      risk: action.risk,
      available: !refusal,
      why: refusal,
      fields: fieldsOf(action.key, action.input as z.ZodType),
      outputs: [...(action.outputs ?? [])],
      liveInTest: action.risk === "read" || LIVE_IN_TEST.has(action.key),
    });
  }
  return {
    triggers: TRIGGERS.map((t) => ({
      type: t.type,
      label: t.label,
      group: GROUPS[t.type.split(".")[0]!] ?? "Other",
      event: t.event,
      paths: triggerPaths(t.type),
      ...(waiting.has(t.type) ? { offered: false as const } : {}),
    })),
    actions,
    people,
    connections,
    roles,
    emailTemplates,
    products: { categories: categories.map((c) => c.name), brands: brands.map((b) => b.name), families: families.map((f) => ({ name: f.name, brand: f.brand.name })) },
    pipelines: pipeline
      ? pipeline.pipelines.filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name, stages: pipeline.stages.filter((s) => s.pipelineId === p.id && !s.archived).map((s) => ({ id: s.id, label: s.label })) }))
      : [],
  };
}
