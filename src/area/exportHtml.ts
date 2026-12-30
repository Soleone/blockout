import { clipsOf, LIFT_PLATFORM } from "./mechanism.ts";
import { movingPieces, playSwitches } from "./moving.ts";
import { addSwitches, boxesGeometry } from "./switches.ts";
import { switchRules } from "./wiring.ts";
import { connectionOverlay } from "./connections.ts";
import { MATERIAL_TINT, LIT_COLORS } from "./palette.ts";
import { checkArea, locateOnRoute } from "./checks.ts";
import { openAtStop } from "./routeState.ts";
import { expandArea } from "./expand.ts";
import type { LinkPromise } from "./promises.ts";
import type { Area, PlayerSpec } from "./types.ts";
import { practiceWalk, stepWalker, usableFrom } from "./walker.ts";

export interface ExportHtmlOptions {
  /** Module URL for three.js; defaults to CDN for standalone sharing. */
  threeModuleUrl?: string;
  player?: Partial<PlayerSpec>;
  promises?: LinkPromise[];
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeJson(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

/**
 * Generates a self-contained single-file HTML sketch for sharing or offline headless rendering.
 */
export function exportAreaHtml(area: Area, options: ExportHtmlOptions = {}): string {
  const expanded = expandArea(area);
  const report = checkArea(area, options.player, options.promises);
  const exits = connectionOverlay(area)
    .exits.map(
      (exit) =>
        `<li>${escapeHtml(exit.id)} · ${exit.status} · ${exit.width} × ${exit.height} m · ${exit.at[1]} m elevation${exit.to ? " · " + escapeHtml(exit.to) : ""}</li>`,
    )
    .join("");
  const threeUrl = options.threeModuleUrl ?? "https://esm.sh/three@0.188.0";

  const main = area.routes.find((r) => r.kind === "main") ?? area.routes[0];
  const payload = {
    stopPositions: area.stops.map((stop) =>
      main && (!stop.route || stop.route === main.id)
        ? (locateOnRoute(main, stop.at, area.interactives, expanded)?.rawDist ?? null)
        : null,
    ),
    stopOpened: area.stops.map((stop) => [...openAtStop(area, stop)]),
    area,
    expanded: {
      boxes: expanded.boxes,
      ladders: expanded.ladders,
      props: expanded.props,
    },
    report,
    clips: clipsOf(area),
  };

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>${escapeHtml(area.title)} | Blockout Sketch</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--bg:light-dark(#dfe1dc,#1d2225);--ink:light-dark(#1b2226,#e6e8e2);--soft:light-dark(#4d575b,#a9b3b4);--line:light-dark(#aab0ad,#465055);--way:light-dark(#0b6b78,#58c4d1);--secret:light-dark(#b0186a,#ff7db8);--cut:light-dark(#b24a00,#ffa25c)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,sans-serif;overflow-x:clip}
header,main,section{padding-inline:max(16px,3vw);max-width:1320px;margin-inline:auto}
header{padding-top:20px}
h1{font-size:clamp(28px,4vw,40px);line-height:1.1;margin:0}
h2{font-size:20px;margin:0 0 8px}
p{margin:6px 0;max-width:68ch}
main{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:20px;padding-top:14px}
#stage{position:relative;height:min(68vh,660px);min-height:380px;overflow:hidden;touch-action:none;cursor:grab;border:1px solid var(--line)}
#stage:active{cursor:grabbing}canvas{display:block}
.pin{position:absolute;left:0;top:0;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;border:2px solid var(--bg);background:var(--way);color:var(--bg);font:700 14px/1 system-ui,sans-serif;cursor:pointer;padding:0}
.pin.secret{background:var(--secret)}.pin.shortcut{background:var(--cut)}.pin.on{outline:3px solid var(--ink)}
.npin{position:absolute;left:0;top:0;min-width:28px;height:24px;margin:-12px 0 0 -14px;padding:0 6px;border-radius:6px;border:2px solid var(--bg);background:var(--cut);color:var(--bg);font:700 11px/1 system-ui,sans-serif;cursor:pointer}
.badge{position:absolute;left:0;top:0;margin:-10px 0 0 12px;padding:2px 6px;border-radius:4px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font-size:11px;font-weight:600;pointer-events:none;white-space:nowrap}
.badge.secret{border-color:var(--secret);color:var(--secret)}
#practice,#hint{position:absolute;inset:auto 0 12px;margin:auto;width:fit-content;max-width:94%;padding:4px 12px;background:var(--bg);font-size:14px;text-align:center;pointer-events:none}
#practice{inset:12px auto auto 12px;font-variant-numeric:tabular-nums}
#practice:empty,body.shot #practice,#hint:empty,body.shot #hint{display:none}
.bar{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;align-items:center}
.draft{display:none;flex-wrap:wrap;gap:8px;margin-top:10px;padding:8px;border:1px solid var(--line);align-items:center}
.draft.on{display:flex}.draft input{flex:1 1 180px;min-height:38px;padding:0 10px;font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line)}
.notes{margin-top:14px;padding-top:10px;border-top:1px solid var(--line);font-size:14px}
.notes-h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}
.notes-list{display:flex;flex-direction:column;gap:6px}
.note-item{border-top:1px solid var(--line);padding-top:6px;font-size:13px}
.note-meta{color:var(--soft);font-size:12px}
button.b{min-height:40px;padding:0 14px;font:500 15px system-ui,sans-serif;color:var(--ink);background:none;border:1px solid var(--ink);cursor:pointer}
button.b[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.modes{display:flex}.modes .b+.b{border-left:0}
#s{flex:1 1 180px;height:40px;accent-color:var(--way)}
ol{list-style:none;margin:0;padding:0}
li button{display:block;width:100%;text-align:left;font:inherit;color:inherit;background:none;border:0;border-top:1px solid var(--line);padding:8px 0;cursor:pointer}
li b{color:var(--way)}li.secret b{color:var(--secret)}li.shortcut b{color:var(--cut)}
li span{display:none;color:var(--soft);font-size:14px}li.on span{display:block}
.inter{margin-top:14px;padding-top:10px;border-top:1px solid var(--line);font-size:14px}
.inter div{margin:4px 0}.inter b{color:var(--ink)}.inter span{color:var(--soft)}
section{padding-block:24px}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:4px 24px;margin:10px 0}
dl div{border-top:1px solid var(--line);padding:8px 0}dt{color:var(--soft);font-size:14px}dd{margin:0;font-weight:700}
dd.bad{color:var(--secret)}
@media(max-width:860px){main{grid-template-columns:minmax(0,1fr)}#stage{height:56vh}}
body.shot header,body.shot .bar,body.shot aside,body.shot section{display:none}
body.shot main{display:block;padding:0;max-width:none}
body.shot #stage{height:100vh;border:0}
</style></head><body>
<header><h1>${escapeHtml(area.title)}</h1><p>${escapeHtml(area.brief)}</p></header>
<main><div>
<div id="stage" aria-label="3D sketch. Drag to turn or look around."><div id="practice" role="status"></div><div id="hint" role="status"></div></div>
<div class="bar"><div class="modes" role="group" aria-label="Camera mode"><button class="b" id="above" aria-pressed="true">Top</button><button class="b" id="free" aria-pressed="false">Explore</button><button class="b" id="walk" aria-pressed="false">Walk it</button></div><input id="s" type="range" min="0" max="1000" value="0" aria-label="Position along route"><button class="b" id="light" aria-pressed="true">Light</button><button class="b" id="xray" aria-pressed="true">Secrets</button></div>
<form class="draft" id="draft"><span class="note-meta" id="draftMeta"></span><input id="draftText" type="text" placeholder="Type a note for this spot"><button class="b" type="submit">Save note</button><button class="b" type="button" id="draftCancel">Cancel</button></form>
</div><aside><ol id="list"></ol>${exits ? `<div class="inter"><h2>Connections</h2><ul>${exits}</ul></div>` : ""}<div class="inter" id="inter"></div><div class="notes" id="notesBox"><div class="notes-h"><b>Notes</b><span><button class="b" type="button" id="copyNotes">Copy notes</button></span></div><div class="notes-list" id="notesList"></div></div></aside></main>
<section><h2>Checked against the geometry</h2><dl id="checks"></dl></section>
<script type="module">
import * as T from ${JSON.stringify(threeUrl)};
const DATA = ${safeJson(payload)};
const { area, expanded, report } = DATA;
const el = document.getElementById('stage'), $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
if (params.get('shot') === '1') document.body.classList.add('shot');

const R = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
R.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.18;
R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap;
el.append(R.domElement);

const S = new T.Scene(), cam = new T.PerspectiveCamera(45, 1, 0.08, 300);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, j = a => (rnd() - 0.5) * a;
const inkLine = new T.LineBasicMaterial({ toneMapped: false, transparent: true });
const secLine = new T.LineBasicMaterial({ toneMapped: false, depthTest: false, transparent: true });
const plain = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const tint = ${safeJson(MATERIAL_TINT)};
const litCol = ${safeJson(LIT_COLORS)};
const shapes = [], near = [], xr = [], stateful = [];

function pencil(g, mat, m) {
  const e = new T.EdgesGeometry(g, 20).attributes.position, p = [];
  for (let i = 0; i < e.count; i += 2) {
    const a = new T.Vector3().fromBufferAttribute(e, i), b = new T.Vector3().fromBufferAttribute(e, i + 1);
    const d = b.clone().sub(a), L = d.length(); if (L < 1e-5) continue; d.normalize();
    for (let r = 0; r < (L > 1 ? 2 : 1); r++) {
      const o = Math.min(0.35, L * 0.03), q = Math.min(0.07, L * 0.02);
      p.push(a.x-d.x*o*rnd()+j(q), a.y-d.y*o*rnd()+j(q), a.z-d.z*o*rnd()+j(q), b.x+d.x*o*rnd()+j(q), b.y+d.y*o*rnd()+j(q), b.z+d.z*o*rnd()+j(q));
    }
  }
  const l = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(p, 3)), mat);
  l.position.copy(m.position); l.rotation.copy(m.rotation); return l;
}
function addShape(g, pos, k, tag, state, pieceId) {
  const m = new T.Mesh(g, plain); m.position.set(...pos);
  if (pieceId) m.userData.pieceId = pieceId;
  const lit = new T.MeshStandardMaterial({ color: litCol[k] || '#7d817c', roughness: k === 'silver' ? 0.3 : 0.95, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  g.setAttribute('color', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
  m.castShadow = m.receiveShadow = true;
  const o = new T.Group(); o.add(m, pencil(g, inkLine, m)); S.add(o);
  shapes.push({ o, m, k, lit });
  if (tag === 'near') near.push(o);
  if (tag === 'hidden' || tag === 'secret') { const x = pencil(g, secLine, m); S.add(x); xr.push(x); }
  if (state && pieceId) stateful.push({ pieceId, state, o });
  return o;
}
const boxesGeometry = ${boxesGeometry.toString()};
for (const b of expanded.boxes) {
  const [x0,x1,y0,y1,z0,z1] = b.bounds;
  addShape(boxesGeometry(T, b.look ?? [b.bounds], b.bounds), [(x0+x1)/2,(y0+y1)/2,(z0+z1)/2], b.material, b.tag, b.state, b.pieceId);
}
const lifts = DATA.clips.filter(c => area.interactives.some(i => i.id === c.id)).map(({ id, center }) => {
  // A hair above the landing, so the two don't flicker.
  return { id, o: addShape(new T.BoxGeometry(...${safeJson(LIFT_PLATFORM)}), [center[0], center[1] + 0.01, center[2]], 'step') };
});
for (const pr of expanded.props) {
  if (pr.shape === 'bell') {
    const pts = [[0,2.6],[.5,2.5],[.95,1.9],[1.1,1],[1.5,.2],[1.6,0]].map(p => new T.Vector2(...p));
    addShape(new T.LatheGeometry(pts, 14), pr.at, pr.material, pr.tag, undefined, pr.pieceId);
  }
}
for (const lad of expanded.ladders) {
  const p = [], hw = lad.width / 2;
  for (const x of [lad.at[0]-hw, lad.at[0]+hw]) p.push(x, lad.y[0], lad.at[1], x, lad.y[1], lad.at[1]);
  for (let y = lad.y[0]+0.4; y < lad.y[1]-0.1; y += 0.45) p.push(lad.at[0]-hw, y, lad.at[1], lad.at[0]+hw, y, lad.at[1]);
  const l = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(p, 3)), secLine);
  S.add(l); if (lad.tag === 'hidden' || lad.tag === 'secret') xr.push(l);
}
const routeLines = area.routes.map(r => {
  const l = new T.Line(new T.BufferGeometry().setFromPoints(r.points.map(p => new T.Vector3(p[0], p[1]+0.12, p[2]))),
    new T.LineDashedMaterial({ toneMapped: false, dashSize: 0.8, gapSize: r.kind === 'main' ? 0.35 : 0.7, depthTest: false, transparent: true }));
  l.computeLineDistances(); S.add(l); return { kind: r.kind, l };
});
const bounds=new T.Box3();
for (const {m} of shapes) bounds.expandByObject(m);
const center=bounds.getCenter(new T.Vector3()), radius=Math.max(5,bounds.getSize(new T.Vector3()).length()/2);
const sun = new T.DirectionalLight('#c9e2ff', 2.6);
sun.target.position.copy(center); sun.position.copy(center).addScaledVector(new T.Vector3(.65,1,.48),radius*1.5); sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048); Object.assign(sun.shadow.camera,{left:-radius,right:radius,top:radius,bottom:-radius,far:radius*4});
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05; S.add(sun.target,sun, new T.HemisphereLight('#b7d5ff','#947663',1.45));
const emitters=[];
for (const lt of area.lights) {
  const pt = new T.PointLight(lt.color || '#ff9a45', 22, lt.range || 14, 1.5); pt.position.set(...lt.at);
  const f = new T.Mesh(new T.SphereGeometry(0.16, 8, 6), new T.MeshBasicMaterial({ color: lt.color || '#ffd08a',toneMapped:false })); f.position.copy(pt.position); S.add(pt, f); emitters.push(f);
}

const rules = (${switchRules.toString()})();
const updateSwitches = (${addSwitches.toString()})(T,S,area.interactives,rules);
const moving = (${movingPieces.toString()})(DATA.clips);
const play = (${playSwitches.toString()})(rules, moving, area.interactives, ${safeJson(LIFT_PLATFORM)});
const practice = (${practiceWalk.toString()})();
const stepWalker = ${stepWalker.toString()};
// end walker
const usableFrom = ${usableFrom.toString()};
const V = p => new T.Vector3(...p);
const mainR = area.routes.find(r => r.kind === 'main') || area.routes[0];
const pts = (mainR ? mainR.points : [[0,0,0]]).map(V), acc = [0];
for (let i = 1; i < pts.length; i++) acc.push(acc[i-1] + pts[i].distanceTo(pts[i-1]));
const total = Math.max(0.01, acc.at(-1)), EYE = report.player.eyeHeight;
const spot = s => { s = Math.max(0, Math.min(total, s)); let i = 1; while (i < acc.length-1 && acc[i] < s) i++; return pts[i-1].clone().lerp(pts[i], (s-acc[i-1])/Math.max(1e-5, acc[i]-acc[i-1])); };
const stops=area.stops.map((st,i)=>({st,s:DATA.stopPositions[i],opened:DATA.stopOpened[i]}));
let mode = 'above', isLit = params.get('light') !== '0', secrets = true, hidePins = params.get('pins') === '0', sel = 0;
let pos = stops[0]?.s ?? 0, offWay = stops[0]?.s === null ? stops[0].st : null;
let yaw = area.overview?.yaw ?? 0.62, pitch = area.overview?.pitch ?? 0.62, dist = area.overview?.dist ?? radius*3;
let target = area.overview?V(area.overview.target):center.clone(), ly = 0, lp = 0, drag = null, tap = null;
const ray = new T.Raycaster(), r2 = n => Math.round(n * 100) / 100;
const nKey = 'level-design:notes:' + area.id;
let notes = []; try { notes = JSON.parse(localStorage.getItem(nKey) || '[]'); if (!Array.isArray(notes)) notes = []; } catch {}
let notePins = [], draftPick = null;

const pins = stops.map(({ st }, i) => { const p = document.createElement('button'); p.className = 'pin ' + (['main','secret','shortcut'].includes(st.kind)?st.kind:''); p.textContent = i + 1; p.title = st.name; p.onclick = () => pick(i); el.append(p); return p; });
const badges = area.interactives.map(inter => { const b = document.createElement('div'); b.className = 'badge ' + (inter.tag || ''); b.textContent = inter.label; el.append(b); return { inter, b }; });
function text(value) { const span=document.createElement('span'); span.textContent=value; return span.innerHTML; }
$('list').innerHTML = stops.map(({ st }, i) => '<li class="' + (['main','secret','shortcut'].includes(st.kind)?st.kind:'') + '"><button data-i="' + i + '"><b>' + (i+1) + '. ' + text(st.name) + '</b><span>' + text(st.text) + '</span></button></li>').join('');
$('list').onclick = e => { const b = e.target.closest('button'); if (b) pick(+b.dataset.i); };
$('inter').innerHTML = area.interactives.map(i => '<div><b>' + text(i.label) + '</b>: <span>' + text(i.action) + '</span></div>').join('');
$('checks').innerHTML = report.checks.map(c => '<div><dt>' + text(c.label) + '</dt><dd class="' + (c.ok ? '' : 'bad') + '">' + text(c.detail) + '</dd></div>').join('');

function css(v) { const s = document.createElement('i'); s.style.color = 'var(' + v + ')'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return new T.Color(c); }
function paint() {
  const bg = css('--bg'), ink = css('--ink'), dark = bg.r < 0.3;
  S.background = isLit ? new T.Color('#253344') : bg;
  S.fog = isLit ? new T.Fog('#36495f', mode === 'above' ? dist : 6, mode === 'above' ? dist+radius*4 : Math.max(45,radius*1.9)) : null;
  inkLine.color = isLit ? new T.Color('#0c1013') : ink; inkLine.opacity = isLit ? 0.16 : dark ? 0.52 : 0.7;
  secLine.color = css('--secret');
  routeLines.forEach(r => r.l.material.color = css(r.kind === 'main' ? '--way' : '--secret'));
  for (const { m, k, lit } of shapes) {
    m.material = isLit ? lit : plain;
    const c = m.geometry.attributes.color, n = m.geometry.attributes.normal;
    for (let i = 0; i < c.count; i++) {
      const s = (n.getY(i) > 0.5 ? 0 : Math.abs(n.getX(i)) > 0.5 ? 0.13 : 0.24) + (n.getY(i) < -0.5 ? 0.12 : 0) + (tint[k] || 0) * 0.8 + (k === 'floor' ? 0.09 : 0);
      const f = (dark?bg.clone().lerp(new T.Color('#a2b3cb'),.19):bg.clone()).lerp(new T.Color(dark ? '#080b12' : '#33424a'), Math.max(0,Math.min(1,s*(dark?2.6:1.4))));
      if (s <= 0) f.lerp(new T.Color('#fff'), dark ? 0.09 : 0.5);
      c.setXYZ(i, f.r, f.g, f.b);
    }
    c.needsUpdate = true;
  }
  emitters.forEach(f=>f.visible=isLit);
  S.traverse(o => { if (o.isLight) o.visible = isLit; });
  draw();
}
function draw() {
  const w = el.clientWidth, h = el.clientHeight, eyeMode = mode !== 'above'; if (!w || !h) return;
  R.setSize(w, h); cam.aspect = w / h;
  const open = mode === 'free' ? freeOpen : new Set(offWay ? stops.find(x => x.st === offWay).opened : (area.routes.find(r => r.kind === 'main') || {}).opened);
  if (mode !== 'free') for (const inter of area.interactives) {
    if (inter.atStop) {
      const st = stops.find(x => x.st.id === inter.atStop);
      if (st && st.s !== null && !offWay && pos >= st.s - 0.1) rules.use(inter, open);
    }
  }
  updateSwitches(open);
  if (mode !== 'free') moving.step(open);
  stateful.forEach(x => {
    if (x.state === 'closed') moving.place(x.pieceId, x.o);
    x.o.visible = (x.state === 'open') === (open.has(x.pieceId) && !moving.isMoving(x.pieceId));
  });
  lifts.forEach(l => moving.place(l.id, l.o));
  near.forEach(o => o.visible = eyeMode);
  routeLines.forEach(r => r.l.visible = !eyeMode && (r.kind === 'main' || secrets));
  xr.forEach(o => o.visible = secrets && !eyeMode);
  if (mode === 'free') {
    cam.fov = w < h ? 86 : 70;
    const [x, y, z] = body.feet;
    cam.position.set(x, y + EYE, z);
    cam.lookAt(cam.position.clone().add(facing()));
  } else if (eyeMode) {
    cam.fov = w < h ? 86 : 70;
    const e = (offWay ? V(offWay.at) : spot(pos)).add(new T.Vector3(0, EYE, 0));
    let a = offWay ? V(offWay.look) : spot(pos + 4).add(new T.Vector3(0, EYE - 0.2, 0));
    if (!offWay) stops.forEach(({ st, s }) => { if (s !== null) { const k = Math.max(0, 1 - Math.abs(pos - s) / 4); a.lerp(V(st.look), k*k*(3-2*k)); } });
    const g = a.sub(e).normalize(), y = Math.atan2(g.x, g.z) + ly, p = Math.max(-1.5, Math.min(1.5, Math.asin(Math.max(-1, Math.min(1, g.y))) + lp));
    cam.position.copy(e); cam.lookAt(e.x + Math.sin(y)*Math.cos(p), e.y + Math.sin(p), e.z + Math.cos(y)*Math.cos(p));
  } else {
    cam.fov = 38; const d = dist * Math.max(1.23, 1.32 * h / w);
    cam.position.set(target.x + Math.sin(yaw)*Math.cos(pitch)*d, target.y + Math.sin(pitch)*d, target.z + Math.cos(yaw)*Math.cos(pitch)*d);
    cam.lookAt(target);
  }
  cam.updateProjectionMatrix(); R.render(S, cam);
  stops.forEach(({ st }, i) => {
    const v = V(st.at).add(new T.Vector3(0, 1, 0)).project(cam);
    const show = !hidePins && !eyeMode && v.z < 1 && (secrets || st.kind !== 'secret');
    pins[i].style.display = show ? '' : 'none';
    if (show) pins[i].style.transform = 'translate(' + ((v.x+1)/2*w) + 'px,' + ((1-v.y)/2*h) + 'px)';
  });
  badges.forEach(({ inter, b }) => {
    const v = V(inter.at).add(new T.Vector3(0, 1.3, 0)).project(cam);
    const show = !hidePins && !eyeMode && v.z < 1 && (secrets || inter.tag !== 'secret');
    b.style.display = show ? '' : 'none';
    if (show) b.style.transform = 'translate(' + ((v.x+1)/2*w) + 'px,' + ((1-v.y)/2*h) + 'px)';
  });
  notePins.forEach(({ note, p }) => {
    const v = V(note.point).project(cam);
    const show = !hidePins && v.z >= -1 && v.z < 1;
    p.style.display = show ? '' : 'none';
    if (show) p.style.transform = 'translate(' + ((v.x+1)/2*w) + 'px,' + ((1-v.y)/2*h) + 'px)';
  });
}
function renderNotes() {
  notePins.forEach(x => x.p.remove());
  notePins = notes.map((note, i) => {
    const p = document.createElement('button'); p.className = 'npin'; p.textContent = 'N' + (i+1); p.title = note.text;
    el.append(p); return { note, p };
  });
  $('notesList').innerHTML = notes.length ? notes.map((n, i) => '<div class="note-item"><div class="note-meta">N' + (i+1) + ' · ' + text(n.pieceId || 'spot') + ' [' + text(n.point.join(', ')) + ']</div><div>' + text(n.text) + '</div></div>').join('') : '<div class="note-meta">Click or tap a spot on the sketch to leave a note.</div>';
  draw();
}
function formatNotes() {
  const out = ['# Notes for ' + area.title + ' (' + area.id + ')'];
  for (const n of notes) out.push('', '- [open] ' + n.id + ' (piece: ' + (n.pieceId || '(none)') + ', point: [' + n.point.join(', ') + '])', '  note: ' + n.text, '  view: ' + n.camera.mode + ' from [' + n.camera.position.join(', ') + '] looking at [' + n.camera.lookAt.join(', ') + ']');
  return out.join('\\n');
}
$('copyNotes').onclick = async () => {
  const txt = formatNotes();
  try { await navigator.clipboard.writeText(txt); } catch { const ta = document.createElement('textarea'); ta.value = txt; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  $('copyNotes').textContent = 'Copied'; setTimeout(() => $('copyNotes').textContent = 'Copy notes', 1500);
};
$('draftCancel').onclick = () => { draftPick = null; $('draft').classList.remove('on'); };
$('draft').onsubmit = e => {
  e.preventDefault(); const text = $('draftText').value.trim(); if (!draftPick || !text) return;
  notes.push({ id: 'n-' + (notes.length + 1), createdAt: new Date().toISOString(), text, status: 'open', ...draftPick });
  try { localStorage.setItem(nKey, JSON.stringify(notes)); } catch {}
  draftPick = null; $('draftText').value = ''; $('draft').classList.remove('on'); renderNotes();
};
function pickSpot(cx, cy) {
  const rect = R.domElement.getBoundingClientRect();
  ray.setFromCamera(new T.Vector2((cx - rect.left) / rect.width * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1), cam);
  const hits = ray.intersectObjects(shapes.filter(s => s.o.visible && s.m.visible).map(s => s.m), false);
  if (!hits.length) return;
  const h = hits[0], dir = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  draftPick = {
    point: [r2(h.point.x), r2(h.point.y), r2(h.point.z)],
    pieceId: h.object.userData.pieceId || undefined,
    camera: { mode: mode === 'above' ? 'above' : 'walk', position: [r2(cam.position.x), r2(cam.position.y), r2(cam.position.z)], lookAt: mode === 'above' ? [r2(target.x), r2(target.y), r2(target.z)] : [r2(cam.position.x + dir.x * 8), r2(cam.position.y + dir.y * 8), r2(cam.position.z + dir.z * 8)] }
  };
  $('draftMeta').textContent = (draftPick.pieceId || 'Spot') + ' [' + draftPick.point.join(', ') + ']';
  $('draft').classList.add('on'); $('draftText').focus();
}
function mark(i) { sel = i; [...$('list').children].forEach((l, k) => l.classList.toggle('on', k === i)); pins.forEach((p, k) => p.classList.toggle('on', k === i)); }
function pick(i) { mark(i); const entry = stops[i]; ly = lp = 0; offWay = entry.s === null ? entry.st : null; if (entry.s !== null) pos = entry.s; $('s').value = pos / total * 1000; setMode('walk'); }
function setMode(m) { mode = m; held.clear(); $('practice').textContent=''; $('hint').textContent = ''; $('free').setAttribute('aria-pressed', m === 'free'); if (m !== 'free') document.exitPointerLock?.(); $('above').setAttribute('aria-pressed', m === 'above'); $('walk').setAttribute('aria-pressed', m === 'walk'); ly = lp = 0; paint(); }
$('above').onclick = () => setMode('above'); $('walk').onclick = () => setMode('walk');

// Walking freely, with the player's size, step and jump. Switches stay used after a return to the start.
const START = mainR ? mainR.points[0] : [0, 0, 0], held = new Set(), freeOpen = new Set();
const LOWEST = Math.min(...expanded.boxes.map(b => b.bounds[2]));
const KEYS = { KeyW: 'w', ArrowUp: 'w', KeyS: 's', ArrowDown: 's', KeyA: 'a', ArrowLeft: 'a', KeyD: 'd', ArrowRight: 'd', Space: 'jump' };
let body, freeYaw = 0, freePitch = 0, last = 0, note = '', releasedForNote = false;
function facing() { return new T.Vector3(Math.sin(freeYaw)*Math.cos(freePitch), Math.sin(freePitch), Math.cos(freeYaw)*Math.cos(freePitch)); }
function toStart() {
  practice.interrupt();
  body = { feet: [...START], rise: 0, grounded: false };
  const look = area.stops[0]?.look ?? pts[1]?.toArray() ?? [0, 0, 1];
  const d = V(look).sub(V(START)).sub(new T.Vector3(0, EYE, 0)).normalize();
  freeYaw = Math.atan2(d.x, d.z); freePitch = Math.asin(d.y);
}
function solidNow() {
  const open = moving.settled(freeOpen);
  return [...expanded.boxes.filter(b => b.solid && (b.state === undefined || (b.state === 'open') === open.has(b.pieceId))).map(b => b.bounds), ...play.platforms()];
}
const inReach = () => usableFrom(body.feet, cam.position.toArray(), facing().toArray(), play.usable(freeOpen), solidNow());
function use() {
  const found = inReach(); if (!found) return;
  if (found.inter.kind === 'lift') practice.interrupt();
  note = play.use(found.inter, freeOpen);
}
function frame(now) {
  if (mode !== 'free') return;
  const seconds = (now - last) / 1000; last = now;
  const f = held.has('w') - held.has('s'), side = held.has('d') - held.has('a'), n = Math.hypot(f, side) || 1;
  const move = [(Math.sin(freeYaw)*f - Math.cos(freeYaw)*side) / n, (Math.cos(freeYaw)*f + Math.sin(freeYaw)*side) / n];
  const before = body;
  body = stepWalker(body, { move, jump: held.has('jump'), climb: f }, solidNow(), expanded.ladders, report.player, seconds);
  practice.step(before,body);
  const status=practice.status();
  if($('practice').textContent!==status) $('practice').textContent=status;
  const played = play.step(body.feet, freeOpen, seconds);
  body.feet = played.feet;
  if (played.used.length) note = played.used.at(-1).action;
  if (body.feet[1] < LOWEST - 15) { note = 'You fell out of the level near ' + body.feet[0].toFixed(1) + ', ' + body.feet[2].toFixed(1) + '. Back at the start.'; toStart(); }
  draw();
  const found = inReach();
  $('hint').textContent = found ? 'E: ' + found.inter.label : note || (document.pointerLockElement === el ? '' : 'Click to capture the mouse · ') + 'WASD move · Space jump · E use · N note · R return · Shift+R reset doors · Esc leave';
  requestAnimationFrame(frame);
}
// Refused when the page is embedded or was just released. Dragging still looks around.
const captureMouse = () => el.requestPointerLock?.()?.catch?.(() => {});
$('free').onclick = () => { if (mode === 'free') return; if (!body) toStart(); moving.step(freeOpen); setMode('free'); $('free').blur(); captureMouse(); last = performance.now(); requestAnimationFrame(frame); };
addEventListener('keydown', e => {
  if (mode !== 'free' || e.target.closest?.('input') || e.ctrlKey || e.metaKey) return;
  if (KEYS[e.code]) { held.add(KEYS[e.code]); note = ''; }
  else if (e.repeat) return;
  else if (e.code === 'Escape') setMode('walk');
  else if (e.code === 'KeyE') use();
  else if (e.code === 'KeyC') practice.save(body,freeYaw,freePitch,freeOpen);
  else if (e.code === 'KeyV') {
    const saved=practice.retry(freeOpen);
    if(saved){ held.clear(); note=''; body=saved.body; moving.step(freeOpen); freeYaw=saved.yaw; freePitch=saved.pitch; }
  }
  else if (e.code === 'KeyR') { if (e.shiftKey) { freeOpen.clear(); moving.step(freeOpen); } note = e.shiftKey ? 'Back at the start. All doors closed.' : 'Back at the start. Doors stay as you left them.'; toStart(); }
  else if (e.code === 'KeyN') { held.clear(); releasedForNote = document.pointerLockElement === el; document.exitPointerLock?.(); const b = el.getBoundingClientRect(); pickSpot(b.left + b.width/2, b.top + b.height/2); }
  else return;
  e.preventDefault();
});
addEventListener('keyup', e => held.delete(KEYS[e.code]));
addEventListener('blur', () => held.clear());
// The browser handles Escape itself while the mouse is captured, so losing the capture is the signal.
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === el;
  if (locked && mode !== 'free') document.exitPointerLock();
  else if (!locked && mode === 'free' && !releasedForNote) setMode('walk');
  releasedForNote = false;
});
function turn(dx, dy) { freeYaw -= dx*0.0025; freePitch = Math.max(-1.5, Math.min(1.5, freePitch - dy*0.0025)); }
document.addEventListener('mousemove', e => { if (mode === 'free' && document.pointerLockElement === el) turn(e.movementX, e.movementY); });

