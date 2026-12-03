/**
 * Several values in one address parameter, joined by commas (owner, 2 Dec 2026: "multiple selection of products") —
 * `item=a,b`. A single value reads as a list of one, so older links keep working. Ids are joined by commas; names, which
 * may have one ("Acrobat Pro, annual"), by a line break (NAME_SEPARATOR), which a one-line name never has.
 */

export const NAME_SEPARATOR = String.fromCharCode(10);

/** At most this many: a filter is a few choices, and each becomes part of a query. */
export const PARAM_LIST_MAX = 50;

export function splitParamList(value: string | string[] | null | undefined, separator = ","): string[] {
  const raw = Array.isArray(value) ? value.join(separator) : (value ?? "");
  return [...new Set(raw.split(separator).map((v) => v.trim()).filter(Boolean))].slice(0, PARAM_LIST_MAX);
}

export function joinParamList(values: readonly string[], separator = ","): string {
  return [...new Set(values.filter(Boolean))].slice(0, PARAM_LIST_MAX).join(separator);
}
