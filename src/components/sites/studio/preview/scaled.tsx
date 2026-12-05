"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * A website drawn at a real screen's width (`width`, e.g. 1280) and shrunk to fit the box it is in, so a thumbnail
 * shows the desktop layout rather than a squeezed one. Only the top `height` pixels show. Not interactive (`inert`):
 * it is a picture of the site, and the real preview is a click away.
 */
export function ScaledSite({ width, height, label, children, className = "" }: { width: number; height: number; label: string; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setScale(el.clientWidth / width);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  return (
    <div ref={box} role="img" aria-label={label} className={`relative w-full overflow-hidden ${className}`} style={{ height: scale ? height * scale : undefined, aspectRatio: scale ? undefined : `${width} / ${height}` }}>
      <div inert className="pointer-events-none absolute left-0 top-0 origin-top-left select-none" style={{ width, height, transform: `scale(${scale || 0.0001})` }} aria-hidden="true">
        {children}
      </div>
    </div>
  );
}
