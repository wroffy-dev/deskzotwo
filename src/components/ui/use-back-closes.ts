"use client";

import { useEffect, useRef } from "react";

/**
 * Back closes it (owner, 4 Dec 2026 — "proper back ka button ho"): an overlay that fills a phone's screen — the chat's
 * file viewer, its message menu — adds a step to the history when it opens, so going back, by the browser's button or
 * Android's in the installed app, closes the overlay instead of leaving the page under it.
 *
 * Returns the overlay's own close: it goes back that step, which closes it the same way. Mount it with the overlay
 * and only while it is open.
 */
export function useBackCloses(onClose: () => void): () => void {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    // Once, even where an effect runs twice (React's strict mode, in development).
    if (!ours()) window.history.pushState({ deskzoOverlay: true }, "");
    const onPop = () => closeRef.current();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return () => {
    if (ours()) window.history.back();
    else closeRef.current();
  };
}

function ours(): boolean {
  return (window.history.state as { deskzoOverlay?: boolean } | null)?.deskzoOverlay === true;
}
