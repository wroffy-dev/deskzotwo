import Link from "next/link";
import { CompanyLink } from "@/components/companies/company-link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { getProject, projectFormOptions } from "@/actions/project";
import { listCredentials } from "@/actions/project-credential";
import { hasEffectivePermission } from "@/actions/permission";
import { requireUser } from "@/lib/session";
import {
  daysLate,
  isClosed,
  milestoneProgress,
  projectHealthLabels,
  projectHealthTone,
  projectStatusLabels,
  projectStatusTone,
} from "@/lib/projects/status";
import { Badge, Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AvatarStack } from "@/components/ui/avatar";
import { TabNav } from "@/components/ui/tab-nav";
import { ProjectPlan } from "@/components/projects/project-plan";
import { ProjectPeople } from "@/components/projects/project-people";
import { ProjectLog } from "@/components/projects/project-log";
import { ProjectFiles } from "@/components/projects/project-files";
import { ProjectVault } from "@/components/projects/project-vault";
import { ProjectRequirements } from "@/components/projects/project-requirements";
import { projectQuestionnaires } from "@/actions/project-questionnaire";
import { projectPortalState } from "@/actions/project-portal";
import { ProjectPortalTab } from "@/components/projects/project-portal-tab";
import { waitingOnCustomer } from "@/lib/projects/portal";
import { formatCurrency } from "@/lib/utils";
import { shortMoney } from "@/lib/collections/chase";
import { formatCalendarDay } from "@/lib/time/zone";
import { companyPath } from "@/lib/record-links";

/**
 * One project.
 *
 * `getProject` returns null both for a project that doesn't exist and for one this person isn't on,
 * and both land on `notFound`. Deliberately the same answer: a distinct "you don't have access to
 * this" confirms that PRJ-2026-0041 exists and belongs to somebody, which is exactly the fact a
 * stakeholders-only rule is keeping.
 */
