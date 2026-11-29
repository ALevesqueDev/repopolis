/**
 * The 3D city: renders a layout with Three.js.
 *
 * Performance: every building part lives in ONE InstancedMesh (one draw call for 70,000 files).
 * Per-instance data (color, rise delay, ground level, height, lit flag) are instance attributes.
 *
 * The look comes from a patched MeshStandardMaterial (onBeforeCompile):
 * - vertex shader: buildings rise from their terrace, staggered from the center outwards;
 * - fragment shader: anti-aliased procedural windows that melt into an even glow when they get
 *   smaller than a pixel, contact shadows at street level, glowing rooftops.
 * The city is drawn a second time upside down under a semi-transparent ground (wet reflection),
 * with traffic, antenna lights, stars and a moon. Post-processing: MSAA, bloom,
 * optional tilt-shift, and a final colour grade.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ensureVisible, languageColor } from './languages.js';
import { districtPadding } from './layout.js';
import { GradeShader, TiltShiftShader, createAntennaLights, createMoon, createStars, createTraffic } from './effects.js';

export const CITY_SIZE = 1000;
const SLAB = 0.6;          // height of one district terrace
const MAX_HEIGHT = 210;    // tallest building
const SKY = 0x05070f;
const DIM = new THREE.Color(0x161b2b);
const HOVER = new THREE.Color(0xffffff);
const ANTENNA = new THREE.Color(0x3a4258);
const HOME = new THREE.Vector3(760, 600, 880);
const INTRO_FROM = new THREE.Vector3(80, 2700, 320);

const VERTEX_HEAD = /* glsl */ `
#include <common>
attribute vec4 aInfo;    // x: rise delay, y: ground level, z: building height, w: kind (0 body, 1 antenna)
attribute float aLit;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vObjNormal;
varying float vLit;
varying float vH;        // height above the building's own ground
varying float vHeight;   // current total height of the building
varying float vKind;
`;

