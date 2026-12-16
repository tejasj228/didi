"use client";
import React, { useEffect, useRef, useState } from "react";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Button } from "antd";
import {
  PauseOutlined,
  PlayCircleOutlined,
  UndoOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from "@ant-design/icons";
import { buildGarments, buildMannequinBase } from "../lib/mannequin";

const VIEWS = [
  { id: "front", label: "Front", pos: [0, 1.0, 4.35] },
  { id: "angle", label: "3/4", pos: [1.5, 1.04, 4.08] },
  { id: "side", label: "Side", pos: [4.3, 1.0, 0.15] },
  { id: "back", label: "Back", pos: [0, 1.02, -4.35] },
];

class FittingBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { crashed: false };
  }
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  render() {
    if (this.state.crashed) {
      return (
        <div className="fitting">
          <div className="stage3d">
            3D preview unavailable on this browser. Reload to retry.
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function Fitting3DInner({ pieces }) {
  const hostRef = useRef(null);
  const apiRef = useRef(null);
  const sceneCtxRef = useRef(null);
  const [error, setError] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [activeView, setActiveView] = useState("angle");

  const pieceSignature = pieces
    .map((p) =>
      [
        p?.id,
        p?.category,
        p?.colorName,
        p?.secondaryColor,
        p?.subCategory,
        p?.pattern,
        p?.fabricRGB?.join(),
      ].join(),
    )
    .join("|");

  // 1. Mount WebGLRenderer + Lights + Static Mannequin Body ONCE (instant, zero teardown!)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer;
    try {
      renderer = new T.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
        preserveDrawingBuffer: true,
      });
    } catch {
      setError(true);
      return;
    }

    let alive = true;
    let rafId = 0;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    host.appendChild(renderer.domElement);

    const scene = new T.Scene();

    // Editorial portrait perspective camera
    const camera = new T.PerspectiveCamera(28, 1, 0.1, 30);
    camera.position.set(1.5, 1.04, 4.08);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.9, 0);
    controls.enablePan = false;
    controls.enableDamping = !reducedMotion;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.1;
    controls.maxDistance = 6.2;
    controls.minPolarAngle = 0.85;
    controls.maxPolarAngle = 1.72;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 1.8;
    controls.update();
    controls.saveState();

    // Fast, crisp 3-point photographic studio lighting (zero PMREM compile stall)
    const hemi = new T.HemisphereLight(0xfafafa, 0x32323c, 0.9);
    scene.add(hemi);

    const keyLight = new T.DirectionalLight(0xfffdf8, 1.8);
    keyLight.position.set(2.4, 4.4, 3.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 10;
    keyLight.shadow.camera.left = -1.2;
    keyLight.shadow.camera.right = 1.2;
    keyLight.shadow.camera.top = 2.2;
    keyLight.shadow.camera.bottom = -0.3;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.015;
    keyLight.shadow.radius = 2.5;
    scene.add(keyLight);

    const rimLight = new T.DirectionalLight(0xe4e4ec, 0.9);
    rimLight.position.set(-2.6, 2.8, -2.6);
    scene.add(rimLight);

    const fillLight = new T.DirectionalLight(0xf5f5f7, 0.45);
    fillLight.position.set(-2.2, 1.2, 2.0);
    scene.add(fillLight);

    let needsRender = true;
    let targetPos = null;

    const requestDraw = () => {
      needsRender = true;
    };

    const cleanupBase = buildMannequinBase(scene);
    sceneCtxRef.current = { scene, requestDraw };

    const onControlChange = () => {
      needsRender = true;
    };
    const onControlStart = () => {
      targetPos = null;
    };
    controls.addEventListener("change", onControlChange);
    controls.addEventListener("start", onControlStart);

    const updateSize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.fov = w / h < 0.72 ? 32 : 28;
      camera.updateProjectionMatrix();
      needsRender = true;
    };

    const ro = new ResizeObserver(updateSize);
    ro.observe(host);
    updateSize();

    const tick = () => {
      if (!alive) return;
      rafId = requestAnimationFrame(tick);

      if (targetPos) {
        if (reducedMotion) {
          camera.position.copy(targetPos);
          targetPos = null;
        } else {
          camera.position.lerp(targetPos, 0.16);
          if (camera.position.distanceTo(targetPos) < 0.01) {
            camera.position.copy(targetPos);
            targetPos = null;
          }
        }
        controls.update();
        needsRender = true;
      } else if (controls.autoRotate || controls.enableDamping) {
        controls.update();
      }

      if (needsRender || controls.autoRotate) {
        renderer.render(scene, camera);
        needsRender = false;
      }
    };
    rafId = requestAnimationFrame(tick);

    apiRef.current = {
      zoom(factor) {
        targetPos = null;
        const offset = camera.position.clone().sub(controls.target);
        const dist = T.MathUtils.clamp(
          offset.length() * factor,
          controls.minDistance,
          controls.maxDistance,
        );
        offset.setLength(dist);
        camera.position.copy(controls.target).add(offset);
        controls.update();
        needsRender = true;
      },
      reset() {
        targetPos = null;
        controls.autoRotate = false;
        setSpinning(false);
        setActiveView("angle");
        controls.reset();
        controls.update();
        needsRender = true;
      },
      setView(view) {
        controls.autoRotate = false;
        setSpinning(false);
        setActiveView(view.id);
        targetPos = new T.Vector3(...view.pos);
        if (reducedMotion) {
          camera.position.copy(targetPos);
          targetPos = null;
          controls.update();
        }
        needsRender = true;
      },
      toggleSpin() {
        if (reducedMotion) return;
        controls.autoRotate = !controls.autoRotate;
        setSpinning(controls.autoRotate);
        needsRender = true;
      },
    };

    return () => {
      alive = false;
      sceneCtxRef.current = null;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener("change", onControlChange);
      controls.removeEventListener("start", onControlStart);
      controls.dispose();
      cleanupBase();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  // 2. Swap ONLY garment meshes in < 5ms whenever the outfit changes!
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const cleanupGarments = buildGarments(ctx.scene, pieces, ctx.requestDraw);
    ctx.requestDraw();
    return () => {
      cleanupGarments();
    };
  }, [pieceSignature]);

  return (
    <div className="fitting">
      <div
        className="stage3d"
        ref={hostRef}
        role="img"
        aria-label="3D mannequin wearing this look"
      >
        {error && "3D preview requires WebGL 2. Enable graphics acceleration."}
      </div>
      <strong>360° FIT</strong>
      {!error && (
        <div className="fit-tools">
          {[
            [0.82, ZoomInOutlined, "Zoom in"],
            [1.22, ZoomOutOutlined, "Zoom out"],
            [0, UndoOutlined, "Reset view"],
          ].map(([n, Icon, t]) => (
            <Button
              key={t}
              title={t}
              aria-label={t}
              icon={<Icon />}
              onClick={() =>
                n ? apiRef.current?.zoom(n) : apiRef.current?.reset()
              }
            />
          ))}
          <Button
            title={spinning ? "Pause turntable" : "Auto-spin turntable"}
            aria-label={spinning ? "Pause turntable" : "Auto-spin turntable"}
            type={spinning ? "primary" : "default"}
            icon={spinning ? <PauseOutlined /> : <PlayCircleOutlined />}
            onClick={() => apiRef.current?.toggleSpin()}
          />
        </div>
      )}
      <div className="fit-bar">
        {!error && (
          <div className="fit-views" role="group" aria-label="Camera angles">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                className={activeView === v.id ? "active" : ""}
                onClick={() => apiRef.current?.setView(v)}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}
        <small>Drag to rotate · Scroll to zoom</small>
      </div>
    </div>
  );
}

export default function Fitting3D(props) {
  return (
    <FittingBoundary>
      <Fitting3DInner {...props} />
    </FittingBoundary>
  );
}