export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  if (!(await isModuleEnabled("projects"))) return <ModuleDisabledNotice moduleKey="projects" />;

  const [{ id }, { tab }, user] = await Promise.all([params, searchParams, requireUser()]);
  const project = await getProject(id);
  if (!project) notFound();

  const [canManage, canUseCredentials, options, salesDocuments, canIssue] = await Promise.all([
    hasEffectivePermission(user.id, "projects.manage"),
    hasEffectivePermission(user.id, "projects.credentials"),
    projectFormOptions(project.companyId),
    // "Raise invoice" writes a Sales Documents invoice: offered only where that module is available
    // to this person, and they may raise invoices.
    isModuleEnabled("sales_documents"),
    hasEffectivePermission(user.id, "docs.createInvoice"),
  ]);

  // Fetched only when they hold the key, and only for the tab that shows them.
  const credentials = canUseCredentials && tab === "credentials" ? await listCredentials(id) : null;

  // One clock read for the whole render, taken before any JSX. Two reads, or one inside the
  // tree, would let "overdue" and "days late" disagree on a slow render.
  const now = new Date();

  const progress = milestoneProgress(
    project.milestones.map((m) => ({ completedAt: m.completedAt ? new Date(m.completedAt) : null })),
  );
  const late = daysLate(
    {
      targetEndDate: project.targetEndDate ? new Date(project.targetEndDate) : null,
      actualEndDate: project.actualEndDate ? new Date(project.actualEndDate) : null,
      status: project.status,
    },
    now,
  );

  const tabs = [
    { key: "plan", label: "Plan & billing" },
    // The customer's answers to the project type's questionnaire (owner, 16 Nov 2026).
    { key: "requirements", label: "Requirements" },
    // What the customer sees of it on the portal (owner, 16 Nov 2026 — projects phase 2).
    { key: "portal", label: "Customer portal" },
    { key: "people", label: `People (${project.stakeholders.length})` },
    { key: "log", label: `Risks & updates${project.risks.length > 0 ? ` (${project.risks.length})` : ""}` },
    { key: "documents", label: `Documents (${project.documents.length})` },
    // Offered only to people who could actually use it — a tab that always refuses is a tab that
    // teaches people the app is broken.
    ...(canUseCredentials ? [{ key: "credentials", label: "Credentials" }] : []),
  ];
  const active = tabs.some((t) => t.key === tab) ? tab! : tabs[0]!.key;
  const requirements = active === "requirements" ? await projectQuestionnaires(project.id) : null;
  const portal = active === "portal" ? await projectPortalState(project.id) : null;
  // An approval asked for, or a to do of theirs, open on the portal (owner, 16 Nov 2026 — projects phase 3).
  const waitingOn = await waitingOnCustomer(project.id);

  return (
    <div className="animate-fade-rise">
      {/* On a phone (owner, 29 Nov 2026), Edit sits beside Back rather than under the title. */}
      <div className="flex items-center justify-between gap-3">
        <Link href="/projects" className="text-sm text-muted hover:text-text">
          ← Projects
        </Link>
        {canManage && (
          <Link href={`/projects/${project.id}/edit`} className="md:hidden">
            <Button variant="secondary" size="sm">
              <Pencil className="mr-1.5 h-3.5 w-3.5" />
              Edit
            </Button>
          </Link>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-subtle">{project.code}</span>
            <h1 className="text-xl font-semibold text-text">{project.name}</h1>
            <Badge tone={projectStatusTone[project.status]}>{projectStatusLabels[project.status]}</Badge>
            {!isClosed(project.status) && (
              <Badge tone={projectHealthTone[project.health]}>{projectHealthLabels[project.health]}</Badge>
            )}
            {waitingOn > 0 && (
              <Link href={`/projects/${project.id}?tab=portal`}>
                <Badge tone="amber">Waiting on customer{waitingOn > 1 ? ` (${waitingOn})` : ""}</Badge>
              </Link>
            )}
          </div>
          <p className="mt-1 text-sm text-muted">
            <CompanyLink href={companyPath(project.company.companySeq)} className="hover:underline">
              {project.company.name}
            </CompanyLink>
            {project.type && ` · ${project.type.name}`}
            {project.manager && ` · ${project.manager.name}`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/* The team's faces (owner, 29 Nov 2026 — "show people on it faces somewhere"): our people first, then the
              customer's, each named on hover; a click opens People. */}
          {project.stakeholders.length > 0 && (
            <Link href={`/projects/${project.id}?tab=people`} className="flex items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-surface-sunken" title="People on this project">
              <AvatarStack
                size="sm"
                max={6}
                users={[
                  ...project.stakeholders.flatMap((s) => (s.user ? [{ id: s.user.id, name: s.user.name, photoUpdatedAt: s.user.photoUpdatedAt ?? null }] : [])),
                  ...project.stakeholders.flatMap((s) => (s.contact ? [{ id: s.contact.id, name: s.contact.name }] : [])),
                ]}
              />
              <span className="text-xs text-muted">{project.stakeholders.length} on it</span>
            </Link>
          )}
          {canManage && (
            <Link href={`/projects/${project.id}/edit`} className="max-md:hidden">
              <Button variant="secondary">
                <Pencil className="mr-1.5 h-3.5 w-3.5" />
                Edit
              </Button>
            </Link>
          )}
        </div>
      </div>

      {project.description && (
        <p className="mt-3 max-w-3xl whitespace-pre-wrap text-sm text-muted">{project.description}</p>
      )}

      {/* On a phone the four sit in one row, short, with the progress as a bar under them. */}
      <div className="mt-4 grid grid-cols-2 gap-3 @2xl:grid-cols-4 max-md:grid-cols-4 max-md:gap-1.5">
        {/* Typed days, held at UTC midnight (src/actions/project.ts): the days themselves. */}
        <Stat label="Starts" value={formatCalendarDay(project.startDate)} short={noYear(formatCalendarDay(project.startDate))} />
        <Stat
          label="Promised by"
          phoneLabel="Due"
          value={formatCalendarDay(project.targetEndDate)}
          short={noYear(formatCalendarDay(project.targetEndDate))}
          hint={late !== null ? `${late} days late` : undefined}
        />
        <Stat
          label="Progress"
          value={progress.percent === null ? "No plan" : `${progress.percent}%`}
          hint={progress.percent === null ? undefined : `${progress.done} of ${progress.total}`}
        />
        <Stat label="Value" value={project.value != null ? formatCurrency(Number(project.value)) : "—"} short={project.value != null ? shortMoney(Number(project.value)) : "—"} />
      </div>
      {progress.percent !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-sunken md:hidden" aria-hidden>
          <div className="h-full rounded-full bg-brand" style={{ width: `${progress.percent}%` }} />
        </div>
      )}

      <div className="mt-5">
        <TabNav tabs={tabs} activeKey={active} basePath={`/projects/${project.id}`} />
      </div>

      <div className="mt-5">
        {active === "plan" && (
          <ProjectPlan
            projectId={project.id}
            milestones={project.milestones}
            billing={project.billingMilestones}
            hasType={!!project.typeId}
            canManage={canManage}
            canRaiseInvoice={canManage && salesDocuments && canIssue}
            now={now.getTime()}
          />
        )}
        {active === "people" && (
          <ProjectPeople
            projectId={project.id}
            stakeholders={project.stakeholders}
            users={options.users}
            contacts={options.contacts}
            canManage={canManage}
          />
        )}
        {active === "log" && (
          <ProjectLog
            projectId={project.id}
            risks={project.risks}
            updates={project.updates}
            users={options.users}
            currentHealth={project.health}
            canManage={canManage}
          />
        )}
        {active === "requirements" && requirements && <ProjectRequirements data={requirements} />}
        {active === "portal" && portal && <ProjectPortalTab projectId={project.id} state={portal} />}
        {active === "documents" && (
          <ProjectFiles projectId={project.id} documents={project.documents} canManage={canManage} />
        )}
        {active === "credentials" &&
          (credentials?.ok ? (
            <ProjectVault projectId={project.id} credentials={credentials.data} canManage={canManage} />
          ) : (
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted">
                {credentials?.ok === false ? credentials.error : "Credentials aren't available."}
              </CardContent>
            </Card>
          ))}
      </div>
    </div>
  );
}

/** "9 Nov 2026" becomes "9 Nov", for the narrow tiles on a phone. */
const noYear = (day: string) => day.replace(/ \d{4}$/, "");

function Stat({ label, value, hint, short, phoneLabel }: { label: string; value: string; hint?: string; /** What a phone shows, narrower. */ short?: string; phoneLabel?: string }) {
  return (
    <Card>
      <CardContent className="py-3 max-md:px-1.5 max-md:py-2 max-md:text-center">
        <div className="text-xs uppercase tracking-wide text-subtle max-md:text-[10px]">
          <span className="md:hidden">{phoneLabel ?? label}</span>
          <span className="max-md:hidden">{label}</span>
        </div>
        <div className="mt-0.5 text-sm font-medium text-text max-md:truncate max-md:text-xs">
          <span className="md:hidden">{short ?? value}</span>
          <span className="max-md:hidden">{value}</span>
        </div>
        {hint && <div className="text-xs text-danger max-md:truncate max-md:text-[10px]">{hint}</div>}
      </CardContent>
    </Card>
  );
}
