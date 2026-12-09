"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { Placement, Site, buildingRotation, footprintOnSite, heightAt, rotY } from "@/lib/site";
import { Layout, OVERHANG, PARTITION, RoomKind, Side, WALL, Wing, exteriorSides, garageRect, wallTop } from "@/lib/massing";

/** "bryla" – widok z zewnątrz; liczba – przekrój poziomy danej kondygnacji. */
export type ViewMode = "bryla" | number;

export const KIND_COLORS: Record<RoomKind, string> = {
  dzienna: "#e9c98b",
  nocna: "#a9c4e4",
  sanitarna: "#8fd0c4",
  komunikacja: "#e4e0d6",
  techniczna: "#cdb9a3",
};
export const KIND_LABELS: Record<RoomKind, string> = {
  dzienna: "Strefa dzienna",
  nocna: "Strefa nocna",
  sanitarna: "Łazienki i WC",
  komunikacja: "Komunikacja",
  techniczna: "Gospodarcze",
};

const PLAN_CUT = 1.1; // wysokość przekroju poziomego

interface Opening { side: Side; line: number; a: number; b: number; sill: number; height: number; door: boolean; gate?: boolean; floor: number }

export default function MassingViewer({ layout, view }: { layout: Layout; view: ViewMode }) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; group: THREE.Group | null; fitKey: string; ground: THREE.Mesh;
  } | null>(null);

  // scena, renderer i pętla renderowania – raz
  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);
    const labels = new CSS2DRenderer();
    labels.domElement.style.position = "absolute";
    labels.domElement.style.inset = "0";
    labels.domElement.style.pointerEvents = "none";
    el.appendChild(labels.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#eef1ec");
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 4;
    controls.maxDistance = 150;

    scene.add(new THREE.HemisphereLight(0xffffff, 0xaab3a2, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-18, 30, 22); // od południowego zachodu
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, near: 1, far: 100 });
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(80, 64), new THREE.MeshLambertMaterial({ color: "#dfe7d8" }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    ground.receiveShadow = true;
    scene.add(ground);

    ctx.current = { scene, camera, controls, group: null, fitKey: "", ground };

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      renderer.setSize(w, h);
      labels.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      controls.update();
      renderer.render(scene, camera);
      labels.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      if (ctx.current?.group) disposeGroup(ctx.current.group);
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
      renderer.dispose();
      el.innerHTML = "";
      ctx.current = null;
    };
  }, []);

  // zawartość – przy każdej zmianie bryły lub widoku
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    if (c.group) {
      c.scene.remove(c.group);
      disposeGroup(c.group);
    }
    const group = buildModel(layout, view);
    c.scene.add(group);
    c.group = group;
    c.ground.visible = !layout.massing.site;

    const W = layout.metrics.totalWidth;
    const D = layout.massing.depth;
    const H = layout.metrics.ridgeHeight;
    const key = `${layout.massing.shape}|${Math.round(W)}|${Math.round(D)}|${layout.massing.gardenFacing ?? "S"}|${layout.massing.site?.info.id ?? ""}|${view === "bryla" ? "b" : "p"}`;
    if (key !== c.fitKey) {
      c.fitKey = key;
      // z zapasem na różę wiatrów; na działce trochę dalej, żeby było widać jej granice
      const size = Math.max(W, D, H * 1.5) * (layout.massing.site ? 1.6 : 1.15) + 2;
      if (view === "bryla") c.camera.position.set(size * 0.95, H * 0.7 + size * 0.55, size * 1.25);
      else {
        const y = typeof view === "number" ? layout.floors[view]?.y ?? 0 : 0;
        c.camera.position.set(size * 0.25, y + size * 1.35, size * 0.75);
      }
      c.controls.target.set(0, view === "bryla" ? H * 0.35 : (typeof view === "number" ? layout.floors[view]?.y ?? 0 : 0), 0);
      c.controls.update();
    }
  }, [layout, view]);

  return <div ref={host} className="relative h-[460px] w-full overflow-hidden rounded-xl border border-line sm:h-[540px]" />;
}

