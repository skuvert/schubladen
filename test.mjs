// Prüft den Kern der Seite: node test.mjs  (schreibt mit "node test.mjs datei.3mf" zusätzlich ein Beispiel)
import fs from 'node:fs'; import assert from 'node:assert/strict';
const src = process.env.CORE ? fs.readFileSync(process.env.CORE, 'utf8') : fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8').match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const C = new Function(src + ';return {CATALOG,CAT,PRINTERS,DEFAULTS,makeBin,volume,layout,build,plates,to3mf,bedOf,fits,rng,fixed,FLOOR}')();

function check(m, what) {
  const e = new Map(), { v, f } = m;
  for (let i = 0; i < f.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = f[i + a] + '>' + f[i + b]; e.set(k, (e.get(k) || 0) + 1); }
  let bad = 0; for (const [k, n] of e) { const [a, b] = k.split('>'); if (n !== (e.get(b + '>' + a) || 0) || n > 1) bad++; }
  assert.equal(bad, 0, what + ': Netz nicht dicht');
  assert.ok(C.volume(m) > 0, what + ': Volumen');
  // Stützfrei: keine nach unten zeigende Fläche flacher als 45°, ausser Boden auf dem Druckbett
  for (let i = 0; i < f.length; i += 3) {
    const p = [0, 1, 2].map(k => v.slice(f[i + k] * 3, f[i + k] * 3 + 3)), u = p[1].map((x, k) => x - p[0][k]), w = p[2].map((x, k) => x - p[0][k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], a = Math.hypot(...n);
    if (a < .05 || Math.max(...p.map(q => q[2])) < .001) continue;
    assert.ok(n[2] / a > -.72, `${what}: Überhang ${(n[2] / a).toFixed(2)} bei ${JSON.stringify(p)}`);
  }
}
const base = { wall: 1.2, ri: 5, fil: .8 };
for (const [n, o] of Object.entries({
  einfach: { l: 120, b: 60, h: 40 }, faecher: { l: 180, b: 90, h: 40, nx: 3, ny: 2, ri: 8, fil: 4 }, auflage: { l: 200, b: 60, h: 60, ledge: 22 },
  auflageFaecher: { l: 200, b: 120, h: 60, ledge: 22, ny: 2 }, loecher: { l: 100, b: 60, h: 26, nx: 5, ny: 3, pocket: { w: 15, d: 15, r: 7.5, dep: 24 } },
  schlitze: { l: 90, b: 60, h: 20, nx: 3, ny: 7, pocket: { w: 24.6, d: 2.7, r: .4, dep: 18 } }, halb: { l: 160, b: 200, h: 25, cut: { r: true } }, viertel: { l: 160, b: 120, h: 25, cut: { r: true, t: true } },
  mitte: { l: 160, b: 80, h: 50, cut: { l: true, r: true }, ledge: 22 }, glatt: { l: 80, b: 50, h: 30, rib: 0 },
})) check(C.makeBin({ ...base, ...o }), n);

{ const S = { ...C.DEFAULTS, W: 190, H: 60, items: ['tablet', 'stifte', 'postit'].map(k => ({ ...C.CAT[k], id: 'i' + k })) }; assert.deepEqual(C.layout(S).out, ['itablet'], 'nur das Tablet darf wegfallen'); }
const [part, of] = (process.env.PART || '0/1').split('/').map(Number);   // z. B. PART=0/3 für parallele Läufe
{ // Zwei Module in 20 cm Breite: 2 × 99,6 mm; passgenaues Fach für 55 × 40 mm: 55,4 × 40,4 mm
  const S = { ...C.DEFAULTS, W: 200, D: 100, ribs: false, items: [], out: [], tree: { c: 'v', a: { id: 'x0', rot: false }, b: { id: 'x1', rot: false } } };
  assert.deepEqual(C.build(S).parts.map(p => +p.mesh.dims[0].toFixed(3)), [99.6, 99.6]);
  const T = { ...C.DEFAULTS, W: 100, D: 80, items: [{ ...C.CAT.eigen, id: 'i1', w: 55, d: 40, kind: 'slot', tight: true, dep: 14 }] }; Object.assign(T, C.layout(T));
  const q = C.build(T).parts.find(p => p.id === 'i1').mesh.pockets[0]; assert.ok(Math.abs(q.x1 - q.x0 - 55.4) < 1e-6 && Math.abs(q.y1 - q.y0 - 40.4) < 1e-6);
}
{ // Ein 25-cm-Zollstock bleibt auf 256er-Betten in einem Stück (diagonal gedruckt)
  for (const printer of ['a1', 'p1s', 'x2d']) { const S = { ...C.DEFAULTS, printer, items: [{ ...C.CAT.meter, id: 'i1' }] }; Object.assign(S, C.layout(S)); const b = C.build(S), n = b.parts.filter(p => p.id === 'i1' && !p.tray);
    assert.equal(n.length, 1, printer + ': Zollstock geteilt'); const q = n[0].mesh.pockets[0]; assert.ok(q.x1 - q.x0 >= 254 && q.y1 - q.y0 >= 44); assert.ok(C.plates(b.parts, S).some(p => p.items.some(i => i.p === n[0]))); }
}
{ // Geteiltes Tablet-Fach: zwei Verbinder, die spielfrei genug sitzen, nichts durchdringen und den Inhalt nicht berühren
  const inside = (m, x, y, z) => { // Punkt im Körper? Strahl nach oben, Umläufe zählen
    m.t ??= Array.from({ length: m.f.length / 3 }, (_, i) => { const [a, b, c] = [0, 1, 2].map(k => m.v.slice(m.f[i * 3 + k] * 3, m.f[i * 3 + k] * 3 + 3)); return { a, b, c, d: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), x0: Math.min(a[0], b[0], c[0]), x1: Math.max(a[0], b[0], c[0]), y0: Math.min(a[1], b[1], c[1]), y1: Math.max(a[1], b[1], c[1]) }; }).filter(t => Math.abs(t.d) >= 1e-9);
    let w = 0; for (const { a, b, c, d, x0, x1, y0, y1 } of m.t) { if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const u = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / d, v = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / d; if (u >= 0 && v >= 0 && u + v <= 1 && a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]) > z) w += Math.sign(d); } return w > 0; };
  for (const [printer, W, D] of [['a1', 400, 300], ['mini', 400, 300], ['mini', 300, 420]]) {
    const S = { ...C.DEFAULTS, printer, W, D, items: [{ ...C.CAT.tablet, id: 'i1' }] }; Object.assign(S, C.layout(S)); const b = C.build(S), clips = b.parts.filter(p => p.clip && p.id === 'i1'), bins = b.parts.filter(p => p.piece && p.id === 'i1');
    assert.ok(clips.length >= 2, printer + ': Verbinder fehlen'); const item = b.stuff.find(s => s.id === 'i1');
    const has = (p, x, y, z) => { const dx = x - p.x, dy = y - p.y; return p.rot ? inside(p.mesh, dy, -dx, z - p.z) : inside(p.mesh, dx, dy, z - p.z); };
    for (const c of clips) {
      const [l, w] = c.rot ? [c.mesh.dims[1], c.mesh.dims[0]] : c.mesh.dims, z = c.z + 3; let solid = 0;
      for (let x = -l / 2 - 1; x <= l / 2 + 1; x += .1) for (let y = -w / 2 - 1; y <= w / 2 + 1; y += .1) {
        const inClip = has(c, c.x + x + .013, c.y + y + .017, z); solid += inClip;
        if (inClip) { assert.ok(!bins.some(q => has(q, c.x + x + .013, c.y + y + .017, z)), printer + ': Verbinder steckt im Behälter'); assert.ok(!has(item, c.x + x + .013, c.y + y + .017, item.z + 5), printer + ': Verbinder berührt das Tablet'); }
      }
      assert.ok(solid > 1500, printer + ': Verbinder leer');
      // zieht man die Teile auseinander, müssen sie nach höchstens 0,5 mm am Verbinder anstehen
      const along = l > w ? [1, 0] : [0, 1], q = bins.map(q => ({ ...q, s: Math.sign((q.x - c.x) * along[0] + (q.y - c.y) * along[1]) })).filter(q => Math.hypot(q.x - c.x, q.y - c.y) < 260);
      let hold = false; for (const p of q) for (let x = -l / 2; x <= l / 2 && !hold; x += .1) for (let y = -w / 2; y <= w / 2; y += .1) if (has(c, c.x + x, c.y + y, z) && has(p, c.x + x - along[0] * p.s * .5, c.y + y - along[1] * p.s * .5, z)) { hold = true; break; }
      assert.ok(hold, printer + ': Verbinder hält nicht');
    }
  }
}
{ // Selbst bestimmte Schieber: Post-its über dem Brillen-Etui. Fach wächst mit, Schieber hat 0.2 mm Luft pro Seite und kann sich verschieben
  for (const [host, tops] of [['brille', ['postit']], ['meter', ['postit', 'aaa']], ['kabel', ['karten']], ['stifte', ['handy']]]) {
    const S = { ...C.DEFAULTS, auto: false, items: [host, ...tops].map((k, i) => ({ ...C.CAT[k], id: 'i' + i, on: i ? 'i0' : undefined })) }; Object.assign(S, C.layout(S)); const b = C.build(S), bin = b.parts.find(p => p.id === 'i0' && !p.tray), tr = b.parts.filter(p => p.tray);
    assert.deepEqual(S.out, []); assert.deepEqual(tr.flatMap(p => p.tray).sort(), tops.map((_, i) => 'i' + (i + 1)), host + ': Schieber fehlt');
    for (const p of tr) { check(p.mesh, host + ' Schieber'); assert.ok(Math.abs(bin.mesh.dims[1] - 2 * S.wall - p.mesh.dims[1] - .4) < 1e-6, host + ': Luft der Schieber'); assert.ok(Math.hypot(...p.slide) > 15, host + ': kein Weg zum Schieben'); }
  }
  const usb = C.CAT.usb, S = { ...C.DEFAULTS, auto: false, items: [{ ...usb, id: 'i0' }] }; Object.assign(S, C.layout(S)); const q = C.build(S).parts.find(p => p.id === 'i0').mesh.pockets[0]; assert.ok(Math.abs(q.x1 - q.x0 - 12.6) < 1e-6 && Math.abs(q.y1 - q.y0 - 5.1) < 1e-6, 'USB-Schlitz');
}
let runs = 0, worst = 0;
for (let t = part; t < 180; t += of) {
  const rnd = C.rng(t + 100);
  const pick = a => a[a.length * rnd() | 0], S = { ...C.DEFAULTS, W: 220 + rnd() * 500 | 0, D: 200 + rnd() * 350 | 0, H: 40 + rnd() * 120 | 0, wall: pick([.8, 1.2, 1.2, 2]), ribs: rnd() < .8, eq: rnd() < .3, printer: pick(Object.keys(C.PRINTERS)), seed: t + 1 };
  S.items = [...Array(1 + rnd() * 12 | 0)].map((_, i) => { const c = pick(C.CATALOG); return { ...c, id: 'i' + i, n: 1 + rnd() * c.n * 1.5 | 0, slide: rnd() < .1 ? true : undefined, ...(c.g === 'own' && rnd() < .5 ? { kind: 'slot', tight: true, dep: 14 } : {}) }; });
  for (const i of S.items) if (rnd() < .25) i.on = pick(S.items).id;
  const t0 = performance.now(), r = C.layout(S); worst = Math.max(worst, performance.now() - t0); S.tree = r.tree; S.out = r.out;
  const b = C.build(S), rs = [...b.rects.values()], tag = `Lauf ${t}`;
  for (const i of S.items) if (!S.out.includes(i.id)) assert.ok(b.parts.some(p => p.tray ? p.tray.includes(i.id) : p.id === i.id), `${tag}: ${i.de} fehlt`);
  for (const q of b.stuff) if (q.slide) assert.ok(q.z + Math.max(...q.mesh.v.filter((_, i) => i % 3 === 2)) <= S.H, tag + ': Inhalt des Schiebers stösst an');
  let area = 0; for (const q of rs) { area += q.w * q.h; assert.ok(q.x > -.01 && q.y > -.01 && q.x + q.w < S.W + .01 && q.y + q.h < S.D + .01, tag + ': ragt hinaus'); }
  assert.ok(Math.abs(area - S.W * S.D) < 1, tag + ': Lücken');
  for (const p of b.parts) { check(p.mesh, `${tag} ${p.id} ${JSON.stringify(b.map.get(p.id).it.kind)} ${p.mesh.dims.map(x => x.toFixed(1))}`); assert.ok(p.z + p.mesh.dims[2] <= S.H, tag + ': zu hoch'); }
  for (const l of b.map.values()) if (C.fixed(l.it)) assert.ok(b.parts.filter(p => p.id === l.id && !p.tray).reduce((s, p) => s + p.spots, 0) >= l.it.n, `${tag}: zu wenig Steckplätze ${l.it.id}`);
  for (const p of b.parts) if (p.tray && p.spots) assert.ok(p.spots >= S.items.find(i => i.id === p.tray[0]).n, tag + ': Schieber zu klein');
  const pl = C.plates(b.parts, S), bed = C.bedOf(S), n = pl.reduce((s, p) => s + p.items.length, 0);
  if (n !== b.parts.length) { const on = new Set(pl.flatMap(p => p.items.map(q => q.p))), m = b.parts.find(p => !on.has(p)); assert.fail(`${tag}: ${m.id} ${m.tray || ''} ${m.mesh.dims} fehlt auf den Platten, Bett ${bed.w}×${bed.d}`); }
  // Toleranz: zwischen Nachbarn und zum Schubladenrand bleibt überall mindestens tol pro Seite frei
  for (const p of b.parts) if (!p.tray && !p.piece && !p.clip) { const [l, w] = p.rot ? [p.mesh.dims[1], p.mesh.dims[0]] : p.mesh.dims, r = b.rects.get(p.id); assert.ok(p.x - l / 2 >= r.x + S.tol - .001 && p.x + l / 2 <= r.x + r.w - S.tol + .001 && p.y - w / 2 >= r.y + S.tol - .001 && p.y + w / 2 <= r.y + r.h - S.tol + .001, tag + ': Toleranz fehlt'); }
  for (const p of pl) p.items.forEach((q, i) => { assert.ok(q.x - q.a / 2 >= bed.x0 - .02 && q.x + q.a / 2 <= bed.x0 + bed.w + .02 && q.y + q.b / 2 <= bed.y0 + bed.d + .02, tag + ': neben dem Bett'); for (const o of p.items.slice(i + 1)) assert.ok(Math.abs(q.x - o.x) >= (q.a + o.a) / 2 - .02 || Math.abs(q.y - o.y) >= (q.b + o.b) / 2 - .02, tag + ': Teile überlappen'); });
  runs += b.parts.length;
}
console.log(`ok: ${180 / of} Schubladen, ${runs} Teile dicht und stützfrei, längste Anordnung ${worst | 0} ms`);
if (process.argv[2]) {
  const S = { ...C.DEFAULTS, items: ['tablet', 'meter', 'stifte', 'postit', 'handy', 'nastuch', 'schluessel', 'klammern', 'sd', 'aa'].map((k, i) => ({ ...C.CAT[k], id: 'i' + i })) };
  Object.assign(S, C.layout(S)); const b = C.build(S), pl = C.plates(b.parts, S); pl.forEach((p, i) => p.name = 'Platte ' + (i + 1));
  fs.writeFileSync(process.argv[2], Buffer.from(await (await C.to3mf(pl, S, p => b.map.get(p.id).it.de, 'Test')).arrayBuffer()));
  console.log('nicht platziert:', S.out, '| Platten:', pl.map(p => p.items.length), '| Schieber:', b.parts.filter(p => p.tray).length, '| Volumen cm3:', b.parts.reduce((s, p) => s + C.volume(p.mesh), 0) / 1000 | 0);
}
