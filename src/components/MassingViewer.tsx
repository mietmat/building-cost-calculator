"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { Placement, Site, buildingRotation, footprintOnSite, heightAt, rotY } from "@/lib/site";
import type { NeighborBuilding } from "@/lib/neighbors";
import { Grading, computeGrading, floorLevel } from "@/lib/grading";
import type { FloorPlan } from "@/lib/massing";
import { Layout, PARTITION, RoomKind, Side, WALL, Wing, exteriorSides, garageRect, gardenSide, overhangOf, wallTop } from "@/lib/massing";
import { Item, ItemKind, planInterior } from "@/lib/interior";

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
    renderer.localClippingEnabled = true;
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
    const key = `${layout.massing.shape}|${Math.round(W)}|${Math.round(D)}|${layout.massing.gardenFacing ?? "S"}|${layout.massing.site?.info.id ?? ""}${layout.massing.site?.context ? "+c" : ""}|${view === "bryla" ? "b" : "p"}`;
    if (key !== c.fitKey) {
      c.fitKey = key;
      // z zapasem na różę wiatrów; na działce trochę dalej, żeby było widać jej granice
      const size = Math.max(W, D, H * 1.5) * (layout.massing.site ? 1.6 : 1.15) + 2;
      if (view === "bryla") c.camera.position.set(size * 0.95, H * 0.7 + size * 0.55, size * 1.25);
      else {
        const y = typeof view === "number" ? floorAt(layout, view)?.y ?? 0 : 0;
        c.camera.position.set(size * 0.25, y + size * 1.35, size * 0.75);
      }
      c.controls.target.set(0, view === "bryla" ? H * 0.35 : (typeof view === "number" ? floorAt(layout, view)?.y ?? 0 : 0), 0);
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

  const gorski = m.style === "gorski";
  const mat = {
    wall: new THREE.MeshLambertMaterial({ color: gorski ? "#f6f5f1" : "#f3efe6" }),
    wallCut: new THREE.MeshLambertMaterial({ color: "#5d6460" }),
    plinth: new THREE.MeshLambertMaterial({ color: gorski ? "#9a978f" : "#7d827c" }),
    roof: new THREE.MeshLambertMaterial({ map: gorski ? seamTex() : tileTex(), color: "#ffffff", side: THREE.DoubleSide }),
    rail: new THREE.MeshLambertMaterial({ color: "#9fbfcc", transparent: true, opacity: 0.22, depthWrite: false }),
    timber: new THREE.MeshLambertMaterial({ color: "#a86f3c" }),
    stone: new THREE.MeshLambertMaterial({ map: stoneTex(), color: "#ffffff" }),
    concrete: new THREE.MeshLambertMaterial({ color: "#b3b1aa" }),
    lowerWall: new THREE.MeshLambertMaterial({ color: gorski ? "#b3b1aa" : "#e9e5dc" }),
    paving: new THREE.MeshLambertMaterial({ map: pavingTex(), color: "#ffffff" }),
    stripe: new THREE.MeshLambertMaterial({ color: "#f4f4f0" }),
    flatRoof: new THREE.MeshLambertMaterial({ color: gorski ? "#4f443c" : "#8f9590" }),
    glass: new THREE.MeshLambertMaterial({ color: "#3b5568", transparent: true, opacity: 0.85 }),
    frame: new THREE.MeshLambertMaterial({ color: "#3a3d40" }),
    door: new THREE.MeshLambertMaterial({ color: "#7a5236" }),
    gate: new THREE.MeshLambertMaterial({ color: "#9aa0a6" }),
    partition: new THREE.MeshLambertMaterial({ color: "#8b918b" }),
    slab: new THREE.MeshLambertMaterial({ color: "#c9ccc4" }),
    wood: new THREE.MeshLambertMaterial({ map: woodTex(), color: "#ffffff" }),
    soffit: new THREE.MeshLambertMaterial({ color: gorski ? "#b88352" : "#d8c29d", side: THREE.DoubleSide }),
    trim: new THREE.MeshLambertMaterial({ color: "#3b3f44" }),
    post: new THREE.MeshLambertMaterial({ color: "#2f3236" }),
    terracePost: new THREE.MeshLambertMaterial({ color: gorski ? "#a86f3c" : "#2f3236" }),
    furniture: Object.fromEntries(Object.entries(FURN_COLORS).map(([k, c]) => [k, new THREE.MeshLambertMaterial({ color: c })])) as unknown as Record<ItemKind, THREE.Material>,
    doorLeaf: new THREE.MeshLambertMaterial({ color: "#a0784f" }),
    arc: new THREE.LineBasicMaterial({ color: "#6b726d" }),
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

  const furniture = (it: Item, y0: number, h: number) => {
    const m0 = mat.furniture[it.kind];
    if (it.kind === "bed") {
      box(it.x0, y0, it.z0, it.x1, y0 + h * 0.7, it.z1, mat.furniture.storage, false);
      box(it.x0 + 0.04, y0 + h * 0.7, it.z0 + 0.04, it.x1 - 0.04, y0 + h, it.z1 - 0.04, m0, false);
    } else if (it.kind === "table" || it.kind === "desk") {
      box(it.x0, y0 + h - 0.05, it.z0, it.x1, y0 + h, it.z1, m0, false);
      const l = 0.05;
      for (const [x, z] of [[it.x0 + l, it.z0 + l], [it.x1 - l, it.z0 + l], [it.x0 + l, it.z1 - l], [it.x1 - l, it.z1 - l]]) box(x - 0.03, y0, z - 0.03, x + 0.03, y0 + h - 0.05, z + 0.03, m0, false);
    } else box(it.x0, y0, it.z0, it.x1, y0 + h, it.z1, m0, false);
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
  // teren pod budynkiem w układzie bryły (0 = posadzka parteru)
  const site0 = m.site, terr0 = site0?.terrain ?? null, pl0 = m.placement ?? { x: 0, z: 0, rot: 0 };
  const grading = computeGrading(layout);
  const hb0 = grading?.hb ?? floorLevel(layout);
  const siteH = (x: number, z: number) => (grading ? grading.height(x, z) : terr0 ? heightAt(terr0, x, z) : 0);
  const rot0 = buildingRotation(m);
  const groundLocal = (x: number, z: number) => {
    if (!site0 || !terr0) return 0;
    const [u, v] = rotY(x - layout.metrics.totalWidth / 2, z - m.depth / 2, rot0);
    return siteH(u + pl0.x, v + pl0.z) - hb0;
  };
  const allFl = layout.lower ? [layout.lower, ...layout.floors] : layout.floors;
  const shownFloors = plan ? allFl.filter((f) => f.index <= (view as number)) : allFl;

  // otwory okienne i drzwiowe ze wszystkich pomieszczeń
  const openings: Opening[] = [];
  for (const f of allFl) {
    for (const r of f.rooms) {
      // garaż w kondygnacji w stoku: brama od odsłoniętej strony
      if (f.index === -1 && r.unheated && m.lower) {
        const side = m.lower.side;
        const horiz = side === "N" || side === "S";
        const c = horiz ? (r.x0 + r.x1) / 2 : (r.z0 + r.z1) / 2;
        const gw = Math.min((horiz ? r.x1 - r.x0 : r.z1 - r.z0) - 0.6, (m.garage ?? 1) >= 2 ? 5 : 2.6);
        const line = side === "N" ? r.z0 - WALL : side === "S" ? r.z1 + WALL : side === "W" ? r.x0 - WALL : r.x1 + WALL;
        if (r.exterior.includes(side)) openings.push({ side, line, a: c - gw / 2, b: c + gw / 2, sill: 0, height: 2.3, door: true, gate: true, floor: -1 });
      }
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
        const material = plan && f.index === view ? mat.wallCut : f.index === -1 ? mat.lowerWall : mat.wall;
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

  function entranceCanopy() {
    const d = openings.find((o) => o.door && !o.gate && o.floor === 0);
    if (!d) return;
    const dep = 1.4, y = 2.55;
    const [a, b] = [d.a - 0.7, d.b + 0.7];
    const out = d.side === "N" || d.side === "W" ? -1 : 1;
    const [c0, c1] = [Math.min(d.line, d.line + out * dep), Math.max(d.line, d.line + out * dep)];
    if (d.side === "N" || d.side === "S") {
      box(a, y, c0, b, y + 0.2, c1, mat.flatRoof);
      box(a + 0.02, y - 0.03, c0, b - 0.02, y, c1 - 0.02, mat.soffit, false);
    } else {
      box(c0, y, a, c1, y + 0.2, b, mat.flatRoof);
      box(c0, y - 0.03, a + 0.02, c1 - 0.02, y, b - 0.02, mat.soffit, false);
    }
  }

  // taras: deska, schodek, meble ogrodowe; zadaszony – słupy i dach
  const T = layout.terrace;
  if (T) {
    const horiz = T.side === "N" || T.side === "S";
    const deckMat = new THREE.MeshLambertMaterial({ map: deckTex(horiz ? [(T.x1 - T.x0) / 1, (T.z1 - T.z0) / 1] : [(T.z1 - T.z0) / 1, (T.x1 - T.x0) / 1], !horiz), color: "#ffffff" });
    // deska 10 cm nad terenem (teren w scenie leży tuż pod poziomem 0)
    const DY = 0.1;
    box(T.x0, -0.05, T.z0, T.x1, DY, T.z1, deckMat);
    const out = T.side === "S" || T.side === "E" ? 1 : -1;
    const edge = horiz ? (out > 0 ? T.z1 : T.z0) : out > 0 ? T.x1 : T.x0;
    // teren pod tarasem: na stoku taras na płycie i słupach, ze szklaną balustradą
    const under = [[T.x0, T.z0], [T.x1, T.z0], [T.x1, T.z1], [T.x0, T.z1], [(T.x0 + T.x1) / 2, (T.z0 + T.z1) / 2]].map(([x, z]) => groundLocal(x, z));
    const low = Math.min(...under);
    const elevated = low < -0.7;
    if (elevated) {
      box(T.x0, -0.3, T.z0, T.x1, -0.05, T.z1, mat.concrete);
      const railH = DY + 1.1;
      const rail = (x0: number, z0: number, x1: number, z1: number) => {
        box(x0, DY, z0, x1, railH, z1, mat.rail, false);
        box(Math.min(x0, x1) - 0.01, railH, Math.min(z0, z1) - 0.01, Math.max(x0, x1) + 0.01, railH + 0.04, Math.max(z0, z1) + 0.01, mat.post, false);
      };
      const e0 = edge - out * 0.05;
      if (horiz) {
        rail(T.x0, Math.min(e0, edge), T.x1, Math.max(e0, edge));
        for (const x of [T.x0, T.x1 - 0.05]) rail(x, T.z0, x + 0.05, T.z1);
      } else {
        rail(Math.min(e0, edge), T.z0, Math.max(e0, edge), T.z1);
        for (const z of [T.z0, T.z1 - 0.05]) rail(T.x0, z, T.x1, z + 0.05);
      }
      // słupy przy zewnętrznej krawędzi co ok. 4 m i skośne zastrzały do płyty
      const len0 = horiz ? T.x1 - T.x0 : T.z1 - T.z0;
      const n = Math.max(2, Math.ceil(len0 / 4) + 1);
      for (let i = 0; i < n; i++) {
        const l = (horiz ? T.x0 : T.z0) + 0.3 + ((len0 - 0.6) * i) / (n - 1);
        const c = edge - out * 0.9;
        const [x, z] = horiz ? [l, c] : [c, l];
        const gz = groundLocal(x, z) - 0.3;
        box(x - 0.2, gz, z - 0.2, x + 0.2, -0.3, z + 0.2, mat.concrete);
        if (i === 0 || i === n - 1) {
          const back = edge - out * Math.min(3, (horiz ? T.z1 - T.z0 : T.x1 - T.x0) - 0.3);
          const [bx, bz] = horiz ? [l, back] : [back, l];
          beam(group, new THREE.Vector3(x, Math.max(gz, -3) + 0.4, z), new THREE.Vector3(bx, -0.32, bz), 0.25, 0.25, mat.concrete);
        }
      }
    } else if (horiz) box(T.x0 + 0.3, -0.05, Math.min(edge, edge + out * 0.35), T.x1 - 0.3, 0.04, Math.max(edge, edge + out * 0.35), mat.plinth);
    else box(Math.min(edge, edge + out * 0.35), -0.05, T.z0 + 0.3, Math.max(edge, edge + out * 0.35), 0.04, T.z1 - 0.3, mat.plinth);
    // meble ogrodowe: stół z krzesłami bliżej domu, leżaki na końcu
    const len = horiz ? T.x1 - T.x0 : T.z1 - T.z0;
    const dep = horiz ? T.z1 - T.z0 : T.x1 - T.x0;
    const L0 = horiz ? T.x0 : T.z0;
    const wallC = horiz ? (out > 0 ? T.z0 : T.z1) : out > 0 ? T.x0 : T.x1;
    const at = (l0: number, l1: number, c0: number, c1: number, y0: number, y1: number, mt: THREE.Material) => {
      const [ca, cb] = [wallC + out * c0, wallC + out * c1];
      if (horiz) box(L0 + l0, y0, Math.min(ca, cb), L0 + l1, y1, Math.max(ca, cb), mt);
      else box(Math.min(ca, cb), y0, L0 + l0, Math.max(ca, cb), y1, L0 + l1, mt);
    };
    if (dep >= 2.6) {
      const tc = Math.min(len * 0.35, len - 1.5), td = Math.min(dep / 2, 2.2);
      at(tc - 0.9, tc + 0.9, td - 0.45, td + 0.45, DY + 0.68, DY + 0.74, mat.furniture.table);
      for (const dx of [-0.55, 0.55]) for (const side of [-1, 1]) at(tc + dx - 0.22, tc + dx + 0.22, td + side * 0.85 - 0.22, td + side * 0.85 + 0.22, DY, DY + 0.45, mat.furniture.chair);
      if (len > 6) for (const k of [0, 1]) at(len - 1.0 - k * 1.0 - 0.35, len - 1.0 - k * 1.0 + 0.35, dep - 2.2, dep - 0.3, DY, DY + 0.3, mat.furniture.sofa);
    }
    if (T.covered && !plan) {
      const roofY = m.storeyMode === "parterowy" ? Math.min(top - 0.35, 2.9) : m.storeyHeight - 0.2;
      const n = Math.max(2, Math.ceil(len / 4) + 1);
      for (let i = 0; i < n; i++) {
        const l = Math.min(len - 0.1, Math.max(0.1, (len * i) / (n - 1)));
        const pw = gorski ? 0.11 : 0.08;
        at(l - pw, l + pw, dep - 0.09 - 2 * pw, dep - 0.09, DY, roofY, mat.terracePost);
      }
      at(-0.1, len + 0.1, 0, dep + 0.1, roofY, roofY + 0.24, mat.flatRoof);
      at(0, len, 0, dep, roofY - 0.03, roofY, mat.soffit);
    }
  }

  // cokół (pod kondygnacją w stoku – niżej)
  const baseY = layout.lower ? -m.storeyHeight : 0;
  for (const w of ws) box(w.x0 - 0.02, baseY - 0.25, w.z0 - 0.02, w.x1 + 0.02, baseY - 0.005, w.z1 + 0.02, mat.plinth, false);
  // utwardzenia: parking, podjazd, plac przed garażem w stoku
  if (grading && !plan) {
    for (const p of grading.pads) {
      if (!(p.kind === "parking" || p.kind === "podjazd" || (p.kind === "dolna" && m.lower?.garage))) continue;
      const y0 = p.y0 + 0.17, y1 = (p.y1 ?? p.y0) + 0.17;
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(p.x0, y0, p.z0), new THREE.Vector3(p.x0, y1, p.z1), new THREE.Vector3(p.x1, y1, p.z1),
        new THREE.Vector3(p.x0, y0, p.z0), new THREE.Vector3(p.x1, y1, p.z1), new THREE.Vector3(p.x1, y0, p.z0),
      ]);
      geo.setAttribute("uv", new THREE.Float32BufferAttribute([p.x0, p.z0, p.x0, p.z1, p.x1, p.z1, p.x0, p.z0, p.x1, p.z1, p.x1, p.z0], 2));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat.paving);
      mesh.receiveShadow = true;
      group.add(mesh);
      if (p.kind === "parking") {
        // linie stanowisk co 2,6 m
        const n = Math.max(1, Math.round((p.x1 - p.x0) / 2.6));
        for (let i = 0; i <= n; i++) {
          const x = p.x0 + ((p.x1 - p.x0) * i) / n;
          box(x - 0.05, y0 + 0.005, p.z0 + 0.3, x + 0.05, y0 + 0.015, p.z1 - 0.3, mat.stripe, false);
        }
      }
    }
  }
  // styl górski: kamienne narożniki parteru (tam, gdzie nie ma okien)
  if (gorski && !plan) {
    const S = 0.95, P0 = 0.05;
    const hS = Math.min(m.storeyHeight, top) - 0.02;
    const inOther = (w: Wing, x: number, z: number) => ws.some((o) => o !== w && x >= o.x0 - 0.05 && x <= o.x1 + 0.05 && z >= o.z0 - 0.05 && z <= o.z1 + 0.05);
    for (const w of ws) {
      const ext = exteriorSides(ws, w);
      for (const [sx, sz] of [["W", "N"], ["E", "N"], ["E", "S"], ["W", "S"]] as [Side, Side][]) {
        if (!ext.includes(sx) || !ext.includes(sz)) continue;
        const x = sx === "W" ? w.x0 : w.x1, z = sz === "N" ? w.z0 : w.z1;
        if (inOther(w, x, z)) continue;
        const dx = sx === "W" ? 1 : -1, dz = sz === "N" ? 1 : -1;
        const near = openings.some((o) => o.floor === 0 && (
          (o.side === sz && Math.abs(o.line - sideLine(w, sz)) < 0.05 && Math.min(Math.abs(o.a - x), Math.abs(o.b - x), (o.a - x) * (o.b - x) < 0 ? 0 : 9) < S + 0.15) ||
          (o.side === sx && Math.abs(o.line - sideLine(w, sx)) < 0.05 && Math.min(Math.abs(o.a - z), Math.abs(o.b - z), (o.a - z) * (o.b - z) < 0 ? 0 : 9) < S + 0.15)));
        if (near) continue;
        box(Math.min(x - dx * P0, x + dx * S), -0.25, Math.min(z - dz * P0, z + dz * S), Math.max(x - dx * P0, x + dx * S), hS, Math.max(z - dz * P0, z + dz * S), mat.stone);
      }
    }
  }

  if (!plan) {
    // linia stropu między kondygnacjami
    for (const f of allFl.filter((x) => x.index > (layout.lower ? -1 : 0))) {
      for (const w of ws) box(w.x0 - 0.03, f.y - 0.06, w.z0 - 0.03, w.x1 + 0.03, f.y + 0.02, w.z1 + 0.03, mat.slab, false);
    }
    buildRoof(layout, group, mat, top);
    if (gorski) gableBalconies(layout, group, mat, top);
    if (m.storeyMode === "poddasze" && m.roofType !== "plaski" && m.roofType !== "jednospadowy") atticOpenings(layout, group, mat, top);
    if (m.fireplace) {
      const kom = planInterior(layout.floors[0], m).items.find((it) => it.name === "Kominek");
      if (kom) chimney(layout, group, mat, top, (kom.x0 + kom.x1) / 2, (kom.z0 + kom.z1) / 2);
    }
    entranceCanopy();
    const tw = layout.metrics.totalWidth;
    label(`${fmtM(tw)} m`, tw / 2, 0.1, m.depth + 1.6, "massing-dim");
    label(`${fmtM(m.depth)} m`, tw + 1.6, 0.1, m.depth / 2, "massing-dim");
  } else {
    const fl = floorAt(layout, view as number);
    if (fl) {
      // posadzka kondygnacji poniżej przekroju i strop nad niższą kondygnacją
      for (const w of ws) box(w.x0, fl.y - 0.3, w.z0, w.x1, fl.y, w.z1, mat.slab, false);
      const inter = planInterior(fl, m);
      for (const r of fl.rooms) {
        const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0), mat.kinds[r.kind]);
        floorMesh.rotation.x = -Math.PI / 2;
        floorMesh.position.set((r.x0 + r.x1) / 2, fl.y + 0.02, (r.z0 + r.z1) / 2);
        floorMesh.receiveShadow = true;
        group.add(floorMesh);
        if (r.unheated) {
          // garaż: ściana od strony domu
          const hh = PARTITION / 2;
          box(r.x0 - hh, fl.y, r.z0, r.x0 + hh, fl.y + PLAN_CUT * 0.9, r.z1, mat.partition);
        }
        const area = fl.attic && r.counted !== r.area ? `${fmtM(r.counted)} m² <span>(${fmtM(r.area)})</span>` : `${fmtM(r.area)} m²`;
        const small = (r.x1 - r.x0) * (r.z1 - r.z0) < 8 || Math.min(r.x1 - r.x0, r.z1 - r.z0) < 1.9;
        label(small ? `<b>${shortName(r.name)}</b>` : `<b>${r.name}</b><br/>${area}`, (r.x0 + r.x1) / 2, fl.y + PLAN_CUT + 0.1, (r.z0 + r.z1) / 2, "massing-label");
      }
      // ścianki działowe (bez ścian w otwartej strefie dziennej), drzwi z łukiem otwierania, meble
      const pt = fl.y + PLAN_CUT * 0.9, hh = PARTITION / 2;
      for (const q of inter.partitions) {
        if (q.axis === "x") box(q.a, fl.y, q.line - hh, q.b, pt, q.line + hh, mat.partition);
        else box(q.line - hh, fl.y, q.a, q.line + hh, pt, q.b, mat.partition);
      }
      for (const d of inter.doors) {
        const w = d.b - d.a;
        const hinge = d.hinge === "a" ? d.a : d.b;
        const along = d.hinge === "a" ? 1 : -1;
        const tip = d.line + d.into * w;
        if (d.axis === "x") box(hinge - 0.02, fl.y, Math.min(d.line, tip), hinge + 0.02, fl.y + 1.0, Math.max(d.line, tip), mat.doorLeaf, false);
        else box(Math.min(d.line, tip), fl.y, hinge - 0.02, Math.max(d.line, tip), fl.y + 1.0, hinge + 0.02, mat.doorLeaf, false);
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= 16; k++) {
          const ang = (k / 16) * (Math.PI / 2);
          const u = hinge + along * w * Math.cos(ang), v = d.line + d.into * w * Math.sin(ang);
          pts.push(d.axis === "x" ? new THREE.Vector3(u, fl.y + 0.04, v) : new THREE.Vector3(v, fl.y + 0.04, u));
        }
        group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat.arc));
      }
      for (const it of inter.items) furniture(it, fl.y, Math.min(it.h, PLAN_CUT * 0.85));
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
  const hb = grading?.hb ?? (site && terrain ? Math.max(...fp.flat().map(([x, z]) => heightAt(terrain, x, z))) + 0.15 : 0);
  const gy = (x: number, z: number) => (site && terrain ? siteH(x + pl.x, z + pl.z) - hb : 0);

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
      if (low < baseY - 0.26) box(x0 - 0.02, low - 0.1, z0 - 0.02, x1 + 0.02, baseY - 0.25, z1 + 0.02, mat.plinth, false);
    }
    const sg = siteGroup(site, pl, hb, grading);
    // rzut = przekrój poziomy: teren ponad płaszczyzną cięcia jest odcięty (widać rzut kondygnacji w stoku)
    if (plan) {
      const cutY = (floorAt(layout, view as number)?.y ?? 0) + PLAN_CUT;
      const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), cutY)];
      sg.traverse((o) => {
        const mm = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (mm && !Array.isArray(mm)) mm.clippingPlanes = clip;
      });
    }
    outer.add(sg);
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
function siteGroup(site: Site, pl: Placement, hb: number, grading: Grading | null): THREE.Group {
  const g = new THREE.Group();
  g.position.set(-pl.x, -hb, -pl.z);
  const t = site.terrain;
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of site.polygon) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  if (t) [x0, x1, z0, z1] = [t.x0, t.x0 + (t.nx - 1) * t.step, t.z0, t.z0 + (t.nz - 1) * t.step];
  else [x0, x1, z0, z1] = [x0 - 25, x1 + 25, z0 - 25, z1 + 25];
  const [wx, wz] = [x1 - x0, z1 - z0];
  // po niwelacji gęstsza siatka (krawędzie wypłaszczeń i skarp)
  const sx = grading ? Math.min(220, Math.ceil(wx / 0.8)) : t ? t.nx - 1 : 1;
  const sz = grading ? Math.min(220, Math.ceil(wz / 0.8)) : t ? t.nz - 1 : 1;
  const geo = new THREE.PlaneGeometry(wx, wz, sx, sz);
  geo.rotateX(-Math.PI / 2);
  geo.translate(x0 + wx / 2, 0, z0 + wz / 2);
  if (t) {
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) pos.setY(k, grading ? grading.height(pos.getX(k), pos.getZ(k)) : t.h[k] ?? 0);
    geo.computeVertexNormals();
  }
  const hAt = (x: number, z: number) => (grading ? grading.height(x, z) : heightAt(t, x, z));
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
      pts.push(new THREE.Vector3(x, hAt(x, z) + 0.12, z));
    }
  }
  if (pts.length) pts.push(pts[0].clone());
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: "#f97316" })));
  // słupki graniczne
  for (const [x, z] of site.polygon) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.8, 8), new THREE.MeshLambertMaterial({ color: "#f97316" }));
    post.position.set(x, hAt(x, z) + 0.4, z);
    post.castShadow = true;
    g.add(post);
  }
  // budynki sąsiadów (z ewidencji i modelu pokrycia terenu) – w zasięgu modelu terenu
  const nb = site.context?.buildings ?? [];
  const wallMat = new THREE.MeshLambertMaterial({ color: "#e8e3da" });
  const shedMat = new THREE.MeshLambertMaterial({ color: "#cfcac1" });
  const onSiteMat = new THREE.MeshLambertMaterial({ color: "#f3d9c4" });
  const roofMat = new THREE.MeshLambertMaterial({ color: "#8a5a4b", side: THREE.DoubleSide });
  const flatMat = new THREE.MeshLambertMaterial({ color: "#7d8288" });
  for (const b of nb) {
    if (b.box.x < x0 || b.box.x > x1 || b.box.z < z0 || b.box.z > z1) continue;
    g.add(neighborMesh(b, t, b.onSite ? onSiteMat : b.house ? wallMat : shedMat, b.pitched ? roofMat : flatMat));
  }
  return g;
}

