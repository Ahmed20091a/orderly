"use client";

import { useEffect, useRef } from "react";
import {
  AmbientLight,
  Box3,
  CanvasTexture,
  CircleGeometry,
  Clock,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  RingGeometry,
  Scene,
  ACESFilmicToneMapping,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { watchPage } from "./mascot-events";

/**
 * Robot model: free CC0 asset from grab3d.com (see public/models/README.txt). The mesh is a single static body,
 * so the motion is done on the whole figure: breathing, floating, head turn toward the pointer and the focused field,
 * nods while typing, a hello, a spin with a hop, and a jump on submit.
 */

function glowTexture(inner: string, outer: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, inner);
    grad.addColorStop(1, outer);
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  return new CanvasTexture(c);
}

export default function MascotModel({ calm, onFail, onReady, onProgress }: { calm: boolean; onFail: (why: string) => void; onReady: () => void; onProgress: (pct: number) => void }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const nav = navigator as Navigator & { deviceMemory?: number };
    const weak = (nav.deviceMemory ?? 8) < 4 || (nav.hardwareConcurrency ?? 8) < 4;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: !weak, alpha: true, powerPreference: "high-performance" });
    } catch {
      onFail("WebGL غير متاح في المتصفح");
      return;
    }
    let disposed = false;
    let frame = 0;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, weak ? 1 : 1.75));
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = "block h-full w-full";
    renderer.domElement.setAttribute("aria-hidden", "true");
    el.appendChild(renderer.domElement);

    const scene = new Scene();
    const pmrem = new PMREMGenerator(renderer);
    let envTex: { dispose: () => void } | undefined;
    try {
      const tex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      envTex = tex;
      scene.environment = tex;
    } catch {
      // some graphics drivers cannot build the reflection map; the lights below still light the robot
    }
    renderer.domElement.addEventListener("webglcontextlost", (ev) => {
      ev.preventDefault();
      if (!disposed) onFail("الكارت الرسومي قفل السياق (context lost)");
    });
    scene.add(new AmbientLight(0xffffff, 0.25));
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(2.5, 4, 5);
    scene.add(key);
    const rim = new DirectionalLight(new Color("#13bd85"), 3);
    rim.position.set(-4, 2.5, -3);
    scene.add(rim);
    const eyeLight = new PointLight(0x7fe3ff, 0, 3);
    scene.add(eyeLight);

    const camera = new PerspectiveCamera(28, 1, 0.1, 100);
    const rig = new Group();
    scene.add(rig);

    const clock = new Clock();
    const armOpen = { value: new Vector2(0, 0) };
    const legStep = { value: new Vector2(0, 0) };
    const armFwd = { value: new Vector2(0, 0) };
    let walkW = 0;
    let tau = 0;
    let gait = 0;
    let walkYaw = 0;
    let rigX = 0;
    let rigZ = 0;
    let model: Object3D | undefined;
    let height = 1.5;
    let shadow: Mesh | undefined;
    let ring: Mesh | undefined;

    function resize() {
      if (!el) return;
      const w = el.clientWidth || 300;
      const h = el.clientHeight || 300;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      fit();
    }
    function fit() {
      const dist = (height / 2 / Math.tan((camera.fov * Math.PI) / 360)) * 1.2 / Math.min(1, camera.aspect * 1.25);
      camera.position.set(0, height * 0.5, dist);
      camera.lookAt(0, height * 0.45, 0);
    }
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    // behavior state
    let tx = 0;
    let ty = 0;
    let yaw = 0;
    let pitch = 0;
    let attention = 0;
    let attX = 0;
    let attY = 0;
    let nod = 0;
    let cheer = 0;
    let action: { kind: "hello" | "spin"; t0: number; dur: number } | null = null;
    let nextAction = 2.2;
    let lastPointer = 0;

    const stop = watchPage((s) => {
      const now = clock.elapsedTime;
      const r = el.getBoundingClientRect();
      if (s.kind === "move" && s.x !== undefined && s.y !== undefined) {
        lastPointer = now;
        tx = Math.max(-1, Math.min(1, (s.x - (r.left + r.width / 2)) / Math.max(320, window.innerWidth * 0.5)));
        ty = Math.max(-1, Math.min(1, (s.y - (r.top + r.height * 0.3)) / Math.max(240, window.innerHeight * 0.5)));
      } else if (s.kind === "focus" && s.x !== undefined && s.y !== undefined) {
        attention = now + 4;
        attX = Math.max(-1, Math.min(1, (s.x - (r.left + r.width / 2)) / Math.max(320, window.innerWidth * 0.45)));
        attY = Math.max(-1, Math.min(1, (s.y - (r.top + r.height * 0.3)) / Math.max(240, window.innerHeight * 0.5)));
      } else if (s.kind === "type") {
        nod = 1;
        attention = now + 3;
      } else if (s.kind === "submit") {
        cheer = 1;
      } else if (s.kind === "blur") {
        attention = 0;
      }
    });

    new GLTFLoader().load(
      "/models/robot.glb",
      (gltf) => {
        if (disposed) return;
        model = gltf.scene;
        model.traverse((o) => {
          const m = o as Mesh;
          if (!m.isMesh) return;
          for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
            mat.onBeforeCompile = (sh) => {
              sh.uniforms.uOpen = armOpen;
              sh.uniforms.uStep = legStep;
              sh.uniforms.uFwd = armFwd;
              sh.vertexShader = sh.vertexShader
                .replace("#include <common>", "#include <common>\nuniform vec2 uOpen;\nuniform vec2 uStep;\nuniform vec2 uFwd;")
                .replace(
                  "#include <begin_vertex>",
                  `#include <begin_vertex>
                  float sd = position.x < 0.0 ? -1.0 : 1.0;
                  float aw = smoothstep(0.17, 0.3, abs(position.x)) * smoothstep(0.35, 0.5, position.y);
                  float ag = (sd < 0.0 ? uOpen.x : uOpen.y) * aw * sd;
                  vec2 ad = vec2(position.x - sd * 0.17, position.y - 1.12);
                  transformed.xy = vec2(sd * 0.17, 1.12) + vec2(ad.x * cos(ag) - ad.y * sin(ag), ad.x * sin(ag) + ad.y * cos(ag));
                  float fa = aw * (sd < 0.0 ? uFwd.x : uFwd.y);
                  vec2 fd = vec2(transformed.y - 1.12, transformed.z);
                  vec2 fr = vec2(fd.x * cos(fa) - fd.y * sin(fa), fd.x * sin(fa) + fd.y * cos(fa));
                  transformed.y = 1.12 + fr.x;
                  transformed.z = fr.y;
                  float lw = (1.0 - smoothstep(0.45, 0.78, position.y)) * (1.0 - smoothstep(0.17, 0.25, abs(position.x)));
                  float ls = clamp(position.x / 0.05, -1.0, 1.0);
                  float la = lw * ls * (ls < 0.0 ? uStep.x : uStep.y) * sign(ls);
                  vec2 ld = vec2(position.y - 0.72, position.z);
                  vec2 lr = vec2(ld.x * cos(la) - ld.y * sin(la), ld.x * sin(la) + ld.y * cos(la));
                  transformed.y = mix(transformed.y, 0.72 + lr.x, step(0.001, lw));
                  transformed.z = mix(transformed.z, lr.y, step(0.001, lw));`,
                );
            };
            mat.needsUpdate = true;
          }
        });
        const box = new Box3().setFromObject(model);
        const size = box.getSize(new Vector3());
        const center = box.getCenter(new Vector3());
        model.position.set(-center.x, -box.min.y, -center.z);
        rig.add(model);
        height = size.y;
        eyeLight.position.set(0, height * 0.84, 0.5);
        const sm = new MeshBasicMaterial({ map: glowTexture("rgba(0,0,0,0.65)", "rgba(0,0,0,0)"), transparent: true, depthWrite: false });
        shadow = new Mesh(new CircleGeometry(height * 0.42, 40), sm);
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.002;
        scene.add(shadow);
        ring = new Mesh(new RingGeometry(height * 0.36, height * 0.375, 64), new MeshBasicMaterial({ color: 0x13bd85, transparent: true, opacity: 0.6, side: DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.004;
        scene.add(ring);
        resize();
        el.dataset.ready = "1";
        onReady();
      },
      (e) => {
        if (e.lengthComputable && e.total > 0) onProgress(Math.round((e.loaded / e.total) * 100));
        else onProgress(Math.min(95, Math.round(e.loaded / 14400)));
      },
      (err) => onFail(`تعذر تحميل ملف الروبوت: ${String((err as { message?: string })?.message ?? err).slice(0, 90)}`),
    );
    const slow = setTimeout(() => {
      if (!model) onFail("التحميل بطيء، الروبوت المسطح شغال");
    }, 90000);

    const frameGap = weak ? 1 / 30 : 0;
    let acc = 0;
    function tick() {
      frame = requestAnimationFrame(tick);
      const dt = clock.getDelta();
      acc += dt;
      if (acc < frameGap) return;
      const d = Math.min(acc, 0.05);
      acc = 0;
      const t = clock.elapsedTime;
      if (model) {
        // what to look at (used while standing)
        const attending = t < attention;
        const idle = t - lastPointer > 6 && !attending;
        const gx = attending ? attX : idle ? Math.sin(t * 0.45) * 0.5 : tx;
        const gy = attending ? attY : idle ? Math.sin(t * 0.3) * 0.2 : ty;
        const k = 1 - Math.exp(-d * 5);
        yaw += (gx * 0.6 - yaw) * k;
        pitch += (gy * 0.22 - pitch) * k;

        // walk / stand schedule: walk about 9 s, stop and wave about 3 s
        const cycle = 12;
        const ct = (t + 1.5) % cycle;
        const wantWalk = ct < 9 && t > 1.2 ? 1 : 0;
        walkW += (wantWalk - walkW) * (1 - Math.exp(-d * 2.4));
        const sp = walkW;
        // path inside the panel: x side to side, z toward and away from the viewer
        tau += d * 0.5 * sp;
        const px = 0.3 * Math.sin(tau * 0.9) * height * 0.62;
        const pz = (-0.2 + 0.22 * Math.sin(tau * 0.55 + 1.1)) * height * 0.8;
        const vx = 0.3 * 0.9 * Math.cos(tau * 0.9) * height * 0.62;
        const vz = 0.22 * 0.55 * Math.cos(tau * 0.55 + 1.1) * height * 0.8;
        const dist = Math.hypot(vx, vz) * 0.5;
        gait += d * dist * sp * 7.5;
        const face = Math.atan2(vx, vz);
        let dy2 = face - walkYaw;
        dy2 = Math.atan2(Math.sin(dy2), Math.cos(dy2));
        if (sp > 0.15) walkYaw += dy2 * (1 - Math.exp(-d * 4));
        else walkYaw += (0 - walkYaw) * (1 - Math.exp(-d * 2));
        // stay in the panel when the walk starts from a different spot
        rigX += (px * sp - rigX) * (1 - Math.exp(-d * 3));
        rigZ += (pz * sp - rigZ) * (1 - Math.exp(-d * 3));

        if (!calm && sp < 0.05 && !action && t > nextAction) {
          action = { kind: "hello", t0: t, dur: 2.4 };
          nextAction = t + 6;
        }
        let aYaw = 0;
        let aRoll = 0;
        let aHop = 0;
        if (action) {
          const p = (t - action.t0) / action.dur;
          if (p >= 1) action = null;
          else {
            const env = Math.sin(Math.PI * p);
            aRoll = Math.sin(t * 10) * 0.1 * env;
            aHop = Math.abs(Math.sin(t * 5.5)) * 0.03 * height * env;
            aYaw = Math.sin(t * 3.2) * 0.3 * env;
          }
        }
        nod = Math.max(0, nod - d * 2.2);
        cheer = Math.max(0, cheer - d * 1.3);
        const jump = calm ? 0 : Math.sin(Math.PI * (1 - cheer)) * (cheer > 0 ? 0.12 * height : 0);
        const breathe = 1 + Math.sin(t * 1.7) * 0.01;
        const float = Math.sin(t * 1.3) * 0.01 * height * (1 - sp);
        const bob = Math.abs(Math.sin(gait)) * 0.022 * height * sp;
        const lift = float + aHop + jump + bob;

        // limbs: legs and arms swing in opposite phase; standing shows the open welcome pose
        const stand = 1 - sp;
        const ph = Math.sin(gait);
        const open = stand * (0.7 + Math.sin(t * 2.1) * (calm ? 0.12 : 0.2)) * Math.min(1, t / 1.6) + sp * 0.07;
        armOpen.value.set(open, open);
        const armSwing = sp * 0.5;
        armFwd.value.set(-ph * armSwing, ph * armSwing);
        const stride = sp * 0.38;
        legStep.value.set(ph * stride, -ph * stride);

        rig.position.set(rigX, lift, rigZ);
        rig.rotation.y = walkYaw + (yaw + aYaw) * stand;
        rig.rotation.x = pitch * stand + sp * 0.05 + Math.sin(t * 14) * nod * (calm ? 0 : 0.05);
        rig.rotation.z = aRoll + Math.sin(gait) * 0.035 * sp + Math.sin(t * 0.9) * 0.012 * stand;
        rig.scale.set(1, breathe, 1);
        if (shadow) {
          shadow.position.set(rigX, 0.002, rigZ);
          shadow.scale.setScalar(Math.max(0.6, 1 - lift / (height * 0.5)));
        }
        if (ring) {
          ring.position.set(rigX, 0.004, rigZ);
          const q = (t * 0.5) % 1;
          ring.scale.setScalar(0.85 + q * 0.5);
          (ring.material as MeshBasicMaterial).opacity = 0.55 * (1 - q) * stand;
        }
        eyeLight.intensity = 1.2 + Math.sin(t * 2.2) * 0.5 + (attending ? 1 : 0);
      }
      try {
        renderer.render(scene, camera);
      } catch (e) {
        cancelAnimationFrame(frame);
        if (!disposed) onFail(`خطأ في الرسم: ${String((e as Error)?.message ?? e).slice(0, 90)}`);
      }
    }
    tick();

    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(frame);
      else {
        clock.getDelta();
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      clearTimeout(slow);
      cancelAnimationFrame(frame);
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      ro.disconnect();
      envTex?.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [calm, onFail, onReady, onProgress]);

  return <div ref={host} className="h-full w-full" />;
}