$('light').onclick = () => { isLit = !isLit; $('light').setAttribute('aria-pressed', isLit); paint(); };
$('xray').onclick = () => { secrets = !secrets; $('xray').setAttribute('aria-pressed', secrets); draw(); };
$('s').oninput = e => { offWay = null; pos = e.target.value / 1000 * total; ly = lp = 0; let n = 0; stops.forEach((x, i) => { if (x.s !== null && x.s <= pos + 0.5) n = i; }); mark(n); mode === 'walk' ? draw() : setMode('walk'); };
el.onpointerdown = e => { if (mode === 'free' && document.pointerLockElement === el) return; if (e.target.className?.includes?.('pin')) return; drag = [e.clientX, e.clientY]; tap = { m: 0, b: e.button }; el.setPointerCapture(e.pointerId); };
el.onpointermove = e => { if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; drag = [e.clientX, e.clientY]; if (tap) tap.m += Math.hypot(dx, dy); if (mode === 'free') turn(dx * 2, dy * 2); else if (mode === 'walk') { ly -= dx*0.005; lp -= dy*0.005; } else { yaw -= dx*0.006; pitch = Math.max(0.05, Math.min(1.5, pitch + dy*0.005)); } draw(); };
el.onpointerup = el.onpointercancel = e => { const ok = e.type === 'pointerup' && tap && tap.b <= 0 && tap.m <= 6; drag = null; tap = null; if (ok && params.get('shot') !== '1') if (mode === 'free') captureMouse(); else pickSpot(e.clientX, e.clientY); };
el.addEventListener('wheel', e => { if (mode !== 'above') return; e.preventDefault(); dist = Math.max(18, Math.min(120, dist * (1 + e.deltaY * 0.001))); draw(); }, { passive: false });

