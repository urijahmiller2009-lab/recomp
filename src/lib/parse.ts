// Plain-code parser for "1 cup oats, 1 scoop PB protein, 1/2 cup blueberries". No API calls.
// A stated amount is kept exactly; only lines with no amount get a default serving (marked est.).

export type PUnit = 'g' | 'oz' | 'lb' | 'cup' | 'tbsp' | 'tsp' | 'ml' | 'scoop' | 'slice' | 'piece' | 'serving';
export const COUNT_UNITS: PUnit[] = ['scoop', 'slice', 'piece', 'serving'];

export interface ParsedLine {
  raw: string;
  /** food words to look up, e.g. "oats" */
  name: string;
  /** stated amount; undefined = none given */
  qty?: number;
  unit?: PUnit;
  /** "large" / "medium" / "small" when stated ("2 large eggs") */
  size?: string;
}

const UNIT_WORDS: [RegExp, PUnit][] = [
  [/^(cups?|c)$/, 'cup'],
  [/^(oz|ozs|ounces?)$/, 'oz'],
  [/^(g|gs|grams?|gr)$/, 'g'],
  [/^(lbs?|pounds?)$/, 'lb'],
  [/^(tbsps?|tbs|tbl|tablespoons?)$/, 'tbsp'],
  [/^(tsps?|teaspoons?)$/, 'tsp'],
  [/^(ml|mls|milliliters?)$/, 'ml'],
  [/^(scoops?)$/, 'scoop'],
  [/^(slices?)$/, 'slice'],
  [/^(pieces?|pcs?|whole)$/, 'piece'],
  [/^(servings?)$/, 'serving'],
];
export function unitOf(word: string): PUnit | undefined {
  const w = word.replace(/\.$/, '');
  if (w === 'T') return 'tbsp';
  if (w === 't') return 'tsp';
  const lw = w.toLowerCase();
  for (const [re, u] of UNIT_WORDS) if (re.test(lw)) return u;
  return undefined;
}

const UNICODE_FRAC: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const WORD_NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, half: 0.5, dozen: 12 };
const SIZES = ['extra large', 'large', 'medium', 'small', 'jumbo'];

/** "1 1/2", "1/2", "1.5", ".5", "1½", "½", "2-3" -> number. */
export function parseNumber(s: string): number | undefined {
  let t = s.trim();
  for (const [k, v] of Object.entries(UNICODE_FRAC)) t = t.replace(k, ` ${v}`);
  t = t.trim();
  let m = t.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/); // range -> middle
  if (m) return (+m[1] + +m[2]) / 2;
  m = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) return +m[1] + +m[2] / +m[3];
  m = t.match(/^(\d+)\s+(0?\.\d+)$/); // "1 0.5" from "1½"
  if (m) return +m[1] + +m[2];
  m = t.match(/^(\d+)\/(\d+)$/);
  if (m) return +m[2] ? +m[1] / +m[2] : undefined;
  m = t.match(/^(\d*\.?\d+)$/);
  if (m) return +m[1];
  return undefined;
}

