// YAML with js-yaml (loaded only when a YAML tool runs). The formatter works on js-yaml's syntax tree, so anchors,
// aliases, tags (!Ref, !!binary), merge keys and every document of a multi-document file survive; comments do not.
import type { Document, DumpOptions, Node } from 'js-yaml';

type YamlLib = typeof import('js-yaml');
const lib = () => import('js-yaml');

/** "Line 2, column 4: Bad indentation of a mapping entry" from a js-yaml error. */
export function yamlError(e: unknown): string {
  const err = e as { reason?: string; mark?: { line: number; column: number }; message?: string };
  let reason = err.reason ? err.reason.charAt(0).toUpperCase() + err.reason.slice(1) : String(err?.message ?? e).split('\n')[0];
  const depth = /maxDepth \((\d+)\)/.exec(reason);
  if (depth) reason = `Lists and mappings are nested more than ${depth[1]} levels deep, which this tool does not follow`;
  return err.mark ? `Line ${err.mark.line + 1}, column ${err.mark.column + 1}: ${reason}` : reason;
}

/** Sorts mapping keys A to Z (a merge key << stays first). */
function sortTransform(yaml: YamlLib) {
  const col = new Intl.Collator('en', { numeric: true });
  const keyText = (n: Node) => (n.kind === 'scalar' ? n.value : '');
  return (docs: Document[]) => yaml.visit(docs, (node) => {
    if (node.kind !== 'mapping') return;
    node.items.sort((a, b) => {
      const x = keyText(a.key), y = keyText(b.key);
      return x === '<<' ? -1 : y === '<<' ? 1 : col.compare(x, y);
    });
  });
}

export interface ToYamlOptions { indent: number; lineWidth: number; sort: boolean; quote: 'single' | 'double'; docs: boolean }

/** A JavaScript value (parsed JSON) as YAML. With `docs`, a top-level array becomes one document per item. */
export async function toYaml(value: unknown, o: ToYamlOptions): Promise<{ yaml: string; docs: number }> {
  const yaml = await lib();
  const opts: DumpOptions = { indent: o.indent, lineWidth: o.lineWidth, noRefs: true, quoteStyle: o.quote };
  if (o.sort) opts.transform = sortTransform(yaml);
  if (o.docs && Array.isArray(value) && value.length) return { yaml: value.map((v) => yaml.dump(v, opts)).join('---\n'), docs: value.length };
  return { yaml: yaml.dump(value, opts), docs: 1 };
}

export interface FormatYamlOptions { indent: number; lineWidth: number; sort: boolean; quote: 'single' | 'double'; flow: boolean }
/** `unsorted`: sorting was asked for but skipped (an alias would land above its anchor). `comments`: the input had comments. */
export type FormattedYaml = { ok: true; yaml: string; docs: number; unsorted: boolean; comments: boolean } | { ok: false; error: string };

// A quoted string that reads the same without quotes in YAML 1.2 and in older YAML 1.1 readers.
const SAFE_PLAIN = /^[A-Za-z_][A-Za-z0-9_ ./-]*$/;
const YAML11_WORDS = /^(?:y|n|yes|no|on|off|true|false|null)$/i;
// Line breaks, tabs and other control characters read best as escapes (\n, \t), which only double quotes have.
const NEEDS_ESCAPES = /[\x00-\x1f\x7f-\x9f\u2028\u2029\ufeff]/;

/** Checks what the syntax tree does not: a key twice in one mapping, or an alias before its anchor. */
function problems(yaml: YamlLib, docs: Document[]): { duplicate?: string; alias?: string } {
  let anchors = new Set<string>();
  const out: { duplicate?: string; alias?: string } = {};
  yaml.visit(docs, (node, ctx) => {
    if (ctx.depth === 0 && !ctx.parent) anchors = new Set();
    if (node.kind === 'alias') { if (!anchors.has(node.anchor) && !out.alias) out.alias = node.anchor; return; }
    if (node.anchor) anchors.add(node.anchor);
    if (node.kind === 'mapping' && !out.duplicate) {
      const seen = new Set<string>();
      for (const { key } of node.items) {
        if (key.kind !== 'scalar') continue;
        const id = `${key.tag}\u0000${key.value}`;
        if (seen.has(id)) { out.duplicate = key.value; break; }
        seen.add(id);
      }
    }
  });
  return out;
}

/** Parses YAML and writes it back neatly. Every document is kept; comments are not. */
export async function formatYaml(src: string, o: FormatYamlOptions): Promise<FormattedYaml> {
  const yaml = await lib();
  const schema = yaml.CORE_SCHEMA;
  const parse = () => yaml.eventsToAst(yaml.parseEvents(src, {}), { source: src, schema });
  let docs: Document[];
  try { docs = parse(); } catch (e) { return { ok: false, error: yamlError(e) }; }
  const before = problems(yaml, docs);
  if (before.duplicate !== undefined) return { ok: false, error: `The key "${before.duplicate}" appears twice in the same mapping. YAML keys must be unique.` };
  if (before.alias !== undefined) return { ok: false, error: `The alias *${before.alias} is used before any &${before.alias} anchor is set.` };
  let unsorted = false;
  const restyle = (d: Document[]) => yaml.visit(d, (node) => {
    if ((node.kind === 'mapping' || node.kind === 'sequence') && !o.flow) node.style = yaml.COLLECTION_STYLE.BLOCK;
    if (node.kind === 'scalar' && !node.tagged && (node.style === yaml.SCALAR_STYLE.SINGLE_QUOTED || node.style === yaml.SCALAR_STYLE.DOUBLE_QUOTED)) {
      node.style = SAFE_PLAIN.test(node.value) && !YAML11_WORDS.test(node.value) && !node.value.endsWith(' ') ? yaml.SCALAR_STYLE.PLAIN
        : o.quote === 'double' || NEEDS_ESCAPES.test(node.value) ? yaml.SCALAR_STYLE.DOUBLE_QUOTED : yaml.SCALAR_STYLE.SINGLE_QUOTED;
    }
  });
  restyle(docs);
  if (o.sort) {
    sortTransform(yaml)(docs);
    // Sorting can put an alias above the anchor it points to, which YAML does not allow: keep the order then.
    if (problems(yaml, docs).alias !== undefined) {
      docs = parse();
      restyle(docs);
      unsorted = true;
    }
  }
  const out = yaml.present(docs, { schema, indent: o.indent, lineWidth: o.lineWidth, quoteStyle: o.quote });
  return { ok: true, yaml: out, docs: docs.length, unsorted, comments: /(^|\s)#/m.test(src) };
}
