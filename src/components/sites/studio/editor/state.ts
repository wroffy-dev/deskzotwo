import type { Device, SiteDoc } from "@/lib/sites/studio/schema";

/**
 * The editor's working copy of the site and its undo history. Every change, a click in a panel or an applied AI edit,
 * goes through `change`, so undo walks back through all of them alike.
 *
 * Typing is one step, not one per letter: a change to the same field within a second of the last joins it (`key`).
 */

export const UNDO_STEPS = 100;
const JOIN_MS = 1000;

export type Selection = {
  /** The section selected on the canvas or in the layers, or null for the site itself. */
  section: string | null;
  /** The field clicked inside it ("heading", "items.2.title"), to focus in the Content panel. */
  field: string | null;
  /** The header or footer, which the site's settings hold. */
  chrome: "header" | "footer" | null;
};

export const NOTHING: Selection = { section: null, field: null, chrome: null };

export type EditorState = {
  doc: SiteDoc;
  past: SiteDoc[];
  future: SiteDoc[];
  lastKey: string | null;
  lastAt: number;
};

export type EditorAction =
  | { type: "change"; doc: SiteDoc; key?: string; at: number }
  | { type: "undo" }
  | { type: "redo" }
  /** A new starting point from the server (a restored version): the copy before it stays undoable. */
  | { type: "replace"; doc: SiteDoc };

export function initialState(doc: SiteDoc): EditorState {
  return { doc, past: [], future: [], lastKey: null, lastAt: 0 };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "change": {
      if (action.doc === state.doc) return state;
      const join = !!action.key && action.key === state.lastKey && action.at - state.lastAt < JOIN_MS && state.past.length > 0;
      return {
        doc: action.doc,
        past: join ? state.past : [...state.past, state.doc].slice(-UNDO_STEPS),
        future: [],
        lastKey: action.key ?? null,
        lastAt: action.at,
      };
    }
    case "undo": {
      const prev = state.past[state.past.length - 1];
      if (!prev) return state;
      return { doc: prev, past: state.past.slice(0, -1), future: [state.doc, ...state.future].slice(0, UNDO_STEPS), lastKey: null, lastAt: 0 };
    }
    case "redo": {
      const next = state.future[0];
      if (!next) return state;
      return { doc: next, past: [...state.past, state.doc].slice(-UNDO_STEPS), future: state.future.slice(1), lastKey: null, lastAt: 0 };
    }
    case "replace":
      return { doc: action.doc, past: [...state.past, state.doc].slice(-UNDO_STEPS), future: [], lastKey: null, lastAt: 0 };
  }
}

/** The width each screen is drawn at on the canvas. */
export const CANVAS_WIDTH: Record<Device, number> = { desktop: 1280, tablet: 834, mobile: 390 };
export const DEVICE_LABEL: Record<Device, string> = { desktop: "Desktop", tablet: "Tablet", mobile: "Phone" };
