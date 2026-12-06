// Generates src/styles/tokens.css from design/tokens.json (the Locraft design system's tokens).
// Run with `npm run tokens` after updating design/tokens.json.
import fs from 'node:fs';

const T = JSON.parse(fs.readFileSync(new URL('../design/tokens.json', import.meta.url), 'utf8'));
const themes = T.color.themes.map((t) => t.id);
const first = themes[0];
const alias = (v) => (typeof v === 'string' && /^\{.+\}$/.test(v) ? `var(--${v.slice(1, -1)})` : v);
const valueFor = (tok, theme) => {
  if (typeof tok.value === 'string') return alias(tok.value);
  return alias(tok.value[theme] ?? tok.value[first]);
};
const themed = [...T.color.tokens, ...(T.shadow?.tokens ?? [])];
const block = (theme) => themed.map((t) => `  --${t.name}: ${valueFor(t, theme)};`).join('\n');

let css = `/* Locraft tokens: generated from design/tokens.json by scripts/build-tokens.mjs. Do not edit by hand. */\n\n`;
css += `:root, [data-theme="${first}"] {\n  color-scheme: ${first};\n${block(first)}\n}\n\n`;
for (const theme of themes.slice(1)) {
  css += `[data-theme="${theme}"] {\n  color-scheme: ${theme};\n${block(theme)}\n}\n\n`;
  // Without JavaScript, follow the device setting.
  css += `@media (prefers-color-scheme: ${theme}) {\n  :root:not([data-theme]) {\n    color-scheme: ${theme};\n${block(theme).replace(/^/gm, '  ')}\n  }\n}\n\n`;
}
css += ':root {\n';
for (const fam of Object.keys(T)) {
  if (['name', 'version', 'color', 'type', 'shadow'].includes(fam)) continue;
  for (const t of T[fam].tokens) css += `  --${t.name}: ${t.value};\n`;
}
for (const [k, v] of Object.entries(T.type.families)) css += `  --font-${k}: ${v};\n`;
css += '}\n\n';
for (const f of T.type.fonts) {
  const file = f.file.split('/').pop();
  css += `@font-face {\n  font-family: "${f.family}";\n  src: url("/fonts/${file}") format("woff2");\n  font-weight: ${f.weight};\n  font-style: ${f.style || 'normal'};\n  font-display: swap;\n}\n\n`;
}
for (const g of T.type.groups) {
  for (const s of g.styles) {
    const fam = s.family || g.family;
    const parts = [
      `font-family: var(--font-${fam})`,
      `font-size: ${s.fontSize}`,
      `line-height: ${s.lineHeight}`,
      `font-weight: ${s.fontWeight}`,
      s.letterSpacing && `letter-spacing: ${s.letterSpacing}`,
      s.fontStyle && `font-style: ${s.fontStyle}`,
      s.opticalSize && `font-variation-settings: 'opsz' ${s.opticalSize}`,
    ].filter(Boolean);
    css += `.t-${s.name} { ${parts.join('; ')}; }\n`;
  }
}
fs.writeFileSync(new URL('../src/styles/tokens.css', import.meta.url), css);
console.log(`tokens.css written: ${T.color.tokens.length} colours, ${themes.length} themes`);
