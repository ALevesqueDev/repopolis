/**
 * The 3D city: renders a layout with Three.js.
 *
 * Performance: every building lives in ONE InstancedMesh (one draw call for 70,000 files),
 * districts in a second one. Per-building data (color, rise delay, lit flag) are instance attributes.
 *
 * The look comes from a patched MeshStandardMaterial (onBeforeCompile):
 * - vertex shader: buildings rise from the ground, staggered from the center outwards;
 * - fragment shader: procedural lit windows on facades, glowing rooftops in the language color.
 * An UnrealBloomPass then turns the bright windows and roofs into a soft night-time glow.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ensureVisible, languageColor } from './languages.js';

export const CITY_SIZE = 1000;
const SLAB = 0.6;          // height of one district terrace
const MAX_HEIGHT = 210;    // tallest building
const SKY = 0x05070f;
const DIM = new THREE.Color(0x161b2b);
const HOVER = new THREE.Color(0xffffff);

const VERTEX_HEAD = /* glsl */ `
#include <common>
attribute float aDelay;
attribute float aLit;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vObjNormal;
varying float vLit;
varying float vBase;
`;

const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
float rise = clamp((uTime - aDelay) / 0.9, 0.0, 1.0);
rise = 1.0 - pow(1.0 - rise, 3.0);          // ease-out cubic
transformed.y *= max(rise, 0.001);
vObjNormal = normal;
vLit = aLit;
vec4 worldPoint = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
vBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y;
vWorld = worldPoint.xyz;
`;

const FRAGMENT_HEAD = /* glsl */ `
#include <common>
uniform float uWindows;
uniform vec2 uCell;
varying vec3 vWorld;
varying vec3 vObjNormal;
varying float vLit;
varying float vBase;
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
`;

const FRAGMENT_BODY = /* glsl */ `
#include <emissivemap_fragment>
if (vObjNormal.y > 0.5) {
  // Rooftops glow in the language color.
  totalEmissiveRadiance += diffuseColor.rgb * 0.38 * vLit;
} else {
  vec3 tint = diffuseColor.rgb;
  diffuseColor.rgb *= 0.26;                                   // dark facades
  bool facesX = abs(vObjNormal.x) > 0.5;
  float along = facesX ? vWorld.z : vWorld.x;
  float across = facesX ? vWorld.x : vWorld.z;
  vec2 cell = vec2(along / uCell.x, (vWorld.y - vBase) / uCell.y);
  vec2 f = fract(cell);
  float pane = step(0.22, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.78);
  float lit = step(0.74, hash13(vec3(floor(cell), floor(across / uCell.x))));
  float aboveStreet = step(uCell.y * 0.7, vWorld.y - vBase);
  vec3 warm = mix(vec3(1.0, 0.8, 0.5), tint, 0.3);
  totalEmissiveRadiance += warm * pane * lit * aboveStreet * uWindows * vLit;
}
`;

/**
 * @typedef {{ node: object, x: number, z: number, w: number, d: number, depth: number }} Placed
 */
export class City {
  /**
   * @param {HTMLElement} container - element that receives the canvas and the labels
   * @param {{ onHover?: (b: Placed|null, event: PointerEvent) => void, onSelect?: (b: Placed|null) => void }} [handlers]
   */
  constructor(container, handlers = {}) {
    this.container = container;
    this.handlers = handlers;
    this.buildings = [];
    this.labels = [];
    this.clock = new THREE.Clock();
    this.uniforms = { uTime: { value: 0 }, uWindows: { value: 1.1 }, uCell: { value: new THREE.Vector2(0.9, 1.25) } };
    this.flight = null;
    this.hovered = -1;
    this.selected = -1;
    this.filter = null;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = skyGradient();
    scene.fog = new THREE.FogExp2(SKY, 0.00075);
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(48, 1, 1, 9000);
    this.camera.position.set(780, 620, 900);

    const controls = new OrbitControls(this.camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 12;
    controls.maxDistance = 3200;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.35;
    controls.addEventListener('start', () => { controls.autoRotate = false; this.flight = null; });
    this.controls = controls;

    scene.add(new THREE.HemisphereLight(0x8ea6ff, 0x090b16, 0.55));
    const moon = new THREE.DirectionalLight(0xc4d2ff, 1.1);
    moon.position.set(-600, 900, 400);
    scene.add(moon);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 9000),
      new THREE.MeshStandardMaterial({ color: 0x070a14, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    scene.add(ground);
    const grid = new THREE.GridHelper(4000, 100, 0x1a2244, 0x0e1328);
    grid.material.transparent = true;
    grid.material.opacity = 0.55;
    scene.add(grid);

    // Selected-building beacon: a tall additive light column.
    this.beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.beacon.visible = false;
    scene.add(this.beacon);

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.8, 0.5, 0.3);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDirty = false;
    this.lastPointerEvent = null;
    this.downAt = null;
    this.bindPointer();

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    renderer.setAnimationLoop(() => this.frame());
  }

  /* ------------------------------------------------------------ building */

  /**
   * Replace the current city with a new layout.
   * @param {{ districts: Placed[], buildings: Placed[] }} layout
   * @param {{ labels?: number }} [options] - how many top-level districts get a floating label
   */
  build(layout, options = {}) {
    this.clear();
    this.buildings = layout.buildings;
    const count = layout.buildings.length;

    // Height: cube root of size, relative to the 99.5th percentile (one giant file can't flatten the rest).
    const sizes = layout.buildings.map((b) => b.node.size).sort((a, b) => a - b);
    const reference = Math.max(1, sizes[Math.floor(sizes.length * 0.995)] || 1);
    this.heights = layout.buildings.map((b) => 1.2 + MAX_HEIGHT * Math.min(1.35, Math.cbrt(b.node.size / reference)));

    // Window size follows the typical building width: about 5 window columns on a median facade,
    // so a 700-file repo and a 70,000-file repo both look like cities, not like noise.
    const widths = layout.buildings.map((b) => Math.min(b.w, b.d)).sort((a, b) => a - b);
    const cell = Math.min(6, Math.max(0.5, (widths[Math.floor(widths.length / 2)] || 4) / 5));
    this.uniforms.uCell.value.set(cell, cell * 1.35);

    // --- buildings
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    geometry.translate(0, 0.5, 0); // base at y = 0 so scaling grows upwards
    const delays = new Float32Array(count);
    const lit = new Float32Array(count).fill(1);
    const maxDistance = CITY_SIZE * 0.72;
    layout.buildings.forEach((b, i) => {
      delays[i] = 0.25 + (Math.hypot(b.x, b.z) / maxDistance) * 1.7 + Math.random() * 0.35;
    });
    geometry.setAttribute('aDelay', new THREE.InstancedBufferAttribute(delays, 1));
    geometry.setAttribute('aLit', new THREE.InstancedBufferAttribute(lit, 1));

    const material = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.15 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX_HEAD).replace('#include <begin_vertex>', VERTEX_BODY);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', FRAGMENT_HEAD).replace('#include <emissivemap_fragment>', FRAGMENT_BODY);
    };
    material.customProgramCacheKey = () => 'repopolis-building-v1';

    const mesh = new THREE.InstancedMesh(geometry, material, count);
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    this.baseColors = new Array(count);
    layout.buildings.forEach((b, i) => {
      matrix.makeScale(b.w, this.heights[i], b.d);
      matrix.setPosition(b.x, (b.depth - 1) * SLAB, b.z);
      mesh.setMatrixAt(i, matrix);
      color.set(ensureVisible(languageColor(b.node.language), 0.52));
      this.baseColors[i] = color.clone();
      mesh.setColorAt(i, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    this.mesh = mesh;
    this.scene.add(mesh);

    // --- districts (folder terraces)
    const slab = new THREE.BoxGeometry(1, 1, 1);
    slab.translate(0, 0.5, 0);
    const districtMesh = new THREE.InstancedMesh(
      slab,
      new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, emissive: 0x0b1226, emissiveIntensity: 1 }),
      Math.max(1, layout.districts.length),
    );
    layout.districts.forEach((d, i) => {
      matrix.makeScale(d.w, SLAB, d.d);
      matrix.setPosition(d.x, (d.depth - 1) * SLAB, d.z);
      districtMesh.setMatrixAt(i, matrix);
      color.setHSL(0.63, 0.32, Math.min(0.1 + d.depth * 0.035, 0.32));
      districtMesh.setColorAt(i, color);
    });
    districtMesh.count = layout.districts.length;
    districtMesh.instanceMatrix.needsUpdate = true;
    if (districtMesh.instanceColor) districtMesh.instanceColor.needsUpdate = true;
    this.districtMesh = districtMesh;
    this.scene.add(districtMesh);

    // --- floating labels for the biggest top-level folders
    const top = layout.districts.filter((d) => d.depth === 1).sort((a, b) => b.node.size - a.node.size).slice(0, options.labels ?? 9);
    for (const d of top) {
      const el = document.createElement('div');
      el.className = 'city-label';
      el.innerHTML = `<b></b><span></span>`;
      el.querySelector('b').textContent = `${d.node.name}/`;
      el.querySelector('span').textContent = `${d.node.fileCount.toLocaleString('en-US')} files`;
      this.container.appendChild(el);
      this.labels.push({ el, position: new THREE.Vector3(d.x, d.depth * SLAB + 6, d.z) });
    }

    this.uniforms.uTime.value = 0;
    this.riseEnds = Math.max(0, ...delays) + 1;
    this.clock.start();
    this.controls.autoRotate = true;
    this.flyHome(0);
  }

  /** Remove the current city and free GPU memory. */
  clear() {
    for (const mesh of [this.mesh, this.districtMesh]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
    this.mesh = null;
    this.districtMesh = null;
    for (const label of this.labels) label.el.remove();
    this.labels = [];
    this.buildings = [];
    this.hovered = -1;
    this.selected = -1;
    this.filter = null;
    this.beacon.visible = false;
  }

  /* ------------------------------------------------------------ highlighting */

  /**
   * Keep only buildings that match `predicate` lit; dim the rest. Pass null to show all.
   * @param {((node: object) => boolean) | null} predicate
   * @returns {number} number of matching buildings
   */
  setFilter(predicate) {
    if (!this.mesh) return 0;
    this.filter = predicate;
    const lit = this.mesh.geometry.getAttribute('aLit');
    let matches = 0;
    this.buildings.forEach((b, i) => {
      const on = !predicate || predicate(b.node);
      if (on) matches += 1;
      lit.setX(i, on ? 1 : 0);
      this.mesh.setColorAt(i, on ? this.baseColors[i] : DIM);
    });
    lit.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    if (this.hovered >= 0) this.paintHover(this.hovered, true);
    return matches;
  }

  paintHover(index, on) {
    if (index < 0 || !this.mesh) return;
    const matches = !this.filter || this.filter(this.buildings[index].node);
    this.mesh.setColorAt(index, on ? HOVER : matches ? this.baseColors[index] : DIM);
    const lit = this.mesh.geometry.getAttribute('aLit');
    lit.setX(index, on || matches ? 1 : 0);
    lit.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  /**
   * Select a building: beacon of light + camera flight. Pass -1 to clear.
   * @param {number} index
   * @param {{ fly?: boolean }} [options]
   */
  select(index, options = {}) {
    this.selected = index;
    if (index < 0) {
      this.beacon.visible = false;
      this.handlers.onSelect?.(null);
      return;
    }
    const b = this.buildings[index];
    const top = (b.depth - 1) * SLAB + this.heights[index];
    this.beacon.visible = true;
    const radius = Math.max(1.2, Math.min(b.w, b.d) * 0.32);
    this.beacon.scale.set(radius, 900, radius);
    this.beacon.position.set(b.x, top + 450, b.z);
    if (options.fly !== false) this.flyTo(new THREE.Vector3(b.x, top * 0.6, b.z), Math.max(60, this.uniforms.uCell.value.x * 40, this.heights[index] * 1.4 + Math.max(b.w, b.d) * 2.5));
    this.handlers.onSelect?.(b);
  }

  /** Index of the building that shows `node`, or -1. */
  indexOf(node) {
    return this.buildings.findIndex((b) => b.node === node);
  }

  /* ------------------------------------------------------------ camera */

  /**
   * Smoothly move the camera to look at `target` from `distance` away.
   * @param {THREE.Vector3} target
   * @param {number} distance
   * @param {number} [duration=1.4] seconds
   */
  flyTo(target, distance, duration = 1.4) {
    this.controls.autoRotate = false;
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    direction.y = Math.max(direction.y, 0.8);
    direction.normalize();
    this.flight = {
      t: 0,
      duration,
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPos: target.clone().add(direction.multiplyScalar(distance)),
      toTarget: target.clone(),
    };
  }

  /** Back to the overview shot. */
  flyHome(duration = 1.6) {
    const target = new THREE.Vector3(0, 0, 0);
    if (duration === 0) {
      this.controls.target.copy(target);
      this.camera.position.set(760, 600, 880);
      this.flight = null;
      return;
    }
    this.flight = {
      t: 0, duration,
      fromPos: this.camera.position.clone(), fromTarget: this.controls.target.clone(),
      toPos: new THREE.Vector3(760, 600, 880), toTarget: target,
    };
  }

  setAutoRotate(on) { this.controls.autoRotate = on; }

  /* ------------------------------------------------------------ pointer */

  bindPointer() {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointermove', (event) => {
      const rect = canvas.getBoundingClientRect();
      this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      this.pointerDirty = true;
      this.lastPointerEvent = event;
    });
    canvas.addEventListener('pointerleave', () => {
      this.paintHover(this.hovered, false);
      this.hovered = -1;
      this.handlers.onHover?.(null, null);
    });
    canvas.addEventListener('pointerdown', (event) => { this.downAt = { x: event.clientX, y: event.clientY }; });
    canvas.addEventListener('pointerup', (event) => {
      // A click, not the end of a drag.
      if (!this.downAt || Math.hypot(event.clientX - this.downAt.x, event.clientY - this.downAt.y) > 5) return;
      const hit = this.pick();
      this.select(hit);
    });
  }

  /** Index of the building under the pointer, or -1. */
  pick() {
    if (!this.mesh) return -1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.mesh, false);
    return hits.length ? hits[0].instanceId : -1;
  }

  updateHover() {
    if (!this.pointerDirty || !this.mesh || this.uniforms.uTime.value < this.riseEnds) return;
    const now = performance.now();
    if (now - (this.lastPick || 0) < 40) return; // raycasting 70k instances: at most 25 times per second
    this.lastPick = now;
    this.pointerDirty = false;
    const index = this.pick();
    if (index !== this.hovered) {
      this.paintHover(this.hovered, false);
      this.hovered = index;
      this.paintHover(index, true);
      this.renderer.domElement.style.cursor = index >= 0 ? 'pointer' : '';
    }
    this.handlers.onHover?.(index >= 0 ? this.buildings[index] : null, this.lastPointerEvent);
  }

  /* ------------------------------------------------------------ loop */

  resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.uniforms.uTime.value += dt;

    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.duration);
      const k = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2; // ease-in-out cubic
      this.camera.position.lerpVectors(f.fromPos, f.toPos, k);
      this.controls.target.lerpVectors(f.fromTarget, f.toTarget, k);
      if (f.t >= 1) this.flight = null;
    }
    this.controls.update();
    this.updateHover();
    this.beacon.material.opacity = 0.1 + Math.sin(this.uniforms.uTime.value * 2.4) * 0.04;
    this.composer.render();
    this.updateLabels();
  }

  updateLabels() {
    const { clientWidth: w, clientHeight: h } = this.container;
    const projected = new THREE.Vector3();
    const placed = []; // screen positions already used; labels are ordered biggest folder first
    for (const label of this.labels) {
      projected.copy(label.position).project(this.camera);
      const x = ((projected.x + 1) / 2) * w;
      const y = ((1 - projected.y) / 2) * h;
      const onScreen = projected.z < 1 && Math.abs(projected.x) < 1.1 && Math.abs(projected.y) < 1.1;
      // Hide a label that would cover a bigger folder's label.
      const crowded = placed.some((p) => Math.abs(p.x - x) < 110 && Math.abs(p.y - y) < 40);
      const visible = onScreen && !crowded && this.uniforms.uTime.value > 1.2;
      if (visible) placed.push({ x, y });
      label.el.style.opacity = visible ? '1' : '0';
      label.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
  }

  /**
   * Render one frame and return it as a PNG data URL (rendering right before reading
   * avoids keeping preserveDrawingBuffer on, which would slow every frame).
   */
  screenshot() {
    this.composer.render();
    return this.renderer.domElement.toDataURL('image/png');
  }
}

/**
 * Night sky: a vertical gradient from deep navy at the top to a faint blue glow at the horizon.
 * Drawn once on a small canvas; the scene stretches it over the background.
 */
function skyGradient() {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, '#03040a');
  gradient.addColorStop(0.55, '#070b1c');
  gradient.addColorStop(0.78, '#101a3d');
  gradient.addColorStop(1, '#05070f');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 2, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