function neighborMesh(b: NeighborBuilding, t: Site["terrain"], wall: THREE.Material, roofMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const base = t ? Math.min(...b.polygon.map(([x, z]) => heightAt(t, x, z))) : 0;
  const eave = b.eave ?? (b.house ? 3 : 2.6);
  const ridge = b.ridge ?? eave;
  const shape = new THREE.Shape(b.polygon.map(([x, z]) => new THREE.Vector2(x, -z)));
  const wallH = eave + 0.3;
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: wallH, bevelEnabled: false }), wall);
  body.geometry.rotateX(-Math.PI / 2);
  body.position.y = base - 0.3;
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  const top = base + eave;
  if (b.pitched && ridge - eave > 0.6) {
    // dach dwuspadowy nad prostokątem opisanym, kalenica wzdłuż dłuższego boku
    const { x, z, w, d, rot } = b.box;
    const along = w >= d;
    const [hl, hs] = [(along ? w : d) / 2 + 0.3, (along ? d : w) / 2 + 0.4];
    const P = (u: number, v: number, y: number) => {
      const [a, c] = along ? [u, v] : [v, u];
      const [px, pz] = rotY(a, c, rot);
      return new THREE.Vector3(x + px, y, z + pz);
    };
    const r1 = P(-hl, 0, base + ridge), r2 = P(hl, 0, base + ridge);
    const a1 = P(-hl, -hs, top - 0.15), a2 = P(hl, -hs, top - 0.15), b1 = P(-hl, hs, top - 0.15), b2 = P(hl, hs, top - 0.15);
    const tri = [a1, a2, r2, a1, r2, r1, b2, b1, r1, b2, r1, r2, a1, r1, b1, a2, b2, r2];
    const geo = new THREE.BufferGeometry().setFromPoints(tri);
    geo.computeVertexNormals();
    const roof = new THREE.Mesh(geo, roofMat);
    roof.castShadow = true;
    g.add(roof);
    // ściany szczytowe – zamknięcie pod dachem
    const gable = new THREE.BufferGeometry().setFromPoints([a1, b1, r1, a2, r2, b2]);
    gable.computeVertexNormals();
    g.add(new THREE.Mesh(gable, new THREE.MeshLambertMaterial({ color: (wall as THREE.MeshLambertMaterial).color, side: THREE.DoubleSide })));
  } else {
    const cap = new THREE.Mesh(new THREE.ShapeGeometry(shape), roofMat);
    cap.geometry.rotateX(-Math.PI / 2);
    cap.position.y = top + 0.01;
    g.add(cap);
  }
  return g;
}