// Apply URL view or custom note camera parameters for headless screenshot capture
const camParam = params.get('cam');
if (camParam) {
  try {
    const c = JSON.parse(camParam);
    mode = c.mode || 'above';
    if (c.mode === 'above' && c.orbit) {
      ({ yaw, pitch, dist } = { yaw, pitch, dist, ...c.orbit });
      if (c.orbit.target) target = V(c.orbit.target);
    } else if (c.mode === 'walk' && c.walk) {
      if (c.walk.stopId) { const f = stops.find(x => x.st.id === c.walk.stopId); offWay = f ? f.st : null; }
      else { offWay = null; pos = (c.walk.progress || 0) * total; }
      ly = c.walk.lookYaw || 0; lp = c.walk.lookPitch || 0;
    }
  } catch {}
}
const viewId = params.get('view');
const viewDef = viewId ? (area.views || []).find(v => v.id === viewId) : null;
if (viewDef) {
  if (viewDef.lit !== undefined) isLit = viewDef.lit;
  if (viewDef.secrets !== undefined) secrets = viewDef.secrets;
  if (viewDef.orbit) { ({ yaw, pitch, dist } = { yaw, pitch, dist, ...viewDef.orbit }); if (viewDef.orbit.target) target = V(viewDef.orbit.target); }
  if (viewDef.stop) { const idx = stops.findIndex(x => x.st.id === viewDef.stop); if (idx >= 0) pick(idx); }
  mode = viewDef.mode;
}
$('light').setAttribute('aria-pressed', isLit);
$('xray').setAttribute('aria-pressed', secrets);
mark(sel); renderNotes(); setMode(mode);
new ResizeObserver(draw).observe(el);
</script></body></html>`;
}