function disposeGroup(g: THREE.Object3D) {
  const mats = new Set<THREE.Material>();
  g.traverse((o) => {
    if (o instanceof CSS2DObject) o.element.remove();
    if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
      o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m));
    }
  });
  mats.forEach((m) => { (m as THREE.MeshBasicMaterial).map?.dispose(); m.dispose(); });
}

// ---------------------------------------------------------------------------

function buildModel(layout: Layout, view: ViewMode): THREE.Group {
  const m = layout.massing;
  const ws = layout.wings;
  const group = new THREE.Group();
  group.position.set(-layout.metrics.totalWidth / 2, 0, -m.depth / 2);

  const mat = {
    wall: new THREE.MeshLambertMaterial({ color: "#f3efe6" }),
    wallCut: new THREE.MeshLambertMaterial({ color: "#5d6460" }),
    plinth: new THREE.MeshLambertMaterial({ color: "#7d827c" }),
    roof: new THREE.MeshLambertMaterial({ color: "#4f555b", side: THREE.DoubleSide }),
    flatRoof: new THREE.MeshLambertMaterial({ color: "#8f9590" }),
    glass: new THREE.MeshLambertMaterial({ color: "#3b5568", transparent: true, opacity: 0.85 }),
    frame: new THREE.MeshLambertMaterial({ color: "#3a3d40" }),
    door: new THREE.MeshLambertMaterial({ color: "#7a5236" }),
    gate: new THREE.MeshLambertMaterial({ color: "#9aa0a6" }),
    partition: new THREE.MeshLambertMaterial({ color: "#8b918b" }),
    slab: new THREE.MeshLambertMaterial({ color: "#c9ccc4" }),
    kinds: Object.fromEntries(Object.entries(KIND_COLORS).map(([k, c]) => [k, new THREE.MeshLambertMaterial({ color: c })])) as unknown as Record<RoomKind, THREE.Material>,
  };

  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, material: THREE.Material, shadow = true) => {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    if (w <= 0.001 || h <= 0.001 || d <= 0.001) return;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  const label = (html: string, x: number, y: number, z: number, cls: string) => {
    const div = document.createElement("div");
    div.className = cls;
    div.innerHTML = html;
    const o = new CSS2DObject(div);
    o.position.set(x, y, z);
    group.add(o);
  };

  const top = wallTop(m);
  const plan = typeof view === "number";
  const shownFloors = plan ? layout.floors.filter((f) => f.index <= (view as number)) : layout.floors;

  // otwory okienne i drzwiowe ze wszystkich pomieszczeń
  const openings: Opening[] = [];
  for (const f of layout.floors) {
    for (const r of f.rooms) {
      for (const w of r.windows) {
        const line = w.side === "N" ? r.z0 - WALL : w.side === "S" ? r.z1 + WALL : w.side === "W" ? r.x0 - WALL : r.x1 + WALL;
        openings.push({ side: w.side, line, a: w.center - w.width / 2, b: w.center + w.width / 2, sill: w.sill, height: w.height, door: false, floor: f.index });
      }
      if (f.index === 0 && r.name === "Wiatrołap") {
        const side = r.exterior.includes("N") ? "N" : r.exterior[0];
        if (side) {
          const horiz = side === "N" || side === "S";
          const c = horiz ? (r.x0 + r.x1) / 2 : (r.z0 + r.z1) / 2;
          const line = side === "N" ? r.z0 - WALL : side === "S" ? r.z1 + WALL : side === "W" ? r.x0 - WALL : r.x1 + WALL;
          openings.push({ side, line, a: c - 0.55, b: c + 0.55, sill: 0, height: 2.2, door: true, floor: 0 });
        }
      }
    }
  }

  // ściany zewnętrzne z otworami
  for (const w of ws) {
    for (const side of exteriorSides(ws, w)) {
      for (const f of shownFloors) {
        const y0 = f.y;
        const fullTop = f.attic ? top : f.y + m.storeyHeight;
        const y1 = plan && f.index === view ? f.y + PLAN_CUT : Math.min(fullTop, top);
        const material = plan && f.index === view ? mat.wallCut : mat.wall;
        const ops = openings.filter((o) => o.floor === f.index && o.side === side && Math.abs(o.line - sideLine(w, side)) < 0.02);
        wallWithOpenings(w, side, y0, y1, ops, material);
      }
    }
  }

  // garaż: ściany (bez ściany przy domu), brama od strony wejścia, stropodach
  const g = garageRect(m);
  if (g) {
    const gw: Wing = { ...g, axis: "x", primaryDir: 1 };
    const gTop = plan ? PLAN_CUT : 2.9;
    const material = plan && view === 0 ? mat.wallCut : mat.wall;
    const gateW = (m.garage ?? 1) >= 2 ? 5 : 2.6;
    const cx = (g.x0 + g.x1) / 2;
    wallWithOpenings(gw, "N", 0, gTop, [{ side: "N", line: g.z0, a: cx - gateW / 2, b: cx + gateW / 2, sill: 0, height: 2.3, door: true, gate: true, floor: 0 }], material);
    wallWithOpenings(gw, "E", 0, gTop, [], material);
    wallWithOpenings(gw, "S", 0, gTop, [], material);
    if (!plan) box(g.x0 - 0.1, 2.9, g.z0 - 0.1, g.x1 + 0.1, 3.2, g.z1 + 0.1, mat.flatRoof);
    box(g.x0, -0.25, g.z0, g.x1, -0.005, g.z1, mat.plinth, false);
  }

  function wallWithOpenings(w: Wing, side: Side, y0: number, y1: number, ops: Opening[], material: THREE.Material) {
    const horiz = side === "N" || side === "S";
    const [from, to] = horiz ? [w.x0, w.x1] : [w.z0, w.z1];
    const line = sideLine(w, side);
    const inward = side === "N" || side === "W" ? 1 : -1;
    const [c0, c1] = [Math.min(line, line + inward * WALL), Math.max(line, line + inward * WALL)];
    const piece = (a: number, b: number, ya: number, yb: number, mt: THREE.Material, inset = 0) => {
      const cc0 = c0 + inset, cc1 = c1 - inset;
      if (horiz) box(a, ya, cc0, b, yb, cc1, mt);
      else box(cc0, ya, a, cc1, yb, b, mt);
    };
    const sorted = [...ops].filter((o) => o.a < to && o.b > from).sort((p, q) => p.a - q.a);
    let cur = from;
    for (const o of sorted) {
      const a = Math.max(from, o.a), b = Math.min(to, o.b);
      piece(cur, a, y0, y1, material);
      const oTop = Math.min(y1, y0 + o.sill + o.height);
      if (o.sill > 0) piece(a, b, y0, Math.min(y1, y0 + o.sill), material);
      if (oTop < y1) piece(a, b, oTop, y1, material);
      const gy0 = y0 + o.sill;
      if (oTop > gy0) piece(a, b, gy0, oTop, o.gate ? mat.gate : o.door ? mat.door : mat.glass, WALL * 0.42);
      cur = b;
    }
    piece(cur, to, y0, y1, material);
  }

  // cokół
  for (const w of ws) box(w.x0 - 0.02, -0.25, w.z0 - 0.02, w.x1 + 0.02, -0.005, w.z1 + 0.02, mat.plinth, false);

  if (!plan) {
    // linia stropu między kondygnacjami
    for (const f of layout.floors.slice(1)) {
      for (const w of ws) box(w.x0 - 0.03, f.y - 0.06, w.z0 - 0.03, w.x1 + 0.03, f.y + 0.02, w.z1 + 0.03, mat.slab, false);
    }
    buildRoof(layout, group, mat, top);
    const tw = layout.metrics.totalWidth;
    label(`${fmtM(tw)} m`, tw / 2, 0.1, m.depth + 1.6, "massing-dim");
    label(`${fmtM(m.depth)} m`, tw + 1.6, 0.1, m.depth / 2, "massing-dim");
  } else {
    const fl = layout.floors[view as number];
    if (fl) {
      // posadzka kondygnacji poniżej przekroju i strop nad niższą kondygnacją
      for (const w of ws) box(w.x0, fl.y - 0.3, w.z0, w.x1, fl.y, w.z1, mat.slab, false);
      for (const r of fl.rooms) {
        const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0), mat.kinds[r.kind]);
        floorMesh.rotation.x = -Math.PI / 2;
        floorMesh.position.set((r.x0 + r.x1) / 2, fl.y + 0.02, (r.z0 + r.z1) / 2);
        floorMesh.receiveShadow = true;
        group.add(floorMesh);
        // ścianki działowe (bez krawędzi przy ścianach zewnętrznych)
        const edges: [Side, number, number, number, number][] = [
          ["N", r.x0, r.z0, r.x1, r.z0], ["S", r.x0, r.z1, r.x1, r.z1], ["W", r.x0, r.z0, r.x0, r.z1], ["E", r.x1, r.z0, r.x1, r.z1],
        ];
        for (const [s, ax, az, bx, bz] of edges) {
          if (r.exterior.includes(s)) continue;
          const h = PARTITION / 2;
          if (s === "N" || s === "S") box(ax, fl.y, az - h, bx, fl.y + PLAN_CUT * 0.9, az + h, mat.partition);
          else box(ax - h, fl.y, az, ax + h, fl.y + PLAN_CUT * 0.9, bz, mat.partition);
        }
        const area = fl.attic && r.counted !== r.area ? `${fmtM(r.counted)} m² <span>(${fmtM(r.area)})</span>` : `${fmtM(r.area)} m²`;
        const small = (r.x1 - r.x0) * (r.z1 - r.z0) < 8 || Math.min(r.x1 - r.x0, r.z1 - r.z0) < 1.9;
        label(small ? `<b>${shortName(r.name)}</b>` : `<b>${r.name}</b><br/>${area}`, (r.x0 + r.x1) / 2, fl.y + PLAN_CUT + 0.1, (r.z0 + r.z1) / 2, "massing-label");
      }
    }
  }

  // Budynek zawsze w środku sceny; działka i teren przesunięte tak, żeby budynek stał w swoim miejscu.
  // Obrót: strona ogrodowa (lokalnie +z) na stronę świata z briefu (+ dopasowanie do granic działki); północ zawsze w -z.
  const outer = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.rotation.y = buildingRotation(m);
  pivot.add(group);
  outer.add(pivot);
  const site = m.site;
  const terrain = site?.terrain ?? null;
  const pl = m.placement ?? { x: 0, z: 0, rot: 0 };
  // poziom posadzki parteru: najwyższy punkt terenu pod budynkiem (nic nie jest zakopane)
  const fp = site ? footprintOnSite(layout, pl) : [];
  const hb = site && terrain ? Math.max(...fp.flat().map(([x, z]) => heightAt(terrain, x, z))) + 0.15 : 0;
  const gy = (x: number, z: number) => (site && terrain ? heightAt(terrain, x + pl.x, z + pl.z) - hb : 0);

  if (site) {
    // podmurówka do terenu od niższej strony
    const rot = buildingRotation(m);
    const [cx, cz] = [layout.metrics.totalWidth / 2, m.depth / 2];
    const rects: [number, number, number, number][] = [...ws.map((w) => [w.x0, w.z0, w.x1, w.z1] as [number, number, number, number])];
    const g = garageRect(m);
    if (g) rects.push([g.x0, g.z0, g.x1, g.z1]);
    for (const [x0, z0, x1, z1] of rects) {
      const low = Math.min(...([[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as [number, number][]).map(([x, z]) => {
        const [u, v] = rotY(x - cx, z - cz, rot);
        return gy(u, v);
      }));
      if (low < -0.26) box(x0 - 0.02, low - 0.1, z0 - 0.02, x1 + 0.02, -0.25, z1 + 0.02, mat.plinth, false);
    }
    outer.add(siteGroup(site, pl, hb));
  }

  const R = Math.max(layout.metrics.totalWidth, m.depth) / 2;
  // róża wiatrów na gruncie: okrąg, kreski co 45°, strzałka północy i litery kierunków (zasłaniane przez bryłę)
  const Rc = R + 3;
  const lift = site ? 0.08 : 0.02;
  const ringPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 96; i++) {
    const t = (i / 96) * Math.PI * 2;
    const [x, z] = [Math.cos(t) * Rc, Math.sin(t) * Rc];
    ringPts.push(new THREE.Vector3(x, gy(x, z) + lift, z));
  }
  const compassMat = new THREE.LineBasicMaterial({ color: site ? "#ffffff" : "#8a9692" });
  outer.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts), compassMat));
  const ticks: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2;
    const [c, sn] = [Math.cos(t), Math.sin(t)];
    const len = i % 2 === 0 ? 0.9 : 0.45;
    for (const r of [Rc - len, Rc + len]) ticks.push(new THREE.Vector3(c * r, gy(c * r, sn * r) + lift, sn * r));
  }
  outer.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks), compassMat));
  const arrow = new THREE.Shape([new THREE.Vector2(0, -1.1), new THREE.Vector2(0.6, 0.5), new THREE.Vector2(0, 0.2), new THREE.Vector2(-0.6, 0.5)]);
  const north = new THREE.Mesh(new THREE.ShapeGeometry(arrow), new THREE.MeshBasicMaterial({ color: "#1f6f5c" }));
  north.rotation.x = -Math.PI / 2;
  north.position.set(0, gy(0, -Rc) + lift + 0.02, -Rc - 0.2);
  outer.add(north);
  const dirs: [string, string, number, number, boolean][] = [
    ["N", "północ", 0, -1, true],
    ["E", "wschód", 1, 0, false],
    ["S", "południe", 0, 1, false],
    ["W", "zachód", -1, 0, false],
  ];
  for (const [letter, word, dx, dz, main] of dirs) {
    const cv = document.createElement("canvas");
    cv.width = 256;
    cv.height = 160;
    const g2 = cv.getContext("2d")!;
    g2.textAlign = "center";
    g2.textBaseline = "middle";
    if (site) {
      g2.fillStyle = "rgba(255,255,255,0.85)";
      g2.beginPath();
      g2.roundRect(28, 8, 200, 148, 24);
      g2.fill();
    }
    g2.fillStyle = main ? "#1f6f5c" : "#3d4744";
    g2.font = "bold 96px system-ui, sans-serif";
    g2.fillText(letter, 128, 62);
    g2.font = "34px system-ui, sans-serif";
    g2.fillText(word, 128, 135);
    const tex = new THREE.CanvasTexture(cv);
    tex.anisotropy = 4;
    const sprite = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    sprite.rotation.x = -Math.PI / 2;
    const d = Rc + (dz < 0 ? 2.9 : 1.9);
    sprite.position.set(dx * d, gy(dx * d, dz * d) + lift + 0.1, dz * d);
    outer.add(sprite);
  }
  // obrys działki bez danych z ewidencji (osie świata, budynek na środku)
  if (m.plot && !site) {
    const [hx, hz] = [m.plot.width / 2, m.plot.depth / 2];
    const pts = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz], [-hx, -hz]].map(([x, z]) => new THREE.Vector3(x, 0.03, z));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: "#5f6b66", dashSize: 0.8, gapSize: 0.5 }));
    line.computeLineDistances();
    outer.add(line);
  }
  return outer;
}