const FURN_COLORS: Record<ItemKind, string> = {
  bed: "#f1ede4", storage: "#c8a57c", sofa: "#7f868c", table: "#b4865a", chair: "#6e5644",
  kitchen: "#f4f3ef", bath: "#ffffff", tech: "#b7bcc0", desk: "#b4865a", other: "#9aa29b",
};

function canvasTex(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 256): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  draw(cv.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Dachówka: 1 jednostka tekstury = 1 m; 3 rzędy, przesunięte co drugi. */
function tileTex() {
  return canvasTex((g, s) => {
    g.fillStyle = "#4d535a";
    g.fillRect(0, 0, s, s);
    const rows = 3, cols = 4, rh = s / rows, cw = s / cols;
    for (let i = 0; i < rows; i++) {
      const y = i * rh;
      const grad = g.createLinearGradient(0, y, 0, y + rh);
      grad.addColorStop(0, "#565d64");
      grad.addColorStop(0.85, "#474d53");
      grad.addColorStop(1, "#33373c");
      g.fillStyle = grad;
      g.fillRect(0, y, s, rh);
      g.fillStyle = "#3a3f44";
      for (let k = -1; k <= cols; k++) g.fillRect(k * cw + (i % 2) * (cw / 2), y, 2, rh);
    }
  });
}

/** Kostka brukowa, 1 jednostka = 1 m. */
function pavingTex() {
  return canvasTex((g, s) => {
    g.fillStyle = "#8e8c86";
    g.fillRect(0, 0, s, s);
    const n = 5;
    for (let i = 0; i < n; i++) for (let j = 0; j < n * 2; j++) {
      const c = 150 + ((i * 7 + j * 13) % 5) * 6;
      g.fillStyle = `rgb(${c},${c - 2},${c - 6})`;
      g.fillRect((j * s) / (n * 2) + ((i % 2) * s) / (n * 4) + 1, (i * s) / n + 1, s / (n * 2) - 2, s / n - 2);
    }
  });
}

/** Blacha na rąbek stojący (ciemny brąz): rąbki co 0,5 m wzdłuż spadku. */
function seamTex() {
  return canvasTex((g, s) => {
    g.fillStyle = "#4a3f37";
    g.fillRect(0, 0, s, s);
    for (let k = 0; k < 2; k++) {
      const x = (k * s) / 2;
      g.fillStyle = "#5c4f45";
      g.fillRect(x, 0, 3, s);
      g.fillStyle = "#3a312b";
      g.fillRect(x + 3, 0, 2, s);
    }
  });
}

/** Kamień łamany (okładzina narożników): mapowanie ok. 1 × 3 m na ścianę. */
function stoneTex() {
  const cv = document.createElement("canvas");
  cv.width = 128;
  cv.height = 384;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#8b857b";
  g.fillRect(0, 0, 128, 384);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < 384; y += 22 + rnd() * 10) {
    for (let x = -10; x < 128; x += 26 + rnd() * 18) {
      const w = 22 + rnd() * 18, h = 18 + rnd() * 10;
      const c = 175 + Math.floor(rnd() * 45);
      g.fillStyle = `rgb(${c},${c - 6},${c - 16})`;
      g.beginPath();
      g.moveTo(x + rnd() * 4, y + rnd() * 4);
      g.lineTo(x + w - rnd() * 4, y + rnd() * 5);
      g.lineTo(x + w - rnd() * 3, y + h - rnd() * 4);
      g.lineTo(x + rnd() * 5, y + h - rnd() * 3);
      g.closePath();
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Deska elewacyjna (pionowa), 1 jednostka = 1 m. */
function woodTex() {
  return canvasTex((g, s) => {
    g.fillStyle = "#a87a4f";
    g.fillRect(0, 0, s, s);
    const n = 8;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 3 === 0 ? "#9d7048" : i % 3 === 1 ? "#ad8157" : "#a4774d";
      g.fillRect((i * s) / n + 2, 0, s / n - 2, s);
      g.fillStyle = "#6f4c2f";
      g.fillRect((i * s) / n, 0, 2, s);
    }
  });
}

/** Deska tarasowa wzdłuż dłuższego boku. */
function deckTex(repeat: [number, number], rotate: boolean) {
  const t = canvasTex((g, s) => {
    g.fillStyle = "#9c7651";
    g.fillRect(0, 0, s, s);
    const n = 7;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? "#a77f58" : "#94704c";
      g.fillRect(0, (i * s) / n + 2, s, s / n - 3);
    }
  });
  t.repeat.set(rotate ? repeat[1] : repeat[0], rotate ? repeat[0] : repeat[1]);
  if (rotate) t.rotation = Math.PI / 2;
  return t;
}

type DetailMats = Mats & { trim: THREE.Material; glass: THREE.Material; flatRoof: THREE.Material };

/** Lukarny nad pokojami od ogrodu i okna dachowe od wejścia – poddasze dostaje światło i widok. */
function atticOpenings(layout: Layout, group: THREE.Group, mat: DetailMats, top: number) {
  const m = layout.massing;
  const attic = layout.floors.find((f) => f.attic);
  if (!attic) return;
  const t = Math.tan((m.roofPitch * Math.PI) / 180);
  const pitch = (m.roofPitch * Math.PI) / 180;
  for (const r of attic.rooms) {
    if (!r.habitable && !r.name.startsWith("Łazienka")) continue;
    const w = layout.wings.find((q) => r.x0 >= q.x0 - 0.01 && r.x1 <= q.x1 + 0.01 && r.z0 >= q.z0 - 0.01 && r.z1 <= q.z1 + 0.01);
    if (!w) continue;
    const g = gardenSide(w);
    const horiz = w.axis === "x";
    const [l0, l1] = horiz ? [r.x0, r.x1] : [r.z0, r.z1];
    const lc = (l0 + l1) / 2;
    const P = (l: number, y: number, c: number) => (horiz ? new THREE.Vector3(l, y, c) : new THREE.Vector3(c, y, l));
    const addBox = (la: number, lb: number, ya: number, yb: number, ca: number, cb: number, mt: THREE.Material) => {
      const a = P(Math.min(la, lb), Math.min(ya, yb), Math.min(ca, cb)), b = P(Math.max(la, lb), Math.max(ya, yb), Math.max(ca, cb));
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(b.x - a.x), Math.abs(b.y - a.y), Math.abs(b.z - a.z)), mt);
      mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      mesh.castShadow = true;
      group.add(mesh);
    };
    if (r.exterior.includes(g) && r.habitable) {
      // lukarna w licu ściany od ogrodu
      const wd = Math.min(2.4, l1 - l0 - 0.8);
      if (wd < 1.2) continue;
      const hd = 1.7;
      const out = g === "S" || g === "E" ? 1 : -1;
      const cf = g === "S" ? w.z1 : g === "N" ? w.z0 : g === "E" ? w.x1 : w.x0;
      const depth = hd / t + 0.4;
      addBox(lc - wd / 2, lc + wd / 2, top - 0.05, top + hd, cf - out * depth, cf, mat.wall);
      addBox(lc - wd / 2 + 0.25, lc + wd / 2 - 0.25, top + 0.2, top + hd - 0.2, cf - out * 0.1, cf + out * 0.02, mat.glass);
      const ov = 0.25;
      const poly: [number, number][] = [[lc - wd / 2 - ov, top + hd - ov * t], [lc + wd / 2 + ov, top + hd - ov * t], [lc, top + hd + (wd / 2) * t]];
      prism(group, poly, Math.min(cf + out * 0.35, cf - out * depth), Math.max(cf + out * 0.35, cf - out * depth), horiz ? "z" : "x", mat.roof);
    } else if (r.habitable || r.name.startsWith("Łazienka")) {
      // okno dachowe na połaci od wejścia
      const side = (["N", "S", "W", "E"] as Side[]).find((s) => s !== g && r.exterior.includes(s) && (horiz ? s === "N" || s === "S" : s === "W" || s === "E"));
      if (!side) continue;
      const cf = side === "S" ? w.z1 : side === "N" ? w.z0 : side === "E" ? w.x1 : w.x0;
      const inward = side === "S" || side === "E" ? -1 : 1;
      const dIn = 1.5;
      const y = top + 0.14 + dIn * t + 0.06;
      const win = new THREE.Mesh(new THREE.BoxGeometry(horiz ? 0.8 : 1.2, 0.06, horiz ? 1.2 : 0.8), mat.glass);
      win.position.copy(P(lc, y, cf + inward * (dIn + 0.6 * Math.cos(pitch))));
      if (horiz) win.rotation.x = inward > 0 ? -pitch : pitch;
      else win.rotation.z = inward > 0 ? pitch : -pitch;
      group.add(win);
    }
  }
}

