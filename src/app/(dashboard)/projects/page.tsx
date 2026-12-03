import Link from "next/link";
import { ListFilter, Plus } from "lucide-react";
import type { ProjectHealth, ProjectStatus } from "@prisma/client";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { listProjectCards, listProjectTimeline } from "@/actions/project";
import { listProjectTypes } from "@/actions/project-document";
import { getProjectsView } from "@/actions/projects-view";
import { ProjectBoard, ProjectList } from "@/components/projects/project-board";
import { ProjectTimeline } from "@/components/projects/project-timeline";
import { ProjectsViewSwitch } from "@/components/projects/projects-view-switch";
import { workspaceClock } from "@/lib/time/workspace";
import { hasEffectivePermission } from "@/actions/permission";
import { requireUser } from "@/lib/session";
import { projectHealthLabels, projectStatusLabels } from "@/lib/projects/status";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ClearFilters, ToolbarSearch } from "@/components/ui/filter-toolbar";
import { ListHeader } from "@/components/ui/list-header";
import { SelectParamFilter } from "@/components/ui/select-param-filter";

/**
 * Every project this person is on.
 *
 * "Is on" rather than "can see" — the list composes the same stakeholders-only filter as the detail
 * page. A list that quietly shows one more row than the detail page will open is the leak that
 * nobody screenshots and everybody notices.
 */
export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; health?: string; view?: string; manager?: string; type?: string; mine?: string }>;
}) {
  if (!(await isModuleEnabled("projects"))) return <ModuleDisabledNotice moduleKey="projects" />;

  const params = await searchParams;
  const user = await requireUser();
  // Board or List (owner, 29 Nov 2026): the address says, else the one used last.
  const view = params.view === "list" || params.view === "board" || params.view === "timeline" ? params.view : await getProjectsView();
  const shared = {
    q: params.q,
    health: (params.health as ProjectHealth) || undefined,
    managerId: params.manager || undefined,
    typeId: params.type || undefined,
    mineOnly: params.mine === "1",
  };
  const [projects, board, timeline, canManage, types, clock] = await Promise.all([
    // The list shows what a card does (owner, 29 Nov 2026), so it reads the cards too.
    view === "list" ? listProjectCards({ ...shared, status: (params.status as ProjectStatus) || undefined }).then((r) => r.cards) : Promise.resolve([]),
    view === "board" ? listProjectCards(shared) : Promise.resolve(null),
    view === "timeline" ? listProjectTimeline(shared) : Promise.resolve(null),
    hasEffectivePermission(user.id, "projects.manage"),
    listProjectTypes(),
    workspaceClock(),
  ]);
  // Managers to filter by: those of the projects shown, and whoever is picked.
  const managerRows = view === "board" ? (board?.cards ?? []).map((c) => c.manager) : view === "timeline" ? (timeline ?? []).map((p) => p.manager) : projects.map((p) => p.manager);
  const managers = [...new Map(managerRows.filter((m): m is { id: string; name: string } => !!m).map((m) => [m.id, m])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const live = (board?.cards ?? []).filter((c) => c.status !== "COMPLETED" && c.status !== "CANCELLED").length;


  return (
    <div className="animate-fade-rise">
      <ListHeader
        title="Projects"
        subtitle={view === "board" ? `${live} live · delivered work, visible to the people on it` : "Delivered work, visible to the people on it."}
        search={<ToolbarSearch paramName="q" placeholder="Search" label="Search projects, customers or references" />}
        filters={
          <>
            {view === "list" && (
              <SelectParamFilter
                variant="pill"
                icon={<ListFilter />}
                paramName="status"
                label="Status"
                allLabel="Any status"
                options={Object.entries(projectStatusLabels).map(([value, label]) => ({ value, label }))}
              />
            )}
            <SelectParamFilter
              variant="pill"
              icon={<ListFilter />}
              paramName="health"
              label="Health"
              allLabel="Any health"
              options={Object.entries(projectHealthLabels).map(([value, label]) => ({ value, label }))}
            />
            <SelectParamFilter variant="pill" icon={<ListFilter />} paramName="manager" label="Manager" allLabel="Any manager" options={managers.map((m) => ({ value: m.id, label: m.name }))} />
            {types.length > 0 && <SelectParamFilter variant="pill" icon={<ListFilter />} paramName="type" label="Type" allLabel="Any type" options={types.map((t) => ({ value: t.id, label: t.name }))} />}
            <SelectParamFilter variant="pill" icon={<ListFilter />} paramName="mine" label="Whose" allLabel="All I can see" options={[{ value: "1", label: "Mine" }]} />
            <ClearFilters params={["q", "status", "health", "manager", "type", "mine"]} />
          </>
        }
        actions={
          <>
            <ProjectsViewSwitch view={view} />
            {canManage && (
              <Link href="/projects/new">
                <Button size="sm">
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  New project
                </Button>
              </Link>
            )}
          </>
        }
      />

      {view === "board" && board ? (
        <div className="mt-5">
          <ProjectBoard cards={board.cards} today={clock.today()} canManage={board.canManage} />
        </div>
      ) : view === "timeline" && timeline ? (
        <div className="mt-5">
          <ProjectTimeline projects={timeline} today={clock.today()} />
        </div>
      ) : projects.length === 0 ? (
        <Card className="mt-5">
          <CardContent className="py-10 text-center text-sm text-muted">
            Nothing here. Either there are no projects yet, or you haven&apos;t been added to any —
            projects are visible to their stakeholders.
          </CardContent>
        </Card>
      ) : (
        <div className="mt-5">
          <ProjectList cards={projects} today={clock.today()} />
        </div>
      )}
    </div>
  );
}
