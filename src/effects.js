/**
 * Post-processing shaders and glowing point materials (stars, traffic, antenna lights).
 * Kept apart from city.js so the scene code stays readable.
 */
import * as THREE from 'three';

/**
 * Tilt-shift blur (the "miniature model" look). Run twice: once horizontally, once vertically.
 * Pixels near the horizontal focus band stay sharp; blur grows towards the top and bottom.
 */
export const TiltShiftShader = {
  uniforms: {
    tDiffuse: { value: null },
    uDelta: { value: new THREE.Vector2(0, 0) }, // one blur step, in UV units
    uFocus: { value: 0.52 },                     // vertical position of the sharp band (0 = bottom)
    uRange: { value: 0.12 },                     // half-height of the sharp band
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uDelta;
    uniform float uFocus;
    uniform float uRange;
    varying vec2 vUv;
    void main() {
      float amount = smoothstep(uRange, uRange + 0.32, abs(vUv.y - uFocus));
      // 9-tap gaussian, scaled by how far we are from the focus band
      float weights[5];
      weights[0] = 0.2270; weights[1] = 0.1946; weights[2] = 0.1216; weights[3] = 0.0541; weights[4] = 0.0162;
      vec4 color = texture2D(tDiffuse, vUv) * weights[0];
      for (int i = 1; i < 5; i++) {
        vec2 offset = uDelta * float(i) * amount;
        color += texture2D(tDiffuse, vUv + offset) * weights[i];
        color += texture2D(tDiffuse, vUv - offset) * weights[i];
      }
      gl_FragColor = color;
    }`,
};

/**
 * Final grade: soft vignette and cool, blue-tinted shadows. No film grain on purpose:
 * grain is exactly the "pixel noise" we are removing.
 */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.5 },
  },
  vertexShader: TiltShiftShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      float edge = smoothstep(0.32, 0.9, distance(vUv, vec2(0.5)));
      color.rgb *= 1.0 - edge * uVignette;
      float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
      color.rgb = mix(color.rgb * vec3(0.84, 0.93, 1.16), color.rgb, smoothstep(0.0, 0.45, luma));
      gl_FragColor = color;
    }`,
};

/** Soft round sprite shared by every glowing point material. */
const SOFT_DOT = /* glsl */ `
  float softDot() {
    float d = length(gl_PointCoord - 0.5);
    return smoothstep(0.5, 0.0, d);
  }
`;

/**
 * Stars on a dome: fixed screen size, slow twinkle, unaffected by fog.
 * @param {number} pixelRatio
 */
export function createStars(pixelRatio) {
  const count = 1400;
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // Uniform points on the upper part of a sphere, kept above the horizon haze.
    const u = Math.random() * Math.PI * 2;
    const v = 0.08 + Math.random() * 0.92;
    const r = 7000;
    const y = v;
    const ring = Math.sqrt(1 - y * y);
    positions.set([Math.cos(u) * ring * r, y * r, Math.sin(u) * ring * r], i * 3);
    sizes[i] = (Math.random() < 0.08 ? 2.6 : 1.2 + Math.random()) * pixelRatio;
    phases[i] = Math.random() * 6.28;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vAlpha = 0.55 + 0.45 * sin(uTime * 1.1 + aPhase);
        gl_PointSize = aSize;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${SOFT_DOT}
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vec3(0.78, 0.85, 1.0) * softDot() * vAlpha * 0.9, 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = -1;
  return points;
}

/**
 * A moon: a camera-facing sprite with a radial glow texture; bloom adds the halo.
 */
export function createMoon() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const halo = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  halo.addColorStop(0, 'rgba(255,248,230,1)');
  halo.addColorStop(0.18, 'rgba(255,244,220,1)');
  halo.addColorStop(0.22, 'rgba(190,205,255,0.35)');
  halo.addColorStop(0.55, 'rgba(120,140,220,0.08)');
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, color: 0xffffff, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  }));
  sprite.scale.setScalar(1500);
  sprite.position.set(-3100, 2500, -4600);
  sprite.renderOrder = -1;
  return sprite;
}

/**
 * Glowing points whose size is given in world units (they shrink with distance),
 * with a minimum on-screen size so they never collapse into flickering sub-pixel dots.
 * Used for traffic (moving along street rings) and antenna lights (blinking).
 */
function glowMaterial(vertexBody, extraAttributes) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: 1 },      // world units
      uScale: { value: 500 },   // pixels per world unit at distance 1
      uReveal: { value: 0 },    // fades in once the city has risen
      uFog: { value: 0.00075 }, // same density as the scene fog
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${extraAttributes}
      uniform float uTime;
      uniform float uSize;
      uniform float uScale;
      uniform float uReveal;
      uniform float uFog;
      varying vec3 vColor;
      varying float vAlpha;
      ${vertexBody}`,
    fragmentShader: /* glsl */ `
      ${SOFT_DOT}
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vColor * softDot() * vAlpha, 1.0);
      }`,
  });
}

/** Shared ending of the glow vertex shaders: world-size point with a 2.5 px floor. */
const PLACE_POINT = /* glsl */ `
  vec4 mv = modelViewMatrix * vec4(worldPos, 1.0);
  gl_Position = projectionMatrix * mv;
  float pixels = size * uScale / max(-mv.z, 1.0);
  gl_PointSize = max(pixels, 2.5);
  vAlpha *= clamp(pixels / 2.5, 0.25, 1.0) * uReveal;   // tiny far points fade instead of shimmering
  float fogDistance = uFog * -mv.z;
  vAlpha *= exp(-fogDistance * fogDistance);             // same exp2 fog as the buildings
