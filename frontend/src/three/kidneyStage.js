import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * Create a lightweight Three.js stage that loads the HuBMAP 3D kidney GLB
 * and transitions into a flat PAS histology tile as scroll progress advances.
 */
export async function initKidneyStage(canvas, { onLoaded, onError }) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 0.08, 4.2);

  // Stain-inspired lighting: slide-glass key, PAS magenta rim, haematoxylin cool fill
  const ambient = new THREE.AmbientLight(0xe7ece8, 0.75);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xfff4f7, 2.0);
  keyLight.position.set(3.2, 3.8, 4.2);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xb4235a, 2.2);
  rimLight.position.set(-4.0, -1.2, -2.5);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0x6d84c9, 0.9);
  fillLight.position.set(0.5, -3.5, 2.0);
  scene.add(fillLight);

  const kidneyGroup = new THREE.Group();
  scene.add(kidneyGroup);

  const kidneyMaterials = [];

  const loader = new GLTFLoader();
  let gltf;
  try {
    gltf = await loader.loadAsync("/models/kidney.glb");
  } catch (err) {
    renderer.dispose();
    onError?.(err);
    return null;
  }

  const root = gltf.scene;
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const normScale = 2.05 / maxDim;
  root.scale.setScalar(normScale);
  root.position.sub(center.multiplyScalar(normScale));

  root.traverse((obj) => {
    if (obj.isMesh) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0x9e3259),
        emissive: new THREE.Color(0x220813),
        roughness: 0.42,
        metalness: 0.04,
        clearcoat: 0.35,
        clearcoatRoughness: 0.3,
        transparent: true,
        opacity: 1,
      });
      obj.material = mat;
      kidneyMaterials.push(mat);
    }
  });

  kidneyGroup.add(root);
  // Slight natural anatomical tilt
  kidneyGroup.rotation.set(0.18, -0.45, 0.12);

  // Subtle orbital reticle rings for microscope depth feel
  const ringGeom = new THREE.RingGeometry(1.38, 1.4, 96);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xc8f031,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
  });
  const reticle = new THREE.Mesh(ringGeom, ringMat);
  reticle.rotation.x = Math.PI * 0.38;
  scene.add(reticle);

  const state = {
    heroProgress: 0, // 0..1 during Hero
    diveProgress: 0, // 0..1 during Into the tissue
    ambientAngle: 0,
    disposed: false,
  };

  function resize() {
    if (state.disposed) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  resize();
  window.addEventListener("resize", resize);

  let rafId = 0;
  let lastTime = performance.now();

  function renderFrame(now) {
    if (state.disposed) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    // Gentle idle drift + scroll-driven rotation
    state.ambientAngle += dt * 0.22;

    const rotY = -0.45 + state.ambientAngle + state.heroProgress * Math.PI * 1.15;
    const rotX = 0.18 + Math.sin(state.heroProgress * Math.PI) * 0.22;
    kidneyGroup.rotation.y = rotY;
    kidneyGroup.rotation.x = rotX;

    // Dive into the kidney cortex as diveProgress goes 0 -> 1
    const dive = state.diveProgress;
    const scaleBoost = 1 + dive * 2.4;
    kidneyGroup.scale.setScalar(scaleBoost);
    camera.position.z = 4.2 - dive * 2.7;
    camera.position.y = 0.08 * (1 - dive);

    const kOpacity = Math.max(0, 1 - dive * 1.35);
    for (const m of kidneyMaterials) {
      m.opacity = kOpacity;
    }
    kidneyGroup.visible = kOpacity > 0.01;

    reticle.rotation.z = state.ambientAngle * 0.5 + state.heroProgress * 1.2;
    ringMat.opacity = Math.max(0, 0.22 * (1 - dive * 1.8));
    reticle.visible = ringMat.opacity > 0.01;

    renderer.render(scene, camera);
    rafId = requestAnimationFrame(renderFrame);
  }

  rafId = requestAnimationFrame(renderFrame);
  onLoaded?.();

  return {
    setProgress({ hero, dive }) {
      if (typeof hero === "number") state.heroProgress = hero;
      if (typeof dive === "number") state.diveProgress = dive;
    },
    destroy() {
      state.disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      ringGeom.dispose();
      ringMat.dispose();
      for (const m of kidneyMaterials) m.dispose();
      renderer.dispose();
    },
  };
}
