"use client";

import { Component, type ReactNode } from "react";

type Props = { name: string; children: ReactNode };

/**
 * Around an integration's panel on a page that isn't the integration's own (owner, 4 Dec 2026 — "if any issue with one
 * plugin it should have no effect on workspace"): if the panel breaks, one quiet line takes its place and the rest of
 * the page — the company, the lead — carries on.
 */
export class IntegrationBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(`${this.props.name}'s panel failed`, error);
  }
  render() {
    if (this.state.failed) {
      return <p className="rounded-lg border border-dashed border-line-strong px-4 py-3 text-sm text-muted">{this.props.name} couldn&apos;t be shown just now. The rest of this page isn&apos;t affected.</p>;
    }
    return this.props.children;
  }
}