`;

/**
 * Traffic: each car is 3 points (head + 2 trail points) driving around a district's street ring.
 * Positions are computed on the GPU from time, so 2,000 cars cost nothing on the CPU.
 * @param {{ x: number, z: number, hx: number, hz: number, y: number }[]} rings
 * @param {number} cell - typical window size, used to scale cars and speed to the city
 * @param {number} maxCars
 */
export function createTraffic(rings, cell, maxCars) {
  const perimeter = (r) => 4 * (r.hx + r.hz);
  const total = rings.reduce((s, r) => s + perimeter(r), 0);
  const spacing = Math.max(cell * 10, total / maxCars);
  const cars = [];
  for (const ring of rings) {
    const n = Math.floor(perimeter(ring) / spacing);
    for (let i = 0; i < n; i++) cars.push({ ring, phase: Math.random(), headlights: Math.random() < 0.55 });
  }
  const pointCount = cars.length * 3;
  const rect = new Float32Array(pointCount * 4);
  const motion = new Float32Array(pointCount * 3);
  const colors = new Float32Array(pointCount * 3);
  const trail = new Float32Array(pointCount);
  cars.forEach((car, c) => {
    const speed = cell * (5 + Math.random() * 6) * (car.headlights ? 1 : -1);
    const color = car.headlights ? [2.2, 2.0, 1.6] : [2.4, 0.35, 0.25];
    for (let k = 0; k < 3; k++) {
      const p = c * 3 + k;
      rect.set([car.ring.x, car.ring.z, car.ring.hx, car.ring.hz], p * 4);
      motion.set([car.phase, speed, car.ring.y], p * 3);
      colors.set(color, p * 3);
      trail[p] = k;
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pointCount * 3), 3));
  geometry.setAttribute('aRect', new THREE.BufferAttribute(rect, 4));
  geometry.setAttribute('aMotion', new THREE.BufferAttribute(motion, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aTrail', new THREE.BufferAttribute(trail, 1));

  const material = glowMaterial(/* glsl */ `
    // Point on a rectangle ring centred on r.xy with half-sizes r.zw; t in [0, 1).
    vec2 ringPoint(vec4 r, float t) {
      float w = 2.0 * r.z;
      float d = 2.0 * r.w;
      float s = t * 2.0 * (w + d);
      if (s < w) return r.xy + vec2(-r.z + s, -r.w);
      if (s < w + d) return r.xy + vec2(r.z, -r.w + (s - w));
      if (s < 2.0 * w + d) return r.xy + vec2(r.z - (s - w - d), r.w);
      return r.xy + vec2(-r.z, r.w - (s - 2.0 * w - d));
    }
    void main() {
      float per = 4.0 * (aRect.z + aRect.w);
      float lag = sign(aMotion.y) * aTrail * uSize * 0.9;
      float t = fract(aMotion.x + (uTime * aMotion.y - lag) / per);
      vec2 p = ringPoint(aRect, t);
      vec3 worldPos = vec3(p.x, aMotion.z, p.y);
      vColor = aColor;
      vAlpha = 1.0 - aTrail * 0.33;
      float size = uSize * (1.0 - aTrail * 0.22);
      ${PLACE_POINT}
    }`, /* glsl */ `
    attribute vec4 aRect;
    attribute vec3 aMotion;
    attribute vec3 aColor;
    attribute float aTrail;`);
  material.uniforms.uSize.value = Math.max(0.35, cell * 0.55);
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.userData.cars = cars.length;
  return points;
}

/**
 * Blinking red aviation lights on top of the antennas.
 * @param {THREE.Vector3[]} tips
 * @param {number} size - world units
 */
export function createAntennaLights(tips, size) {
  const positions = new Float32Array(tips.length * 3);
  const phases = new Float32Array(tips.length);
  tips.forEach((tip, i) => { positions.set([tip.x, tip.y, tip.z], i * 3); phases[i] = Math.random(); });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  const material = glowMaterial(/* glsl */ `
    void main() {
      vec3 worldPos = position;
      float beat = fract(uTime * 0.6 + aPhase);
      vAlpha = smoothstep(0.0, 0.08, beat) * (1.0 - smoothstep(0.25, 0.45, beat));
      vColor = vec3(2.2, 0.2, 0.14);
      float size = uSize;
      ${PLACE_POINT}
    }`, 'attribute float aPhase;');
  material.uniforms.uSize.value = size;
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}