/** Teren z ortofotomapą i granica działki; przesunięte tak, żeby budynek był w (0, 0, 0). */
function siteGroup(site: Site, pl: Placement, hb: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(-pl.x, -hb, -pl.z);
  const t = site.terrain;
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of site.polygon) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  if (t) [x0, x1, z0, z1] = [t.x0, t.x0 + (t.nx - 1) * t.step, t.z0, t.z0 + (t.nz - 1) * t.step];
  else [x0, x1, z0, z1] = [x0 - 25, x1 + 25, z0 - 25, z1 + 25];
  const [wx, wz] = [x1 - x0, z1 - z0];
  const geo = new THREE.PlaneGeometry(wx, wz, t ? t.nx - 1 : 1, t ? t.nz - 1 : 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(x0 + wx / 2, 0, z0 + wz / 2);
  if (t) {
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) pos.setY(k, t.h[k] ?? 0);
    geo.computeVertexNormals();
  }
  const material = new THREE.MeshLambertMaterial({ color: "#dfe7d8" });
  const ground = new THREE.Mesh(geo, material);
  ground.receiveShadow = true;
  g.add(ground);
  // ortofotomapa (EPSG:2180, góra obrazu = północ)
  const [cE, cN] = site.center;
  const bbox = [cE + x0, cN - z1, cE + x1, cN - z0].map((v) => v.toFixed(2)).join(",");
  const scale = 1024 / Math.max(wx, wz);
  const url = `/api/site/orto?bbox=${bbox}&w=${Math.round(wx * scale)}&h=${Math.round(wz * scale)}`;
  new THREE.TextureLoader().load(url, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    material.map = tex;
    material.color.set("#ffffff");
    material.needsUpdate = true;
  });
  // granica działki – po terenie
  const pts: THREE.Vector3[] = [];
  const n = site.polygon.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = site.polygon[i];
    const [bx, bz] = site.polygon[(i + 1) % n];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
    for (let k = 0; k < steps; k++) {
      const [x, z] = [ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps];
      pts.push(new THREE.Vector3(x, heightAt(t, x, z) + 0.12, z));
    }
  }
  if (pts.length) pts.push(pts[0].clone());
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: "#f97316" })));
  // słupki graniczne
  for (const [x, z] of site.polygon) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.8, 8), new THREE.MeshLambertMaterial({ color: "#f97316" }));
    post.position.set(x, heightAt(t, x, z) + 0.4, z);
    post.castShadow = true;
    g.add(post);
  }
  return g;
}

