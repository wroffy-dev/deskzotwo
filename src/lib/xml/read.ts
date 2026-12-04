/**
 * Just enough XML for the property portals' lead APIs (src/lib/99acres, src/lib/magicbricks): elements with attributes, text and CDATA, the
 * five named entities and numeric ones. Plain and client-safe. It reads, it doesn't validate: what it can't make sense of
 * is skipped, never thrown — a malformed answer reads as one with nothing in it, and the caller says so.
 *
 * No DTDs and no entity definitions are honoured, so an answer can't make it expand or fetch anything.
 */

export type XmlNode = { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string };

const NAMED: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|lt|gt|quot|apos|amp);/g, (whole, e: string) => {
    if (e[0] !== "#") return NAMED[e] ?? whole;
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

function readAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
  for (let m = re.exec(s); m; m = re.exec(s)) out[m[1]] = decodeEntities(m[3] ?? m[4] ?? "");
  return out;
}

/** The document's root element, or null when there is none. */
export function parseXml(xml: string): XmlNode | null {
  const root: XmlNode = { name: "#document", attrs: {}, children: [], text: "" };
  const stack: XmlNode[] = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([A-Za-z_][\w.:-]*)\s*>|<([A-Za-z_][\w.:-]*)((?:\s+[^>]*?)?)(\/?)>|([^<]+)/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      // A close tag: back to its element, wherever it is — a stray close is skipped.
      const at = stack.map((n) => n.name).lastIndexOf(m[2]);
      if (at > 0) stack.length = at;
    } else if (m[3] !== undefined) {
      const node: XmlNode = { name: m[3], attrs: readAttrs(m[4] ?? ""), children: [], text: "" };
      top.children.push(node);
      if (!m[5] && !(m[4] ?? "").trimEnd().endsWith("/")) stack.push(node);
    } else if (m[6] !== undefined) top.text += decodeEntities(m[6]);
  }
  return root.children[0] ?? null;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Every element of that name under a node, at any depth, in document order. Names match whatever their case. */
export function findAll(node: XmlNode | null, name: string): XmlNode[] {
  if (!node) return [];
  const out: XmlNode[] = [];
  const walk = (n: XmlNode) => {
    for (const c of n.children) {
      if (same(c.name, name)) out.push(c);
      walk(c);
    }
  };
  walk(node);
  return out;
}

export function findOne(node: XmlNode | null, name: string): XmlNode | null {
  return findAll(node, name)[0] ?? null;
}

/** An element's own text, trimmed — "" when it isn't there. */
export function textOf(node: XmlNode | null, name?: string): string {
  const n = name ? findOne(node, name) : node;
  return (n?.text ?? "").trim();
}

/** An attribute, whatever its case — "" when it isn't there. */
export function attrOf(node: XmlNode | null, name: string): string {
  if (!node) return "";
  const key = Object.keys(node.attrs).find((k) => same(k, name));
  return key ? node.attrs[key].trim() : "";
}