/** Komin nad kominkiem, ok. 1 m ponad połać. */
function chimney(layout: Layout, group: THREE.Group, mat: DetailMats, top: number, x: number, z: number) {
  const m = layout.massing;
  const w = layout.wings.find((q) => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1);
  if (!w) return;
  const t = Math.tan((m.roofPitch * Math.PI) / 180);
  const [c, c0, c1] = w.axis === "x" ? [z, w.z0, w.z1] : [x, w.x0, w.x1];
  const D = c1 - c0;
  const roofY = m.roofType === "plaski" ? top + 0.35
    : m.roofType === "jednospadowy" ? top + 0.14 + Math.abs(c - (w.primaryDir > 0 ? c0 : c1)) * t
    : top + 0.14 + Math.max(0, D / 2 - Math.abs(c - (c0 + c1) / 2)) * t;
  const y1 = roofY + 1.0;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, y1 - top + 0.3, 0.72), mat.trim);
  body.position.set(x, (top - 0.3 + y1) / 2, z);
  body.castShadow = true;
  group.add(body);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.9), mat.flatRoof);
  cap.position.set(x, y1 + 0.04, z);
  group.add(cap);
}

function floorAt(layout: Layout, v: number): FloorPlan | undefined {
  return v === -1 ? layout.lower : layout.floors[v];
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

type Mats = { roof: THREE.Material; flatRoof: THREE.Material; wall: THREE.Material; wood: THREE.Material; soffit: THREE.Material; trim: THREE.Material; timber: THREE.Material };

/** Wysokość naczółka (ścięcia szczytu) jako część wysokości dachu – styl górski. */
const NACZ = 0.38;

function buildRoof(layout: Layout, group: THREE.Group, mat: Mats, top: number) {
  const m = layout.massing;
  const ws = layout.wings;
  const t = Math.tan((m.roofPitch * Math.PI) / 180);
  const OV = overhangOf(m);
  const gorski = m.style === "gorski";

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
      if (ext.includes(endSides[end])) return OV;
      const other = ws.find((o) => o !== w && (o.axis !== ax));
      return other ? (other.axis === "x" ? other.z1 - other.z0 : other.x1 - other.x0) / 2 : 0;
    };
    const L0 = l0 - extend(0), L1 = l1 + extend(1);
    const C0 = c0 - OV, C1 = c1 + OV;
    const RT = 0.14; // grubość połaci – dach leży na murłacie, nie w płaszczyźnie ściany
    const eave = top - OV * t + RT;

    if (m.roofType === "plaski") {
      const g = new THREE.BoxGeometry(...(ax === "x" ? [l1 - l0, 0.3, D] : [D, 0.3, l1 - l0]) as [number, number, number]);
      const mesh = new THREE.Mesh(g, mat.flatRoof);
      mesh.position.copy(P((l0 + l1) / 2, top + 0.15, (c0 + c1) / 2));
      mesh.castShadow = true;
      group.add(mesh);
      // attyka z obróbką blacharską na ścianach zewnętrznych
      const at = 0.6, th = 0.3;
      const parapet = (la: number, lb: number, ca: number, cb: number) => {
        const a = P(la, top, ca), b = P(lb, top + at, cb);
        const pm = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(b.x - a.x), at, Math.abs(b.z - a.z)), mat.wall);
        pm.position.set((a.x + b.x) / 2, top + at / 2, (a.z + b.z) / 2);
        pm.castShadow = true;
        group.add(pm);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(b.x - a.x) + 0.06, 0.05, Math.abs(b.z - a.z) + 0.06), mat.trim);
        cap.position.set((a.x + b.x) / 2, top + at + 0.025, (a.z + b.z) / 2);
        group.add(cap);
      };
      const sideC: [Side, Side] = ax === "x" ? ["N", "S"] : ["W", "E"];
      if (ext.includes(sideC[0])) parapet(l0, l1, c0, c0 + th);
      if (ext.includes(sideC[1])) parapet(l0, l1, c1 - th, c1);
      if (ext.includes(endSides[0])) parapet(l0, l0 + th, c0, c1);
      if (ext.includes(endSides[1])) parapet(l1 - th, l1, c0, c1);
      return;
    }

    const tris: THREE.Vector3[] = [];
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => tris.push(a, b, c, a, c, d);
    const fan = (pts: THREE.Vector3[]) => { for (let i = 1; i < pts.length - 1; i++) tris.push(pts[0], pts[i], pts[i + 1]); };

    if (m.roofType === "jednospadowy") {
      const low = w.primaryDir > 0 ? C0 : C1; // niski okap od strony wejścia
      const high = w.primaryDir > 0 ? C1 : C0;
      const lowWall = w.primaryDir > 0 ? c0 : c1;
      const yAt = (c: number) => top + RT + Math.abs(c - lowWall) * t;
      quad(P(L0, yAt(low) - 2 * OV * t, low), P(L1, yAt(low) - 2 * OV * t, low), P(L1, yAt(high), high), P(L0, yAt(high), high));
      // ściany szczytowe (trójkąty) i wysoka ściana
      const hi = w.primaryDir > 0 ? c1 : c0;
      for (const end of [0, 1] as const) {
        if (!ext.includes(endSides[end])) continue;
        const l = end === 0 ? l0 : l1;
        prism(group, [[c0, top], [c1, top], [hi, top + D * t]], end === 0 ? l : l - WALL, end === 0 ? l + WALL : l, ax, mat.wood);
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
      // styl górski: naczółek – górna część szczytu ścięta połacią o tym samym kącie
      const nacz = (end: 0 | 1) => gorski && !hip && ext.includes(endSides[end]);
      const ykR = ridgeR - NACZ * (ridgeR - eave);
      const run = (ridgeR - ykR) / t;
      const ck0 = C0 + (ykR - eave) / t, ck1 = C1 - (ykR - eave) / t;
      const half = (C1 - C0) / 2;
      let r0 = hipEnd(0) ? L0 + half : nacz(0) ? L0 + run : L0;
      let r1 = hipEnd(1) ? L1 - half : nacz(1) ? L1 - run : L1;
      if (r0 > r1) r0 = r1 = (r0 + r1) / 2;
      fan([P(L0, eave, C0), P(L1, eave, C0), ...(nacz(1) ? [P(L1, ykR, ck0)] : []), P(r1, ridgeR, cm), P(r0, ridgeR, cm), ...(nacz(0) ? [P(L0, ykR, ck0)] : [])]);
      fan([P(L1, eave, C1), P(L0, eave, C1), ...(nacz(0) ? [P(L0, ykR, ck1)] : []), P(r0, ridgeR, cm), P(r1, ridgeR, cm), ...(nacz(1) ? [P(L1, ykR, ck1)] : [])]);
      if (hipEnd(0)) tris.push(P(L0, eave, C1), P(L0, eave, C0), P(r0, ridgeR, cm));
      if (hipEnd(1)) tris.push(P(L1, eave, C0), P(L1, eave, C1), P(r1, ridgeR, cm));
      if (nacz(0)) tris.push(P(L0, ykR, ck1), P(L0, ykR, ck0), P(r0, ridgeR, cm));
      if (nacz(1)) tris.push(P(L1, ykR, ck0), P(L1, ykR, ck1), P(r1, ridgeR, cm));
      // gąsiory na kalenicy i narożach, deski czołowe i rynny przy okapach, wiatrownice na szczytach
      if (r1 - r0 > 0.05) beam(group, P(r0, ridgeR + 0.05, cm), P(r1, ridgeR + 0.05, cm), 0.26, 0.12, mat.trim);
      for (const end of [0, 1] as const) {
        const L = end === 0 ? L0 : L1, r = end === 0 ? r0 : r1;
        if (hipEnd(end)) for (const C of [C0, C1]) beam(group, P(L, eave + 0.05, C), P(r, ridgeR + 0.05, cm), 0.22, 0.1, mat.trim);
        if (nacz(end)) for (const C of [ck0, ck1]) beam(group, P(L, ykR + 0.05, C), P(r, ridgeR + 0.05, cm), 0.22, 0.1, mat.trim);
      }
      for (const C of [C0, C1]) {
        const out = C === C0 ? -1 : 1;
        beam(group, P(L0, eave - 0.1, C + out * 0.02), P(L1, eave - 0.1, C + out * 0.02), 0.04, 0.22, mat.trim);
        beam(group, P(L0, eave - 0.2, C + out * 0.1), P(L1, eave - 0.2, C + out * 0.1), 0.14, 0.12, mat.trim);
      }
      for (const end of [0, 1] as const) {
        const L = end === 0 ? L0 : L1;
        const dL = end === 0 ? 0.02 : -0.02;
        if (hipEnd(end)) beam(group, P(L - dL, eave - 0.1, C0), P(L - dL, eave - 0.1, C1), 0.04, 0.22, mat.trim);
        else if (nacz(end)) {
          for (const [C, ck] of [[C0, ck0], [C1, ck1]]) beam(group, P(L, eave - 0.04, C), P(L, ykR - 0.04, ck), 0.06, 0.24, mat.trim);
          beam(group, P(L - dL, ykR - 0.1, ck0), P(L - dL, ykR - 0.1, ck1), 0.04, 0.22, mat.trim);
          beam(group, P(L - dL * 5, ykR - 0.2, ck0), P(L - dL * 5, ykR - 0.2, ck1), 0.12, 0.12, mat.trim);
        } else if (ext.includes(endSides[end])) for (const C of [C0, C1]) beam(group, P(L, eave - 0.04, C), P(L, ridgeR - 0.04, cm), 0.06, 0.24, mat.trim);
      }
      if (!hip) {
        for (const end of [0, 1] as const) {
          if (!ext.includes(endSides[end])) continue;
          const l = end === 0 ? l0 : l1;
          // przy naczółku szczyt kończy się pod połacią naczółka (w licu ściany)
          const yW = nacz(end) ? ykR + OV * t - RT : ridge;
          const poly: [number, number][] = yW >= ridge - 0.05 ? [[c0, top], [c1, top], [cm, ridge]]
            : [[c0, top], [c1, top], [c1 - (yW - top) / t, yW], [c0 + (yW - top) / t, yW]];
          prism(group, poly, end === 0 ? l : l - WALL, end === 0 ? l + WALL : l, ax, mat.wood);
        }
      }
      if (gorski) {
        // widoczne krokwie pod okapem (co ok. 0,9 m) i wysunięte płatwie w szczytach
        const yc = (c: number) => top + (Math.min(c - c0, c1 - c) + 0) * t; // spód połaci nad ścianą
        const n = Math.max(2, Math.round((l1 - l0) / 0.9));
        for (let i = 0; i <= n; i++) {
          const l = l0 + 0.1 + ((l1 - l0 - 0.2) * i) / n;
          for (const [cw, C] of [[c0, C0], [c1, C1]] as [number, number][]) {
            const dir = C < cw ? -1 : 1;
            beam(group, P(l, yc(cw) - 0.12, cw), P(l, yc(cw) - 0.12 - (OV - 0.12) * t, C - dir * 0.12), 0.1, 0.16, mat.timber);
          }
        }
        for (const end of [0, 1] as const) {
          if (!ext.includes(endSides[end])) continue;
          const l = end === 0 ? l0 : l1, L = end === 0 ? L0 : L1;
          const dir = end === 0 ? -1 : 1;
          const yTop = nacz(end) ? ykR - RT : ridge;
          for (const c of [c0 + D * 0.2, cm, c1 - D * 0.2]) {
            const y = top + Math.min(c - c0, c1 - c) * t - 0.22;
            if (y > yTop - 0.15 && c !== cm) continue;
            const yy = Math.min(y, yTop - 0.15);
            beam(group, P(l, yy, c), P(L - dir * 0.1, yy, c), 0.16, 0.22, mat.timber);
          }
          // murłaty / jętka – pozioma belka w szczycie
          beam(group, P(l + dir * 0.06, top + 0.05, c0 + 0.2), P(l + dir * 0.06, top + 0.05, c1 - 0.2), 0.12, 0.2, mat.timber);
        }
      }
    }
    const g = new THREE.BufferGeometry().setFromPoints(tris);
    // współrzędne tekstury: wzdłuż kalenicy i wzdłuż spadku (1 jednostka = 1 m)
    const sinP = Math.sin((m.roofPitch * Math.PI) / 180) || 1;
    g.setAttribute("uv", new THREE.Float32BufferAttribute(tris.flatMap((p) => [ax === "x" ? p.x : p.z, -p.y / sinP]), 2));
    g.computeVertexNormals();
    // podbitka okapu (od spodu, jaśniejsze drewno)
    const under = new THREE.BufferGeometry().setFromPoints(tris.map((p) => p.clone().add(new THREE.Vector3(0, -0.16, 0))));
    under.computeVertexNormals();
    group.add(new THREE.Mesh(under, mat.soffit));
    const mesh = new THREE.Mesh(g, mat.roof);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });
}