function shortName(n: string) {
  return n.length > 12 ? n.split(" ")[0] : n;
}

function fmtM(x: number) {
  return new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 }).format(x);
}

function sideLine(w: Wing, s: Side) {
  return s === "N" ? w.z0 : s === "S" ? w.z1 : s === "W" ? w.x0 : w.x1;
}

// ---------------------------------------------------------------------------
// Dach

type Mats = { roof: THREE.Material; flatRoof: THREE.Material; wall: THREE.Material };

function buildRoof(layout: Layout, group: THREE.Group, mat: Mats, top: number) {
  const m = layout.massing;
  const ws = layout.wings;
  const t = Math.tan((m.roofPitch * Math.PI) / 180);

  ws.forEach((w) => {
    const ext = exteriorSides(ws, w);
    const ax = w.axis;
    // wsp. lokalne: l – wzdłuż kalenicy, c – w poprzek
    const [l0, l1, c0, c1] = ax === "x" ? [w.x0, w.x1, w.z0, w.z1] : [w.z0, w.z1, w.x0, w.x1];
    const endSides: [Side, Side] = ax === "x" ? ["W", "E"] : ["N", "S"];
    const D = c1 - c0;
    const P = (l: number, y: number, c: number) => (ax === "x" ? new THREE.Vector3(l, y, c) : new THREE.Vector3(c, y, l));
    // koniec połączony z innym skrzydłem: dach wchodzi do kalenicy sąsiada
    const extend = (end: 0 | 1) => {
      if (ext.includes(endSides[end])) return OVERHANG;
      const other = ws.find((o) => o !== w && (o.axis !== ax));
      return other ? (other.axis === "x" ? other.z1 - other.z0 : other.x1 - other.x0) / 2 : 0;
    };
    const L0 = l0 - extend(0), L1 = l1 + extend(1);
    const C0 = c0 - OVERHANG, C1 = c1 + OVERHANG;
    const RT = 0.14; // grubość połaci – dach leży na murłacie, nie w płaszczyźnie ściany
    const eave = top - OVERHANG * t + RT;

    if (m.roofType === "plaski") {
      const g = new THREE.BoxGeometry(...(ax === "x" ? [l1 - l0 + 0.2, 0.35, D + 0.2] : [D + 0.2, 0.35, l1 - l0 + 0.2]) as [number, number, number]);
      const mesh = new THREE.Mesh(g, mat.flatRoof);
      const mid = P((l0 + l1) / 2, top + 0.175, (c0 + c1) / 2);
      mesh.position.copy(mid);
      mesh.castShadow = true;
      group.add(mesh);
      return;
    }

    const tris: THREE.Vector3[] = [];
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => tris.push(a, b, c, a, c, d);

    if (m.roofType === "jednospadowy") {
      const low = w.primaryDir > 0 ? C0 : C1; // niski okap od strony wejścia
      const high = w.primaryDir > 0 ? C1 : C0;
      const lowWall = w.primaryDir > 0 ? c0 : c1;
      const yAt = (c: number) => top + RT + Math.abs(c - lowWall) * t;
      quad(P(L0, yAt(low) - 2 * OVERHANG * t, low), P(L1, yAt(low) - 2 * OVERHANG * t, low), P(L1, yAt(high), high), P(L0, yAt(high), high));
      // ściany szczytowe (trójkąty) i wysoka ściana
      const hi = w.primaryDir > 0 ? c1 : c0;
      for (const end of [0, 1] as const) {
        if (!ext.includes(endSides[end])) continue;
        const l = end === 0 ? l0 : l1;
        prism(group, [[c0, top], [c1, top], [hi, top + D * t]], end === 0 ? l : l - WALL, end === 0 ? l + WALL : l, ax, mat.wall);
      }
      const inward = w.primaryDir > 0 ? -1 : 1;
      prism(group, [[hi, top], [hi + inward * WALL, top], [hi + inward * WALL, top + D * t], [hi, top + D * t]], l0, l1, ax, mat.wall);
    } else {
      const cm = (c0 + c1) / 2;
      const ridge = top + (D / 2) * t;
      const ridgeR = ridge + RT;
      const hip = m.roofType === "czterospadowy";
      // przy czterospadowym kalenica jest krótsza o połowę szerokości z każdej strony (tylko na końcach zewnętrznych)
      const hipEnd = (end: 0 | 1) => hip && ext.includes(endSides[end]);
      const half = (C1 - C0) / 2;
      let r0 = hipEnd(0) ? L0 + half : L0;
      let r1 = hipEnd(1) ? L1 - half : L1;
      if (r0 > r1) r0 = r1 = (r0 + r1) / 2;
      quad(P(L0, eave, C0), P(L1, eave, C0), P(r1, ridgeR, cm), P(r0, ridgeR, cm));
      quad(P(L1, eave, C1), P(L0, eave, C1), P(r0, ridgeR, cm), P(r1, ridgeR, cm));
      if (hipEnd(0)) tris.push(P(L0, eave, C1), P(L0, eave, C0), P(r0, ridgeR, cm));
      if (hipEnd(1)) tris.push(P(L1, eave, C0), P(L1, eave, C1), P(r1, ridgeR, cm));
      if (!hip) {
        for (const end of [0, 1] as const) {
          if (!ext.includes(endSides[end])) continue;
          const l = end === 0 ? l0 : l1;
          prism(group, [[c0, top], [c1, top], [cm, ridge]], end === 0 ? l : l - WALL, end === 0 ? l + WALL : l, ax, mat.wall);
        }
      }
    }
    const g = new THREE.BufferGeometry().setFromPoints(tris);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat.roof);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });
}