const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
float rise = clamp((uTime - aInfo.x) / 0.9, 0.0, 1.0);
rise = max(1.0 - pow(1.0 - rise, 3.0), 0.001);        // ease-out cubic
// Scale every part of the building towards its ground, so stacked tiers rise together.
float partY = instanceMatrix[3][1];
float partH = instanceMatrix[1][1];
float risenY = aInfo.y + (partY + transformed.y * partH - aInfo.y) * rise;
transformed.y = (risenY - partY) / partH;
vH = risenY - aInfo.y;
vHeight = aInfo.z * rise;
vKind = aInfo.w;
vObjNormal = normal;
vLit = aLit;
vWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
`;

const FRAGMENT_HEAD = /* glsl */ `
#include <common>
uniform float uWindows;
uniform vec2 uCell;
uniform float uMirrorFade;
varying vec3 vWorld;
varying vec3 vObjNormal;
varying float vLit;
varying float vH;
varying float vHeight;
varying float vKind;
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
`;

const FRAGMENT_BODY = /* glsl */ `
#include <emissivemap_fragment>
{
  float lightUp = vLit * (1.0 - vKind);
  vec3 tint = diffuseColor.rgb;

  // Window grid. Computed outside any branch: derivatives (fwidth) need uniform control flow.
  bool facesX = abs(vObjNormal.x) > 0.5;
  float along = facesX ? vWorld.z : vWorld.x;
  float across = facesX ? vWorld.x : vWorld.z;
  vec2 cell = vec2(along / uCell.x, vH / uCell.y);
  vec2 f = fract(cell);
  vec2 fw = max(fwidth(cell), vec2(0.0001));
  float paneX = smoothstep(0.22 - fw.x, 0.22 + fw.x, f.x) * (1.0 - smoothstep(0.78 - fw.x, 0.78 + fw.x, f.x));
  float paneY = smoothstep(0.30 - fw.y, 0.30 + fw.y, f.y) * (1.0 - smoothstep(0.78 - fw.y, 0.78 + fw.y, f.y));
  float lit = step(0.74, hash13(vec3(floor(cell), floor(across / uCell.x))));
  // Far away a window is smaller than a pixel: blend to its average brightness instead of flickering.
  float detail = 1.0 - smoothstep(0.75, 1.7, max(fw.x, fw.y));
  float windows = mix(0.1, paneX * paneY * lit, detail);
  float aboveStreet = smoothstep(uCell.y * 0.5, uCell.y * 0.9, vH);

  if (vObjNormal.y > 0.5) {
    totalEmissiveRadiance += tint * 0.36 * lightUp;                          // glowing rooftops
  } else {
    float heightRatio = clamp(vH / max(vHeight, 0.001), 0.0, 1.0);
    float contact = mix(0.3, 1.0, smoothstep(0.0, min(uCell.y * 3.0, max(vHeight, 0.001) * 0.6), vH));
    diffuseColor.rgb *= 0.26 * contact * mix(0.75, 1.2, heightRatio);       // contact shadow + gradient
    vec3 warm = mix(vec3(1.0, 0.8, 0.5), tint, 0.3);
    totalEmissiveRadiance += warm * windows * aboveStreet * uWindows * lightUp;
  }
  #ifdef MIRROR
  float fade = exp(vWorld.y / uMirrorFade) * 0.62;                            // y < 0 under the ground
  diffuseColor.rgb *= fade;
  totalEmissiveRadiance *= fade;
  #endif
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
    this.uniforms = {
      uTime: { value: 0 },
      uWindows: { value: 1.25 },
      uCell: { value: new THREE.Vector2(0.9, 1.25) },
      uMirrorFade: { value: 110 },
    };
    this.flight = null;
    this.hovered = -1;
    this.selected = -1;
    this.filter = null;
    this.riseEnds = 0;
    this.glowScale = 500;

    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = skyGradient();
    scene.fog = new THREE.FogExp2(SKY, 0.00075);
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(48, 1, 1, 14000);
    this.camera.position.copy(HOME);

    const controls = new OrbitControls(this.camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 12;
    controls.maxDistance = 3200;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 0.35;
    controls.addEventListener('start', () => {
      controls.autoRotate = false;
      this.wantsAutoRotate = false;
      this.flight = null;
    });
    this.controls = controls;
    this.wantsAutoRotate = true;

    scene.add(new THREE.HemisphereLight(0x8ea6ff, 0x090b16, 0.55));
    const moonLight = new THREE.DirectionalLight(0xc4d2ff, 1.1);
    moonLight.position.set(-600, 900, 400);
    scene.add(moonLight);

    // Wet ground: dark and slightly transparent so the mirrored city shows through it.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 9000),
      new THREE.MeshStandardMaterial({ color: 0x04060d, roughness: 0.4, metalness: 0.5, transparent: true, opacity: 0.8, depthWrite: true }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.renderOrder = 1;
    scene.add(ground);
    const grid = new THREE.GridHelper(4000, 100, 0x1a2244, 0x0e1328);
    grid.material.transparent = true;
    grid.material.opacity = 0.22;
    grid.renderOrder = 2;
    scene.add(grid);

    this.stars = createStars(renderer.getPixelRatio());
    scene.add(this.stars);
    scene.add(createMoon());

    // Selected-building beacon: a tall additive light column.
    this.beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.beacon.visible = false;
    scene.add(this.beacon);

    // Post-processing. A 4× multisampled target restores the anti-aliasing that a plain
    // render target loses (the cause of the jagged, "pixelated" building edges).
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.8, 0.5, 0.3);
    this.composer.addPass(this.bloom);
    this.tiltH = new ShaderPass(TiltShiftShader);
    this.tiltV = new ShaderPass(TiltShiftShader);
    this.tiltH.enabled = false;
    this.tiltV.enabled = false;
    this.composer.addPass(this.tiltH);
    this.composer.addPass(this.tiltV);
    this.composer.addPass(new ShaderPass(GradeShader));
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
   * @param {{ labels?: number, intro?: boolean }} [options] - labels: how many districts get a floating label
   */
  build(layout, options = {}) {
    this.clear();
    this.buildings = layout.buildings;
    const count = layout.buildings.length;
    const heavy = count > 45000; // very large repositories get a lighter set of effects

    // Height: cube root of size, relative to the 99.5th percentile (one giant file can't flatten the rest).
    const sizes = layout.buildings.map((b) => b.node.size).sort((a, b) => a - b);
    const reference = Math.max(1, sizes[Math.floor(sizes.length * 0.995)] || 1);
    this.heights = layout.buildings.map((b) => 1.2 + MAX_HEIGHT * Math.min(1.35, Math.cbrt(b.node.size / reference)));

    // Tiny repositories get huge tiles. Cap each footprint to about its height, so a 3-file
    // repository becomes three towers on a plaza instead of three flat slabs.
    let capped = 0;
    layout.buildings.forEach((b, i) => {
      const cap = Math.max(2, this.heights[i] * 1.1);
      if (b.w > cap || b.d > cap) capped += 1;
      b.w = Math.min(b.w, cap);
      b.d = Math.min(b.d, cap);
    });
    this.cappedFootprints = capped;

    // Window size follows the typical building width: about 5 window columns on a median facade.
    const widths = layout.buildings.map((b) => Math.min(b.w, b.d)).sort((a, b) => a - b);
    const cell = Math.min(6, Math.max(0.5, (widths[Math.floor(widths.length / 2)] || 4) / 5));
    this.uniforms.uCell.value.set(cell, cell * 1.35);
    this.cell = cell;

    // --- split tall buildings into setbacks (+ antenna on the very tallest)
    const sortedHeights = [...this.heights].sort((a, b) => a - b);
    const towerMin = Math.max(45, sortedHeights[Math.floor(count * 0.94)] ?? Infinity);
    const antennaMin = Math.max(80, sortedHeights[Math.floor(count * 0.985)] ?? Infinity);
    const parts = [];
    const tips = [];
    this.partsOf = layout.buildings.map(() => []);
    const maxDistance = CITY_SIZE * 0.72;
    layout.buildings.forEach((b, i) => {
      const ground = (b.depth - 1) * SLAB;
      const H = this.heights[i];
      const delay = 0.25 + (Math.hypot(b.x, b.z) / maxDistance) * 1.7 + Math.random() * 0.35;
      const add = (scale, y, h, kind = 0) => {
        this.partsOf[i].push(parts.length);
        parts.push({ owner: i, x: b.x, z: b.z, w: b.w * scale, d: b.d * scale, y, h, kind, ground, H, delay });
      };
      if (H >= towerMin && Math.min(b.w, b.d) > cell * 2.5) {
        add(1, ground, H * 0.62);
        add(0.74, ground + H * 0.62, H * 0.22);
        add(0.48, ground + H * 0.84, H * 0.16);
        if (H >= antennaMin) {
          const thin = Math.max(0.25, Math.min(b.w, b.d) * 0.045) / Math.min(b.w, b.d);
          add(thin, ground + H, H * 0.14, 1);
          tips.push(new THREE.Vector3(b.x, ground + H * 1.14 + 0.4, b.z));
        }
      } else {
        add(1, ground, H);
      }
    });

    // --- building mesh
    const total = parts.length;
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    geometry.translate(0, 0.5, 0); // base at y = 0 so scaling grows upwards
    const info = new Float32Array(total * 4);
    const lit = new Float32Array(total).fill(1);
    this.owner = new Int32Array(total);
    parts.forEach((p, k) => {
      info.set([p.delay, p.ground, p.H, p.kind], k * 4);
      this.owner[k] = p.owner;
    });
    geometry.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
    geometry.setAttribute('aLit', new THREE.InstancedBufferAttribute(lit, 1));

    const material = this.buildingMaterial(false);
    const mesh = new THREE.InstancedMesh(geometry, material, total);
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    this.baseColors = new Array(total);
    parts.forEach((p, k) => {
      matrix.makeScale(p.w, p.h, p.d);
      matrix.setPosition(p.x, p.y, p.z);
      mesh.setMatrixAt(k, matrix);
      if (p.kind === 1) color.copy(ANTENNA);
      else color.set(ensureVisible(languageColor(layout.buildings[p.owner].node.language), 0.52));
      this.baseColors[k] = color.clone();
      mesh.setColorAt(k, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    this.mesh = mesh;
    this.scene.add(mesh);

    // --- mirrored city under the wet ground (shares every instance buffer with the real one)
    if (!heavy) {
      const mirror = new THREE.InstancedMesh(geometry, this.buildingMaterial(true), total);
      mirror.instanceMatrix = mesh.instanceMatrix;
      mirror.instanceColor = mesh.instanceColor;
      mirror.scale.y = -1;
      mirror.frustumCulled = false;
      this.mirror = mirror;
      this.scene.add(mirror);
    }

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

    // --- traffic along the streets that ring each district (same padding as the layout)
    const rings = [];
    for (const d of layout.districts) {
      if (d.depth > 3) continue;
      const pad = districtPadding(d.w, d.d);
      const hx = d.w / 2 - pad / 2;
      const hz = d.d / 2 - pad / 2;
      if (pad < cell * 0.4 || hx < cell * 2 || hz < cell * 2) continue;
      rings.push({ x: d.x, z: d.z, hx, hz, y: d.depth * SLAB + 0.08 });
    }
    if (rings.length) {
      this.traffic = createTraffic(rings, cell, heavy ? 1000 : 2200);
      this.scene.add(this.traffic);
    }
    if (tips.length) {
      this.antennaLights = createAntennaLights(tips, Math.max(0.8, cell * 0.9));
      this.scene.add(this.antennaLights);
    }
    this.applyGlowScale();

    // --- floating labels for the biggest top-level folders
    const top = layout.districts.filter((d) => d.depth === 1).sort((a, b) => b.node.size - a.node.size).slice(0, options.labels ?? 9);
    for (const d of top) {
      const el = document.createElement('div');
      el.className = 'city-label';
      el.innerHTML = '<b></b><span></span>';
      el.querySelector('b').textContent = `${d.node.name}/`;
      el.querySelector('span').textContent = `${d.node.fileCount.toLocaleString('en-US')} files`;
      this.container.appendChild(el);
      this.labels.push({ el, position: new THREE.Vector3(d.x, d.depth * SLAB + 6, d.z) });
    }

    this.uniforms.uTime.value = 0;
    this.riseEnds = Math.max(0, ...parts.map((p) => p.delay)) + 1;
    this.clock.start();
    this.wantsAutoRotate = true;
    if (options.intro === false) this.flyHome(0);
    else this.intro();
  }

  /**
   * The patched building material. `mirror` adds the fade used for the reflection.
   * @param {boolean} mirror
   */
  buildingMaterial(mirror) {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.15 });
    if (mirror) material.defines = { MIRROR: '' };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX_HEAD).replace('#include <begin_vertex>', VERTEX_BODY);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', FRAGMENT_HEAD).replace('#include <emissivemap_fragment>', FRAGMENT_BODY);
    };
    material.customProgramCacheKey = () => (mirror ? 'repopolis-building-mirror-v2' : 'repopolis-building-v2');
    return material;
  }

  /** Remove the current city and free GPU memory. */
  clear() {
    if (this.mesh) this.mesh.geometry.dispose(); // shared with the mirror
    for (const object of [this.mesh, this.mirror, this.districtMesh, this.traffic, this.antennaLights]) {
      if (!object) continue;
      this.scene.remove(object);
      if (object !== this.mesh && object !== this.mirror) object.geometry.dispose();
      object.material.dispose();
      object.dispose?.();
    }
    this.mesh = null;
    this.mirror = null;
    this.districtMesh = null;
    this.traffic = null;
    this.antennaLights = null;
    for (const label of this.labels) label.el.remove();
    this.labels = [];
    this.buildings = [];
    this.partsOf = [];
    this.hovered = -1;
    this.selected = -1;
    this.filter = null;
    this.beacon.visible = false;
  }

  /* ------------------------------------------------------------ highlighting */

  /** Color and lit flag of every part of building `index`. */
  paintBuilding(index, color, litValue) {
    const lit = this.mesh.geometry.getAttribute('aLit');
    for (const part of this.partsOf[index]) {
      this.mesh.setColorAt(part, color ?? this.baseColors[part]);
      lit.setX(part, litValue);
    }
  }

  /**
   * Keep only buildings that match `predicate` lit; dim the rest. Pass null to show all.
   * @param {((node: object) => boolean) | null} predicate
   * @returns {number} number of matching buildings
   */
  setFilter(predicate) {
    if (!this.mesh) return 0;
    this.filter = predicate;
    let matches = 0;
    this.buildings.forEach((b, i) => {
      const on = !predicate || predicate(b.node);
      if (on) matches += 1;
      this.paintBuilding(i, on ? null : DIM, on ? 1 : 0);
    });
    this.mesh.geometry.getAttribute('aLit').needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    if (this.hovered >= 0) this.paintHover(this.hovered, true);
    return matches;
  }

  paintHover(index, on) {
    if (index < 0 || !this.mesh) return;
    const matches = !this.filter || this.filter(this.buildings[index].node);
    this.paintBuilding(index, on ? HOVER : matches ? null : DIM, on || matches ? 1 : 0);
    this.mesh.geometry.getAttribute('aLit').needsUpdate = true;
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
    if (options.fly !== false) this.flyTo(new THREE.Vector3(b.x, top * 0.6, b.z), Math.max(60, this.cell * 40, this.heights[index] * 1.4 + Math.max(b.w, b.d) * 2.5));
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
    this.wantsAutoRotate = false;
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    direction.y = Math.max(direction.y, 0.8);
    direction.normalize();
    this.startFlight(target.clone().add(direction.multiplyScalar(distance)), target, duration);
  }

  /** Back to the overview shot. */
  flyHome(duration = 1.6) {
    if (duration === 0) {
      this.controls.target.set(0, 0, 0);
      this.camera.position.copy(HOME);
      this.flight = null;
      this.controls.autoRotate = this.wantsAutoRotate;
      return;
    }
    this.startFlight(HOME, new THREE.Vector3(0, 0, 0), duration);
  }

  /** Cinematic opening: dive from high above the city while it builds itself. */
  intro() {
    this.controls.autoRotate = false;
    this.controls.target.set(0, 0, 0);
    this.camera.position.copy(INTRO_FROM);
    this.startFlight(HOME, new THREE.Vector3(0, 0, 0), 3.8);
  }

  startFlight(toPos, toTarget, duration) {
    this.controls.autoRotate = false;
    this.flight = {
      t: 0, duration,
      fromPos: this.camera.position.clone(), fromTarget: this.controls.target.clone(),
      toPos: toPos.clone(), toTarget: toTarget.clone(),
    };
  }

  setAutoRotate(on) {
    this.wantsAutoRotate = on;
    if (!this.flight) this.controls.autoRotate = on;
  }

  /** Toggle the tilt-shift "miniature" look. */
  setMiniature(on) {
    this.tiltH.enabled = on;
    this.tiltV.enabled = on;
  }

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
      this.select(this.pick());
    });
  }

  /** Index of the building under the pointer, or -1. */
  pick() {
    if (!this.mesh) return -1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.mesh, false);
    return hits.length ? this.owner[hits[0].instanceId] : -1;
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
    const blurStep = 2.2; // pixels between tilt-shift samples
    this.tiltH.uniforms.uDelta.value.set(blurStep / w, 0);
    this.tiltV.uniforms.uDelta.value.set(0, blurStep / h);
    // Pixels per world unit at distance 1, for points sized in world units.
    this.glowScale = (h * this.renderer.getPixelRatio()) / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.applyGlowScale();
  }

  applyGlowScale() {
    for (const points of [this.traffic, this.antennaLights]) {
      if (points) points.material.uniforms.uScale.value = this.glowScale;
    }
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const time = (this.uniforms.uTime.value += dt);

    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.duration);
      const k = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2; // ease-in-out cubic
      this.camera.position.lerpVectors(f.fromPos, f.toPos, k);
      this.controls.target.lerpVectors(f.fromTarget, f.toTarget, k);
      if (f.t >= 1) {
        this.flight = null;
        this.controls.autoRotate = this.wantsAutoRotate;
      }
    }
    this.controls.update();
    this.updateHover();

    // Traffic and antenna lights fade in once the buildings have risen.
    const reveal = THREE.MathUtils.clamp((time - this.riseEnds + 0.6) / 1.2, 0, 1);
    for (const points of [this.traffic, this.antennaLights]) {
      if (!points) continue;
      points.material.uniforms.uTime.value = time;
      points.material.uniforms.uReveal.value = reveal;
    }
    this.stars.material.uniforms.uTime.value = time;
    this.beacon.material.opacity = 0.1 + Math.sin(time * 2.4) * 0.04;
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
      // Labels wait until the camera has landed: during a flight they would slide over an empty scene.
      const visible = onScreen && !crowded && !this.flight && this.uniforms.uTime.value > 1.2;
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
