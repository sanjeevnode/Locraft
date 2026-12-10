// Engines for src/tools/more/design-css.ts. The generators are hands-on components in src/components/custom/more/;
// the one text tool, CSS Formatter, is here.
import { seg, tog } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { checkCss, looksLikeCss, splitTopLevel } from './lib/design-css';

const fmtN = (v: number) => v.toLocaleString('en-US');
const bytes = (s: string) => new TextEncoder().encode(s).length;

/** The most characters formatted at once. */
export const MAX_CSS = 1_000_000;

export interface FormatCssOptions { indent: string; blank: boolean; selectors: boolean }

/** Formats CSS with js-beautify after the structural checks; a danger message instead when it cannot. */
export async function formatCss(input: string, o: FormatCssOptions): Promise<TextResult> {
  if (!input.trim()) return {};
  // js-beautify works in one go on the main thread; past this size it would hold the page for many seconds.
  if (input.length > MAX_CSS) return { message: { tone: 'danger', title: 'This CSS is too large to format here', text: `The limit is ${fmtN(MAX_CSS / 1_000_000)} million characters, and this has ${fmtN(input.length)}. Format it in smaller parts.` } };
  if (!looksLikeCss(input)) return { message: { tone: 'danger', title: 'This does not look like CSS', text: 'CSS has rules such as .card { color: red; }. Paste a stylesheet or a list of properties.' } };
  const problem = checkCss(input);
  if (problem) return { message: { tone: 'danger', title: `This CSS cannot be formatted: line ${problem.line}`, text: problem.message } };
  const m = await import('js-beautify');
  const lib = (m as unknown as { default?: typeof m }).default ?? m;
  const tab = o.indent === 'tab';
  const opts = {
    indent_size: tab ? 1 : Number(o.indent) || 2,
    indent_char: tab ? '\t' : ' ',
    newline_between_rules: o.blank,
    selector_separator_newline: o.selectors,
    space_around_combinator: true,
  };
  // Piece by piece (see splitTopLevel), with a pause between pieces so the page stays responsive.
  const parts: string[] = [];
  for (const piece of splitTopLevel(input)) {
    if (parts.length) await new Promise((r) => setTimeout(r, 0));
    const done = lib.css(piece, opts).trim();
    if (done) parts.push(done);
  }
  const output = `${parts.join(o.blank ? '\n\n' : '\n')}\n`;
  const rules = (output.match(/\{/g) ?? []).length;
  return {
    output, outputName: 'formatted.css',
    stats: [['Lines', fmtN(output.split('\n').length - 1)], ['Blocks', fmtN(rules)], ['Size', `${fmtN(bytes(output))} bytes`]],
  };
}

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'css-formatter': () => ({
    input: 'text', placeholder: 'Paste CSS…', accept: '.css,.scss,.less,text/css,text/plain',
    sample: '/* Card */\n.card,.card--wide{padding:16px;color:#28282e;background:linear-gradient(135deg,#fdfbfb,#ebedee)}.card:hover>.title{text-decoration:underline}@media (min-width:768px){.card{padding:24px}}\n',
    options: [
      seg('indent', 'Indent with', '2', [['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tabs']]),
      tog('blank', 'Blank line between rules', true),
      tog('selectors', 'Each selector on its own line', true),
    ],
    run: (input, o) => formatCss(input, { indent: String(o.indent), blank: Boolean(o.blank), selectors: Boolean(o.selectors) }),
  }),
};