const NUM = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?|\d*\.?\d+\s*[½¼¾⅓⅔⅛]?|[½¼¾⅓⅔⅛])`;
const LEAD = new RegExp(String.raw`^(${NUM})\s*([a-zA-Z]+\.?)?\s+(?:of\s+)?(.+)$`);
const LEAD_GLUED = new RegExp(String.raw`^(${NUM})([a-zA-Z]+)\s+(?:of\s+)?(.+)$`); // "6oz chicken"
const TRAIL = new RegExp(String.raw`^(.+?)[\s,(]+(${NUM})\s*([a-zA-Z]+\.?)\)?$`); // "chicken thigh 7 oz"
const TRAIL_X = new RegExp(String.raw`^(.+?)\s*[x×]\s*(${NUM})$`, 'i'); // "eggs x3"

/** One line, e.g. "1/2 cup blueberries" -> { name: 'blueberries', qty: 0.5, unit: 'cup' }. */
export function parseLine(raw: string): ParsedLine {
  let s = raw.trim().replace(/\s+/g, ' ').replace(/^[-•*]\s*/, '');
  const out: ParsedLine = { raw, name: s };
  // word amounts: "a cup of rice", "half a cup rice", "two eggs", "a dozen wings"
  const wm = s.match(/^(a half|half an?|half|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|dozen)\s+(?:(dozen)\s+)?(.+)$/i);
  if (wm) {
    const w = wm[1].toLowerCase();
    let n = w.startsWith('half') || w === 'a half' ? 0.5 : WORD_NUM[w];
    if (wm[2]) n *= 12;
    let rest = wm[3];
    if (/^an?\s/i.test(rest) && n === 0.5) rest = rest.replace(/^an?\s/i, ''); // "half a cup"
    const um = rest.match(/^([a-zA-Z]+\.?)\s+(?:of\s+)?(.+)$/);
    const u = um ? unitOf(um[1]) : undefined;
    if (u && um) { out.qty = n; out.unit = u; s = um[2]; }
    else if (n !== 1 || /^(one|a|an)$/i.test(w)) { out.qty = n; out.unit = 'piece'; s = rest; }
    return finish(out, s);
  }
  let m = s.match(LEAD) ?? s.match(LEAD_GLUED);
  if (m) {
    const n = parseNumber(m[1]);
    if (n != null) {
      const u = m[2] ? unitOf(m[2]) : undefined;
      out.qty = n;
      if (u) { out.unit = u; s = m[3]; }
      else { out.unit = 'piece'; s = `${m[2] ?? ''} ${m[3]}`.trim(); } // "2 eggs" -> 2 pieces
      return finish(out, s);
    }
  }
  m = s.match(TRAIL);
  if (m) {
    const n = parseNumber(m[2]); const u = unitOf(m[3]);
    if (n != null && u) { out.qty = n; out.unit = u; return finish(out, m[1]); }
  }
  m = s.match(TRAIL_X);
  if (m) { const n = parseNumber(m[2]); if (n != null) { out.qty = n; out.unit = 'piece'; return finish(out, m[1]); } }
  return finish(out, s);
}

function finish(out: ParsedLine, s: string): ParsedLine {
  let name = s.trim().replace(/^(of|the)\s+/i, '').replace(/[.,;]+$/, '');
  for (const z of SIZES) {
    const re = new RegExp(`\\b${z}\\b`, 'i');
    if (re.test(name)) { out.size = z; name = name.replace(re, ' ').replace(/\s+/g, ' ').trim(); break; }
  }
  out.name = name || out.raw.trim();
  return out;
}

/** Split a description into food lines. "and" only splits when an amount follows ("mac and cheese" stays whole). */
export function splitItems(text: string): string[] {
  return text
    .split(/\n|;|,(?![^(]*\))|\s\+\s|\s+(?:and|with|&)\s+(?=(?:\d|[½¼¾⅓⅔]|an?\s|one\s|two\s|three\s|half\s))/i)
    .map((x) => x.trim())
    .filter((x) => x && !/^(and|with|&)$/i.test(x));
}

export function parseText(text: string): ParsedLine[] { return splitItems(text).map(parseLine); }

const UNIT_LABEL: Record<PUnit, [string, string]> = {
  g: ['g', 'g'], oz: ['oz', 'oz'], lb: ['lb', 'lb'], cup: ['cup', 'cups'], tbsp: ['tbsp', 'tbsp'], tsp: ['tsp', 'tsp'], ml: ['ml', 'ml'],
  scoop: ['scoop', 'scoops'], slice: ['slice', 'slices'], piece: ['piece', 'pieces'], serving: ['serving', 'servings'],
};
export const fmtQty = (n: number) => (Math.round(n * 100) / 100).toString();
export function fmtAmount(qty: number, unit: PUnit): string { return `${fmtQty(qty)} ${UNIT_LABEL[unit][qty === 1 ? 0 : 1]}`; }
export const ALL_UNITS = Object.keys(UNIT_LABEL) as PUnit[];
