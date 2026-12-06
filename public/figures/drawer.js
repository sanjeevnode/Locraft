/**
 * Drawer: a filing drawer pulled out, six hanging folders on its rails, all
 * empty. The folder under the pointer is lifted out and opens, showing it
 * holds nothing; its neighbours swing away on their rods, staggered outwards
 * from it. At rest the blank label on the drawer front is the bright mark.
 * The slider is the stagger, in ms. Locraft's "page not found" figure.
 */
const {
  Cam, clamp, facing, fillet, fit, hull, lerp, open, poly, proj, prism, put, ringAt, rings, rrect, run, seg, solid,
  tdone, tset, tval, tween, disposer, mk, pointer, reflect, register,
} = HL;

const N = 6, W = 84, H = 50, G = 15, TW = 20, TH = 8, TABS = [8, 34, 58];
const ZT = 54, X0 = -9, X1 = W + 9, Y0 = -10, Y1 = (N - 1) * G + 10, WT = 2.4, WR = 6, FT = 6;
const SWING = [-7, -5, -8, -4, -6, -3], BACK = -16, FWD = 12, LIFT = 30, OPEN0 = 2, OPEN1 = 13;

const LR = (pts) => (pts[0][0] <= pts[pts.length - 1][0] ? pts : pts.slice().reverse());

/** The drawer, which never moves: `far` goes behind the folders, `near` in front of them. */
function drawer(P, front, outer, inner) {
  const far = [
    [poly(hull(ringAt(P, outer, 0).concat(ringAt(P, outer, ZT)))), "sil"],
    [poly(ringAt(P, inner, ZT)), "nf"],
    [open(ringAt(P, run(inner, (q) => !front(q)), 3)), "nf lo"],
    // the two rails the folders hang from, along the long walls
    [seg(P(-5, Y0 + 3, ZT), P(-5, Y1 - 3, ZT)) + seg(P(W + 5, Y0 + 3, ZT), P(W + 5, Y1 - 3, ZT)), "nf"],
  ];
  const iF = LR(ringAt(P, run(inner, front), ZT)), oT = LR(ringAt(P, run(outer, front), ZT)), oB = LR(ringAt(P, run(outer, front), 0));
  const near = [
    [poly([...iF, oT[oT.length - 1], ...oB.slice().reverse(), oT[0]]), "fo"],
    [open(oT), "nf lo"],
    [open(iF), "nf"],
    [open([oT[0], ...oB, oT[oT.length - 1]]), "nf sil"],
  ];
  return { far, near };
}

/** Folder i's back leaf (with its tab) and front leaf, as outlines in their own plane. */
function folder(i) {
  const t0 = TABS[i % 3];
  const back = fillet([[0, 0], [W, 0], [W, H], [t0 + TW, H], [t0 + TW, H + TH], [t0, H + TH], [t0, H], [0, H]], [2, 2, 1, 1.6, 2.2, 2.2, 1.6, 1]);
  const face = fillet([[0, 0], [W, 0], [W, H - 4], [0, H - 4]], [2, 2, 1, 1]);
  return { t0, back, face };
}