/** Styl górski: przeszklony szczyt nad poddaszem i balkon ze szklaną balustradą na każdym zewnętrznym szczycie. */
function gableBalconies(layout: Layout, group: THREE.Group, mat: Mats & { glass: THREE.Material; rail: THREE.Material; concrete: THREE.Material; post: THREE.Material }, top: number) {
  const m = layout.massing;
  const attic = layout.floors.find((f) => f.attic);
  if (!attic || m.roofType !== "dwuspadowy") return;
  const t = Math.tan((m.roofPitch * Math.PI) / 180);
  const OV = overhangOf(m);
  const RT = 0.14;
  const ws = layout.wings;
  for (const w of ws) {
    const ext = exteriorSides(ws, w);
    const ax = w.axis;
    const [l0, l1, c0, c1] = ax === "x" ? [w.x0, w.x1, w.z0, w.z1] : [w.z0, w.z1, w.x0, w.x1];
    const endSides: [Side, Side] = ax === "x" ? ["W", "E"] : ["N", "S"];
    const D = c1 - c0, cm = (c0 + c1) / 2;
    const ridge = top + (D / 2) * t;
    const eave = top - OV * t + RT;
    const ykR = ridge + RT - NACZ * (ridge + RT - eave);
    const yW = Math.min(ridge, ykR + OV * t - RT);
    const P = (l: number, y: number, c: number) => (ax === "x" ? new THREE.Vector3(l, y, c) : new THREE.Vector3(c, y, l));
    const box = (la: number, lb: number, ya: number, yb: number, ca: number, cb: number, mt: THREE.Material) => {
      const a = P(Math.min(la, lb), Math.min(ya, yb), Math.min(ca, cb)), b = P(Math.max(la, lb), Math.max(ya, yb), Math.max(ca, cb));
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(b.x - a.x) || 0.01, Math.abs(b.y - a.y) || 0.01, Math.abs(b.z - a.z) || 0.01), mt);
      mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      mesh.castShadow = mt !== mat.rail;
      group.add(mesh);
    };
    for (const end of [0, 1] as const) {
      if (!ext.includes(endSides[end])) continue;
      const l = end === 0 ? l0 : l1, dir = end === 0 ? -1 : 1;
      const bw = Math.min(D * 0.62, D - 2.2);
      if (bw < 2.4) continue;
      const fy = attic.y;
      // przeszklenie: w ścianie od podłogi poddasza do murłaty, dalej w szczycie (kształt litery A)
      const gw = bw - 0.5;
      box(l, l + dir * 0.05, fy + 0.05, top, cm - gw / 2, cm + gw / 2, mat.glass);
      const yTop = yW - 0.45;
      const off = (y: number) => (y - top) / t + 0.45;
      const poly: [number, number][] = [[cm - gw / 2, top], [cm + gw / 2, top], [Math.min(cm + gw / 2, c1 - off(yTop)), yTop], [Math.max(cm - gw / 2, c0 + off(yTop)), yTop]];
      if (yTop > top + 0.6) {
        prism(group, poly, end === 0 ? l - 0.05 : l, end === 0 ? l : l + 0.05, ax, mat.glass);
        // słupek i rygiel
        box(l, l + dir * 0.07, fy, yTop, cm - 0.04, cm + 0.04, mat.post);
        box(l, l + dir * 0.07, top - 0.04, top + 0.04, cm - gw / 2, cm + gw / 2, mat.post);
      }
      // balkon: płyta 1,4 m przed szczytem, szklana balustrada 1,1 m
      const bd = Math.min(1.4, OV + 0.4);
      box(l, l + dir * bd, fy - 0.22, fy + 0.03, cm - bw / 2, cm + bw / 2, mat.concrete);
      const rh = fy + 1.13;
      box(l + dir * (bd - 0.05), l + dir * bd, fy + 0.03, rh, cm - bw / 2, cm + bw / 2, mat.rail);
      for (const s of [-1, 1]) box(l, l + dir * bd, fy + 0.03, rh, cm + s * bw / 2 - 0.025, cm + s * bw / 2 + 0.025, mat.rail);
      box(l + dir * (bd - 0.06), l + dir * (bd + 0.01), rh, rh + 0.04, cm - bw / 2, cm + bw / 2, mat.post);
      for (const s of [-1, 1]) box(l, l + dir * bd, rh, rh + 0.04, cm + s * bw / 2 - 0.03, cm + s * bw / 2 + 0.03, mat.post);
    }
  }
}

/** Graniastosłup o przekroju wielokąta wypukłego [c, y], rozciągnięty wzdłuż osi skrzydła od l0 do l1. */
/** Belka / listwa między dwoma punktami (szerokość w, wysokość h). */
function beam(group: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, material: THREE.Material) {
  const len = a.distanceTo(b);
  if (len < 0.01) return;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, len), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.lookAt(b);
  mesh.castShadow = true;
  group.add(mesh);
}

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
  // tekstura: deski pionowe / rzędy dachówki poziomo (1 jednostka = 1 m)
  g.setAttribute("uv", new THREE.Float32BufferAttribute(pts.flatMap((p) => (axis === "x" ? [p.z + p.x * 0.001, p.y] : [p.x + p.z * 0.001, p.y])), 2));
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
