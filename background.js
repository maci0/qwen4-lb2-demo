// The glow that follows the cursor on every page, and the WebGL scene behind the hero: grid cells that show
// random signs near the cursor, and two 3D sign matrices lit by the glow. Frames are drawn only while something
// moves. Without WebGL2, with reduced motion or with data saving, the static CSS background stays.

const GRID = 36; // px, equal to background-size of .hero-grid-bg
const SIDE = 12; // cubes per matrix side
const SHEETS = 2; // LittleBit-2 has two paths
const RIPPLES = 4;
const RIPPLE_SPEED = 900; // px/s
const RIPPLE_SECONDS = 1.8;

const root = document.documentElement;
const glow = document.querySelector(".page-glow");
const hero = document.querySelector(".hero");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const target = { x: 0, y: 0 };
const pos = { x: 0, y: 0 };
let followed = false; // the first pointer event ends the rest position of the style sheet
let lastInput = 0;
let lastFrame = 0;
let frame = 0;
let scene = null;

function wake() {
  if (!frame && !reducedMotion.matches) {
    lastFrame = performance.now();
    root.dataset.motion = "running";
    frame = requestAnimationFrame(tick);
  }
}

function tick(now) {
  const dt = Math.min((now - lastFrame) / 1000, 0.05);
  lastFrame = now;
  const ease = 1 - Math.exp(-dt * 7);
  pos.x += (target.x - pos.x) * ease;
  pos.y += (target.y - pos.y) * ease;
  let moving = Math.hypot(target.x - pos.x, target.y - pos.y) > 0.4;
  if (!moving) Object.assign(pos, target);
  if (followed) glow.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
  if (scene) moving = scene.draw(now / 1000, dt, Math.exp(-(now - lastInput) / 500)) || moving;
  if (moving || now - lastInput < 1500) {
    frame = requestAnimationFrame(tick);
  } else {
    frame = 0;
    root.dataset.motion = "still";
  }
}

function follow(event) {
  if (reducedMotion.matches) return;
  target.x = event.clientX;
  target.y = event.clientY;
  if (!followed) {
    followed = true;
    glow.classList.add("following");
  }
  lastInput = performance.now();
  wake();
}

const VERTEX = "void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }";

// Colors are sRGB values written directly; the output is premultiplied.
const FRAGMENT = `
uniform vec2 size;
uniform vec2 pointer;
uniform float ratio;
uniform float energy;
uniform float time;
uniform vec4 ripples[${RIPPLES}];
uniform vec3 amber;
uniform vec3 cyan;
uniform float strength;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y * ratio - gl_FragCoord.y) / ratio;
  vec2 cell = floor(p / ${GRID}.0);
  vec2 inside = p - cell * ${GRID}.0;
  float line = max(step(inside.x, 1.0), step(inside.y, 1.0));
  vec2 center = (cell + 0.5) * ${GRID}.0;

  float near = exp(-dot(p - pointer, p - pointer) / 52000.0);
  float cellNear = exp(-dot(center - pointer, center - pointer) / 30000.0);
  float ring = 0.0;
  float flips = 0.0;
  for (int i = 0; i < ${RIPPLES}; i++) {
    float age = ripples[i].z;
    if (age < 0.0) continue;
    float d = distance(center, ripples[i].xy) - age * ${RIPPLE_SPEED}.0;
    ring += exp(-d * d / 2600.0) * (1.0 - age / ${RIPPLE_SECONDS}) * ripples[i].w;
    flips += step(d, 0.0);
  }

  float seed = hash(cell);
  float turn = floor(time * (0.4 + seed) + seed * 7.0);
  float sign = step(0.5, fract(hash(cell + turn * 17.0) + 0.5 * flips));
  vec3 color = mix(cyan, amber, sign);
  vec2 edge = abs(inside - 0.5 * (${GRID}.0 + 1.0));
  float box = 1.0 - smoothstep(12.0, 13.5, max(edge.x, edge.y));
  float shown = step(0.35, hash(cell + turn * 5.0 + 3.0));
  float fill = box * strength * (cellNear * shown * (0.08 + 0.15 * energy) + 0.30 * ring);

  vec2 m = (p / size - vec2(0.5, 0.15)) / vec2(0.85, 0.75);
  float mask = 1.0 - smoothstep(0.35, 1.0, length(m));
  float grid = line * (0.07 * mask + 0.30 * near + 0.35 * ring) * strength;
  vec3 gridColor = mix(cyan, amber, clamp(near * 1.4 + ring, 0.0, 1.0));

  float alpha = clamp(fill + grid, 0.0, 0.6);
  vec3 rgb = (color * fill + gridColor * grid) / max(fill + grid, 1e-4);
  gl_FragColor = vec4(rgb * alpha, alpha);
}`;

