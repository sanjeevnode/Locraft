// Mounts one Hairline figure (MIT, @lucasmarkes/hairline) into the element marked
// data-figure-stage. Loaded after hairline-kernel.js and before the figure itself.
(() => {
  window.hairline = (figure) => {
    const stage = document.querySelector('[data-figure-stage]');
    if (!stage || stage.firstChild) return;
    const out = document.querySelector('[data-figure-read]');
    HL.inject(document);
    stage.setAttribute('data-hairline', figure.name);
    stage.setAttribute('role', 'img');
    stage.setAttribute('aria-label', figure.means);
    const svg = HL.mk('svg', { viewBox: '0 0 400 320', 'aria-hidden': 'true' }, stage);
    let text = 'rest';
    const read = {
      get textContent() { return text; },
      // The page shows the read-out only while something is picked; at rest it stays quiet.
      set textContent(v) { text = v == null ? '' : String(v); if (out) out.textContent = text === 'rest' ? '' : text; },
    };
    figure.mount({ stage, svg, read }, figure.range[1]);
    read.textContent = text;
  };
})();