/** Folder i swung `th` degrees on its rods, opened by `o` at the top, lifted by `lift`. */
function pose(P, i, t0, back, face, th, o, lift) {
  const yb = i * G, zt = ZT + lift, s = Math.sin((th * Math.PI) / 180), c = Math.cos((th * Math.PI) / 180);
  const yBot = yb + H * s, zBot = zt - H * c;
  // a leaf runs from the shared fold at the bottom up to its own rod at the top
  const leaf = (yTop) => (u, v) => P(u, lerp(yBot, yTop, v / H), lerp(zBot, zt, v / H));
  const wb = leaf(yb - o), wf = leaf(yb + o);
  const rod = (w) => seg(w(-5, H), w(W + 5, H)) + seg(w(-5, H), w(-5, H - 3)) + seg(w(W + 5, H), w(W + 5, H - 3));
  return {
    back: poly(back.map((p) => wb(p[0], p[1]))),
    face: poly(face.map((p) => wf(p[0], p[1]))),
    rods: rod(wf),
    slot: seg(wb(t0 + 4, H + TH / 2), wb(t0 + TW - 4, H + TH / 2)),
  };
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;

  // Fitted with a folder lifted at the back, so no pose leaves the frame.
  const C = Cam(45, 0.5, 1.5);
  fit(C, [[X0, Y0, 0], [X1, Y1 + FT, -3], [X1, Y0, 0], [X0, Y1 + FT, 0], [X0, Y0, ZT + TH + LIFT], [X1, Y0, ZT + TH + LIFT]], 200, 166);
  const P = proj(C), front = facing(C);
  const outer = rrect(X0, Y0, X1, Y1, WR, 6), inner = rrect(X0 + WT, Y0 + WT, X1 - WT, Y1 - WT, WR - WT, 6);
  const paths = drawer(P, front, outer, inner);

  const g = mk("g", {}, svg);
  reflect(svg, g, P, front, rrect(X0 - 3, Y0, X1 + 3, Y1 + FT, WR, 6), 0, 14);
  for (const [d, cls] of paths.far) mk("path", { d, class: cls }, g);

  const folders = [];
  for (let i = 0; i < N; i++) {
    const { t0, back, face } = folder(i);
    const grp = mk("g", {}, g);
    const bk = mk("path", { class: "lo" }, grp), slot = mk("path", { class: "nf lo" }, grp);
    const fc = mk("path", { class: "sil" }, grp), rods = mk("path", { class: "nf" }, grp);
    folders.push({ t0, back, face, bk, slot, fc, rods, a: tween(SWING[i]), o: tween(OPEN0), z: tween(0), drawn: "" });
  }
  for (const [d, cls] of paths.near) mk("path", { d, class: cls }, g);

  // the drawer front: a taller plate with a pull and an empty label holder
  const [fRing, fInner] = rings(X0 - 3, Y1, X1 + 3, Y1 + FT, 3, 1.2);
  put(solid(g), prism(P, front, fRing, fInner, -3, ZT + 8));
  const onFront = (ring) => ring.map((q) => P(q.u, Y1 + FT, q.v)), hx = (X0 + X1) / 2;
  mk("path", { d: poly(onFront(rrect(hx - 15, ZT - 30, hx + 15, ZT - 22, 4, 5))), class: "nf" }, g);
  mk("path", { d: poly(onFront(rrect(hx - 12.5, ZT - 28.4, hx + 12.5, ZT - 23.6, 2.4, 5))), class: "nf lo" }, g);
  const label = mk("path", { d: poly(onFront(rrect(hx - 13, ZT - 9, hx + 13, ZT + 2, 1.6, 4))), class: "nf hi" }, g);
  mk("path", { d: poly(onFront(rrect(hx - 10.5, ZT - 6.8, hx + 10.5, ZT - 0.2, 1, 4))), class: "nf lo" }, g);

  // hit bands along the rods at rest: hanging folders pivot there, so the bands never move
  const c0 = P(W / 2, 0, ZT), c1 = P(W / 2, G, ZT), d = [c1[0] - c0[0], c1[1] - c0[1]];
  const px0 = P(0, 0, 0), px1 = P(1, 0, 0), ex = [px1[0] - px0[0], px1[1] - px0[1]];
  const HALF = W / 2 + 8, det = d[0] * ex[1] - d[1] * ex[0];
  function hit([x, y]) {
    const qx = x - c0[0], qy = y - c0[1];
    const s = (qx * ex[1] - qy * ex[0]) / det, r = (d[0] * qy - d[1] * qx) / det;
    if (Math.abs(r) > HALF || s < -0.6 || s > N - 0.4) return -1;
    return clamp(Math.round(s), 0, N - 1);
  }

  function draw(f, i, now) {
    const th = tval(f.a, now), o = tval(f.o, now), lift = tval(f.z, now), key = `${th.toFixed(2)} ${o.toFixed(2)} ${lift.toFixed(2)}`;
    if (key === f.drawn) return;
    f.drawn = key;
    const q = pose(P, i, f.t0, f.back, f.face, th, o, lift);
    f.bk.setAttribute("d", q.back); f.fc.setAttribute("d", q.face); f.rods.setAttribute("d", q.rods); f.slot.setAttribute("d", q.slot);
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    folders.forEach((f, i) => { draw(f, i, now); if (!tdone(f.a, now) || !tdone(f.o, now) || !tdone(f.z, now)) moving = true; });
    return moving;
  });
  bag.add(B.unregister);

  let act = -1;
  /** Lifts folder a out of the drawer (-1 lets it back down); the others swing away from it in turn. */
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : act;
    act = a;
    folders.forEach((f, i) => {
      const delay = Math.abs(i - from) * stag;
      tset(f.a, a < 0 ? SWING[i] : i < a ? BACK : i > a ? FWD : 0, now, delay);
      tset(f.o, a === i ? OPEN1 : OPEN0, now, delay);
      tset(f.z, a === i ? LIFT : 0, now, delay);
      f.fc.classList.toggle("hi", i === a); f.rods.classList.toggle("hi", i === a);
    });
    label.classList.toggle("hi", a < 0);
    read.textContent = a < 0 ? "rest" : `folder ${a + 1} · 0`;
    B.wake();
  }

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());
  return { set: (v) => { stag = v; }, destroy: bag.dispose };
}

hairline({
  name: "drawer",
  means: "A filing drawer of hanging folders, all empty: the one under the pointer lifts out and opens, holding nothing.",
  rules: [1, 2, 5, 10],
  range: [0, 40, 90],
  tour: [[227, 140], [179, 164], null],
  mount,
});
