"use server";

import { cookies } from "next/headers";
import { requireUser } from "@/lib/session";

/**
 * Projects' Board, List or Timeline, remembered (owner, 29 Nov 2026 — Projects › Board): a cookie a year long, as the other
 * lists' layouts are (src/actions/view-mode.ts), read on the server so the page opens in it on the first paint.
 */

export type ProjectsView = "board" | "list" | "timeline";
const VIEWS: ProjectsView[] = ["board", "list", "timeline"];
const COOKIE = "deskzo-projects-view";

export async function getProjectsView(): Promise<ProjectsView> {
  await requireUser();
  const kept = (await cookies()).get(COOKIE)?.value as ProjectsView | undefined;
  return kept && VIEWS.includes(kept) ? kept : "board";
}

export async function setProjectsView(view: ProjectsView): Promise<void> {
  await requireUser();
  (await cookies()).set(COOKIE, VIEWS.includes(view) ? view : "board", { maxAge: 60 * 60 * 24 * 365, path: "/", sameSite: "lax", httpOnly: true });
}