/** Graniastosłup o przekroju wielokąta wypukłego [c, y], rozciągnięty wzdłuż osi skrzydła od l0 do l1. */
function prism(group: THREE.Group, poly: [number, number][], l0: number, l1: number, axis: "x" | "z", material: THREE.Material) {
  const P = (l: number, c: number, y: number) => (axis === "x" ? new THREE.Vector3(l, y, c) : new THREE.Vector3(c, y, l));
  const pts: THREE.Vector3[] = [];
  for (let i = 1; i < poly.length - 1; i++) {
    pts.push(P(l0, poly[0][0], poly[0][1]), P(l0, poly[i][0], poly[i][1]), P(l0, poly[i + 1][0], poly[i + 1][1]));
    pts.push(P(l1, poly[0][0], poly[0][1]), P(l1, poly[i + 1][0], poly[i + 1][1]), P(l1, poly[i][0], poly[i][1]));
  }
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    pts.push(P(l0, a[0], a[1]), P(l1, a[0], a[1]), P(l1, b[0], b[1]), P(l0, a[0], a[1]), P(l1, b[0], b[1]), P(l0, b[0], b[1]));
  }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material instanceof THREE.MeshLambertMaterial ? doubleSided(material) : material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

const doubleCache = new WeakMap<THREE.MeshLambertMaterial, THREE.MeshLambertMaterial>();
function doubleSided(m: THREE.MeshLambertMaterial) {
  let d = doubleCache.get(m);
  if (!d) {
    d = m.clone();
    d.side = THREE.DoubleSide;
    doubleCache.set(m, d);
  }
  return d;
}