const cssColor = (name) => getComputedStyle(root).getPropertyValue(name).trim();

function createScene(THREE) {
  const canvas = document.createElement("canvas");
  canvas.className = "hero-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setClearColor(0, 0);
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 10, 10000);

  const ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, -1, 1));
  const uniforms = {
    size: { value: new THREE.Vector2(1, 1) },
    pointer: { value: new THREE.Vector2() },
    ratio: { value: 1 },
    energy: { value: 0 },
    time: { value: 0 },
    ripples: { value: ripples },
    amber: { value: new THREE.Vector3() },
    cyan: { value: new THREE.Vector3() },
    strength: { value: 1 },
  };
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  world.add(backdrop);

  const count = SIDE * SIDE * SHEETS;
  const cubes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.8, 0.8, 0.34),
    new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.15 }),
    count,
  );
  cubes.frustumCulled = false;
  const matrices = new THREE.Group();
  matrices.add(cubes);
  world.add(matrices);
  const ambient = new THREE.HemisphereLight(0xffffff, 0x223044, 1);
  const lamp = new THREE.PointLight(0xffffff, 1, 900, 0); // px as scene units, no falloff inside its range
  world.add(ambient, lamp);

  // sign: the weight, angle: half turns shown so far (animated toward goal), lift: height toward the cursor
  const weights = Array.from({ length: count }, (_, i) => ({
    x: (i % SIDE) - (SIDE - 1) / 2,
    y: (Math.floor(i / SIDE) % SIDE) - (SIDE - 1) / 2,
    z: Math.floor(i / (SIDE * SIDE)) ? -2.6 : 0,
    angle: 0,
    goal: Math.random() < 0.5 ? 0 : 1,
    lift: 0,
    flipped: -1,
  }));
  for (const w of weights) w.angle = w.goal;

  const plus = new THREE.Color();
  const minus = new THREE.Color();
  const color = new THREE.Color();
  const dummy = new THREE.Object3D();
  const point = new THREE.Vector3();
  let width = 1;
  let height = 1;
  let clock = 0;

  function theme() {
    const light = root.dataset.theme === "light";
    plus.set(cssColor("--accent-amber"));
    minus.set(cssColor("--accent-cyan"));
    for (const [name, c] of [["amber", plus], ["cyan", minus]]) {
      const hex = c.getHex(); // sRGB
      uniforms[name].value.set(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
    }
    lamp.color.set(light ? 0xffe6c4 : 0xffe0b8); // a stronger tint turns the blue cubes green
    lamp.intensity = light ? 1.5 : 1.9;
    ambient.intensity = light ? 2.6 : 1.5;
    uniforms.strength.value = light ? 0.85 : 1;
  }

  function resize() {
    width = hero.clientWidth;
    height = hero.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    uniforms.size.value.set(width, height);
    uniforms.ratio.value = ratio;
    camera.aspect = width / height;
    camera.position.z = height / 2 / Math.tan((camera.fov * Math.PI) / 360); // 1 scene unit = 1 px at z = 0
    camera.updateProjectionMatrix();

    const base = hero.getBoundingClientRect();
    const text = hero.querySelector(".hero-top").getBoundingClientRect();
    const inner = hero.querySelector(".hero-inner").getBoundingClientRect();
    const free = Math.min(inner.right + 40, base.right) - text.right;
    matrices.visible = free >= 220;
    matrices.position.set(text.right + free / 2 - base.left - width / 2, height / 2 - (text.top - base.top + text.height * 0.44), 0);
    matrices.scale.setScalar(Math.min(free, 350) / (SIDE * 1.28));
  }

  function draw(now, dt, energy) {
    const base = hero.getBoundingClientRect();
    if (base.bottom <= 0 || base.top >= window.innerHeight) return false;
    const x = (followed ? pos.x : width / 2) - base.left;
    const y = (followed ? pos.y : 40) - base.top;
    let moving = false;
    clock += dt * energy;
    uniforms.time.value = clock;
    uniforms.energy.value = energy;
    uniforms.pointer.value.set(x, y);
    for (const r of ripples) {
      if (r.z < 0) continue;
      r.z += dt;
      if (r.z > RIPPLE_SECONDS) r.z = -1;
      moving = true;
    }

    if (matrices.visible) {
      matrices.rotation.set(-0.35 + (y / height - 0.3) * 0.5, -0.62 + (x / width - 0.5) * 0.7, 0.08);
      matrices.updateMatrixWorld();
      const ease = 1 - Math.exp(-dt * 9);
      const px = x - width / 2;
      const py = height / 2 - y;
      weights.forEach((w, i) => {
        point.set(w.x, w.y, w.z).applyMatrix4(matrices.matrixWorld);
        const scale = camera.position.z / (camera.position.z - point.z);
        const sx = point.x * scale;
        const sy = point.y * scale;
        const near = followed ? Math.exp(-((sx - px) ** 2 + (sy - py) ** 2) / 5200) : 0;
        if (near > 0.3 && energy > 0.6 && now - w.flipped > 0.7 && Math.random() < dt * 6) {
          w.goal += 1;
          w.flipped = now;
        }
        for (const r of ripples) {
          const front = r.z * RIPPLE_SPEED - Math.hypot(sx + width / 2 - r.x, height / 2 - sy - r.y);
          if (r.z >= 0 && front >= 0 && front < RIPPLE_SPEED * dt * 1.01) w.goal += 1;
        }
        w.lift += (near * 1.5 - w.lift) * ease;
        w.angle += (w.goal - w.angle) * ease;
        if (Math.abs(w.goal - w.angle) > 0.004 || Math.abs(near * 1.5 - w.lift) > 0.004) moving = true;
        else w.angle = w.goal;
        dummy.position.set(w.x, w.y, w.z + w.lift);
        dummy.rotation.set(w.angle * Math.PI, 0, 0);
        dummy.updateMatrix();
        cubes.setMatrixAt(i, dummy.matrix);
        color.lerpColors(plus, minus, (1 - Math.cos(w.angle * Math.PI)) / 2);
        if (w.z < 0) color.multiplyScalar(0.62); // the rear path
        cubes.setColorAt(i, color);
      });
      cubes.instanceMatrix.needsUpdate = true;
      cubes.instanceColor.needsUpdate = true;
      lamp.position.set(px, py, 210);
    }
    renderer.render(world, camera);
    return moving;
  }

  function ripple(event) {
    const base = hero.getBoundingClientRect();
    const oldest = ripples.reduce((a, b) => (b.z < 0 || (a.z >= 0 && b.z > a.z) ? b : a));
    oldest.set(event.clientX - base.left, event.clientY - base.top, 0, 1);
  }

  theme();
  hero.prepend(canvas);
  resize();
  new ResizeObserver(() => {
    resize();
    wake();
  }).observe(hero);
  new MutationObserver(() => {
    theme();
    wake();
  }).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  hero.addEventListener("pointerdown", (event) => {
    if (!reducedMotion.matches) ripple(event);
  });
  window.addEventListener("scroll", () => {
    if (hero.getBoundingClientRect().bottom > 0) wake();
  }, { passive: true });
  canvas.addEventListener("webglcontextlost", () => {
    scene = null;
    hero.classList.remove("live");
    canvas.remove();
  });
  return { draw };
}

async function startScene() {
  if (reducedMotion.matches || navigator.connection?.saveData || !window.WebGL2RenderingContext) return;
  try {
    scene = createScene(await import("./vendor/three.js"));
    hero.classList.add("live");
    wake();
  } catch (error) {
    console.info("The hero keeps its static background:", error.message);
  }
}

if (glow) {
  root.dataset.motion = "still";
  window.addEventListener("pointermove", follow, { passive: true });
  window.addEventListener("pointerdown", follow, { passive: true });
  if (hero) {
    const idle = window.requestIdleCallback ?? ((run) => setTimeout(run, 200));
    if (document.readyState === "complete") idle(startScene);
    else window.addEventListener("load", () => idle(startScene), { once: true });
  }
}
