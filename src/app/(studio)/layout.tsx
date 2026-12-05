import type { Metadata } from "next";

/**
 * A bare shell for the website studio (/site/editor and the private draft preview): no sidebar and no app header,
 * because the editor fills the window, as a website builder does. Signing in, the module and permissions are the
 * pages' own checks (src/actions/site-studio.ts).
 */

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-bg">{children}</div>;
}
