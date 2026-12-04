"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, LoaderCircle, ZoomIn, ZoomOut } from "lucide-react";
import { useModalA11y } from "@/components/ui/use-modal-a11y";
import { useBackCloses } from "@/components/ui/use-back-closes";
import { LAYER_MODAL } from "@/components/ui/layers";
import { fileSizeLabel, isPicture } from "@/lib/chat/rules";
import type { ChatAttachmentView } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

/**
 * A file from a chat, opened over the chat itself as WhatsApp does (owner, 4 Dec 2026): never a new tab or window, on
 * the website and in the installed app alike. Pictures fill the screen, one after another with the arrows or a swipe,
 * and a tap zooms in; a PDF shows its pages; a text file its text. The browser's back button — Android's back in the
 * installed app — closes it, as do the arrow at the top left and Escape.
 *
 * A PDF is the browser's own viewer where it has one (desktops); where it hasn't — Chrome on a phone, which can't
 * show a PDF inside a page — its pages are drawn here, with pdf.js. Only what /api/chat/files serves inline comes
 * here (src/lib/chat/rules.ts, opensInBrowser); anything else is downloaded as before.
 */

const fileUrl = (id: string) => `/api/chat/files/${id}`;

export function FileViewer({ files, start, viewOnly, onClose }: { files: ChatAttachmentView[]; start: number; viewOnly: boolean; onClose: () => void }) {
  const [at, setAt] = useState(start);
  const [zoomed, setZoomed] = useState(false);
  const file = files[at] ?? files[0]!;
  const pictures = files.length > 1;

  // Back — the browser's, Android's, or the arrow here — closes it (src/components/ui/use-back-closes.ts).
  const close = useBackCloses(onClose);

  const { titleId, containerRef } = useModalA11y(true, close);

  const go = (step: number) => {
    setZoomed(false);
    setAt((i) => (i + step + files.length) % files.length);
  };
  useEffect(() => {
    if (!pictures) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- go only reads the count, which is fixed while open
  }, [pictures]);

  // A swipe across a picture goes to the next or the one before.
  const swipe = useRef<{ x: number; y: number } | null>(null);

  const picture = isPicture(file.mimeType);

  return createPortal(
    <div ref={containerRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`fixed inset-0 ${LAYER_MODAL} flex animate-fade-in flex-col bg-[#0b141a] text-white`}>
      <div className="flex shrink-0 items-center gap-2 px-2 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-3">
        <button type="button" onClick={close} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10" aria-label="Back to the chat" title="Back (Esc)">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p id={titleId} className="truncate text-sm font-medium">
            {file.fileName}
          </p>
          <p className="text-xs text-white/60">
            {fileSizeLabel(file.size)}
            {pictures && ` · ${at + 1} of ${files.length}`}
          </p>
        </div>
        {picture && (
          <button type="button" onClick={() => setZoomed((z) => !z)} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10" aria-label={zoomed ? "Zoom out" : "Zoom in"} title={zoomed ? "Zoom out" : "Zoom in"}>
            {zoomed ? <ZoomOut className="h-5 w-5" /> : <ZoomIn className="h-5 w-5" />}
          </button>
        )}
        {!viewOnly && (
          <a href={`${fileUrl(file.id)}?download=1`} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10" aria-label={`Download ${file.fileName}`} title="Download">
            <Download className="h-5 w-5" />
          </a>
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        {picture ? (
          <div
            className={cn("absolute inset-0", zoomed ? "overflow-auto" : "grid place-items-center overflow-hidden p-2 sm:p-6")}
            onClick={(e) => e.target === e.currentTarget && close()}
            onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
            onPointerUp={(e) => {
              const from = swipe.current;
              swipe.current = null;
              if (!from || zoomed || !pictures) return;
              const dx = e.clientX - from.x;
              if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.clientY - from.y) * 1.5) go(dx < 0 ? 1 : -1);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a private file behind a session check, not an optimisable asset */}
            <img
              key={file.id}
              src={fileUrl(file.id)}
              alt={file.fileName}
              draggable={false}
              onClick={() => setZoomed((z) => !z)}
              className={cn("select-none", zoomed ? "max-w-none cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in object-contain")}
            />
          </div>
        ) : file.mimeType === "application/pdf" ? (
          <PdfView key={file.id} file={file} />
        ) : (
          <TextView key={file.id} file={file} />
        )}

        {pictures && (
          <>
            <button type="button" onClick={() => go(-1)} className="absolute left-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-black/40 hover:bg-black/60 sm:grid" aria-label="Previous picture">
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button type="button" onClick={() => go(1)} className="absolute right-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-black/40 hover:bg-black/60 sm:grid" aria-label="Next picture">
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}
      </div>

      {pictures && (
        <div className="flex shrink-0 justify-center gap-1.5 overflow-x-auto px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {files.map((f, i) => (
            <button
              key={f.id}
              type="button"
              onClick={() => (setZoomed(false), setAt(i))}
              className={cn("h-12 w-12 shrink-0 overflow-hidden rounded-md border-2", i === at ? "border-white" : "border-transparent opacity-60 hover:opacity-100")}
              aria-label={`Picture ${i + 1}`}
              aria-current={i === at}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
              <img src={fileUrl(f.id)} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}

/** The browser's own PDF viewer where it has one; the pages drawn here where it hasn't. */
function PdfView({ file }: { file: ChatAttachmentView }) {
  const [own] = useState(() => typeof navigator !== "undefined" && navigator.pdfViewerEnabled === true);
  if (own) return <iframe src={fileUrl(file.id)} title={file.fileName} className="absolute inset-0 h-full w-full border-0 bg-white" />;
  return <PdfPages file={file} />;
}

/** A long PDF shows its first pages here; past them, it's downloaded. */
const MAX_PAGES = 60;

function PdfPages({ file }: { file: ChatAttachmentView }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ pages: number; shown: number } | "loading" | "failed">("loading");

  useEffect(() => {
    let stopped = false;
    let destroy: (() => unknown) | null = null;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      if (!pdfjs.GlobalWorkerOptions.workerPort) {
        pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
      }
      const task = pdfjs.getDocument({ url: fileUrl(file.id) });
      destroy = () => task.destroy();
      const doc = await task.promise;
      if (stopped) return;
      const shown = Math.min(doc.numPages, MAX_PAGES);
      setState({ pages: doc.numPages, shown });
      for (let n = 1; n <= shown && !stopped; n++) {
        const page = await doc.getPage(n);
        const host = box.current;
        if (!host || stopped) return;
        const width = Math.min(host.clientWidth - 16, 900);
        const scale = width / page.getViewport({ scale: 1 }).width;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: scale * ratio });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
        canvas.className = "mx-auto mb-3 block bg-white shadow-lg";
        canvas.setAttribute("aria-label", `Page ${n}`);
        host.querySelector("[data-pages]")?.appendChild(canvas);
        await page.render({ canvas, viewport }).promise;
      }
    })().catch(() => !stopped && setState("failed"));
    return () => {
      stopped = true;
      void destroy?.();
    };
  }, [file.id]);

  return (
    <div ref={box} className="absolute inset-0 overflow-auto bg-[#1f2c33] px-2 py-3">
      <div data-pages />
      {state === "loading" && (
        <div className="grid h-full place-items-center">
          <LoaderCircle className="h-7 w-7 animate-spin text-white/70" aria-label="Opening" />
        </div>
      )}
      {state === "failed" && <p className="mt-16 text-center text-sm text-white/70">This PDF couldn&apos;t be shown here.</p>}
      {typeof state === "object" && state.pages > state.shown && (
        <p className="pb-4 text-center text-xs text-white/60">
          The first {state.shown} of {state.pages} pages. Download it for the rest.
        </p>
      )}
    </div>
  );
}

function TextView({ file }: { file: ChatAttachmentView }) {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stopped = false;
    fetch(fileUrl(file.id))
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => !stopped && setText(t))
      .catch(() => !stopped && setFailed(true));
    return () => {
      stopped = true;
    };
  }, [file.id]);
  return (
    <div className="absolute inset-0 overflow-auto p-2 sm:p-6">
      {failed ? (
        <p className="mt-16 text-center text-sm text-white/70">This file couldn&apos;t be shown here.</p>
      ) : text === null ? (
        <div className="grid h-full place-items-center">
          <LoaderCircle className="h-7 w-7 animate-spin text-white/70" aria-label="Opening" />
        </div>
      ) : (
        <pre className="mx-auto max-w-4xl whitespace-pre-wrap break-words rounded-lg bg-white p-4 font-mono text-[13px] text-slate-900">{text}</pre>
      )}
    </div>
  );
}
