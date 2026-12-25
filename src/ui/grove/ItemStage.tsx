import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { gpuEngine } from '@core/gpu/gpu';

/** Daylight under trees: a bright opening overhead, a warm one low to the side, dark green all around. */
const clearing = (): THREE.Scene => {
  const scene = new THREE.Scene();
  const panel = (color: string, strength: number, size: [number, number, number], at: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }));
    m.position.set(...at);
    scene.add(m);
  };
  panel('#26331f', 0.55, [20, 12, 20], [0, 0, 0]);
  panel('#3a2f22', 0.5, [20, 0.2, 20], [0, -4, 0]);
  panel('#dcecff', 7, [7, 0.1, 5], [-1, 5.6, 1]);
  panel('#ffd49a', 9, [0.1, 3, 4], [8, 1.5, 3]);
  panel('#a9c8b0', 2.5, [0.1, 4, 6], [-9, 1, -1]);
  return scene;
};

const StageLight: React.FC<{ strength: number }> = ({ strength }) => {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const room = clearing();
    const maker = gpuEngine().createSkyLight(gl);
    const light = maker.fromScene(room as never, 0.03);
    scene.environment = light.texture as unknown as THREE.Texture;
    scene.environmentIntensity = strength;
    gl.toneMapping = THREE.AgXToneMapping;
    gl.toneMappingExposure = 1.35;
    return () => {
      scene.environment = null;
      light.dispose();
      maker.dispose();
      room.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    };
  }, [gl, scene, strength]);
  return <directionalLight position={[4, 6, 4]} intensity={2.2} color="#ffe2b8" />;
};

/** A soft dark patch where the piece would touch the ground. */
const SoftShadow: React.FC<{ y: number; size: number }> = ({ y, size }) => {
  const map = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, 'rgba(0,0,0,0.55)');
    fade.addColorStop(0.5, 'rgba(0,0,0,0.2)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }, []);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[size, size * 0.45, 1]}>
      <planeGeometry />
      <meshBasicMaterial map={map} transparent depthWrite={false} />
    </mesh>
  );
};

const StraightOn: React.FC<{ at: [number, number, number] }> = ({ at: [x, y, z] }) => {
  const camera = useThree((s) => s.camera);
  useEffect(() => { camera.position.set(x, y, z); camera.lookAt(0, 0, 0); }, [camera, x, y, z]);
  return null;
};

/** Where things made by hand are shown and turned over: the crafting stick and the workbench. */
export const ItemStage: React.FC<{
  camera: { position: [number, number, number]; fov: number };
  near: number; far: number;
  spin?: number | false;
  light?: number;
  shadow?: { y: number; size: number };
  /** The view stands still, looking straight on. */
  still?: boolean;
  /** A click beside everything. */
  onBeside?: (e: MouseEvent) => void;
  children: React.ReactNode;
}> = ({ camera, near, far, spin = false, light = 1, shadow, still = false, onBeside, children }) => (
  <Canvas camera={camera} onPointerMissed={onBeside} dpr={[1, 2]} gl={async (props) => await gpuEngine().createRenderer(props.canvas as HTMLCanvasElement, true) as unknown as THREE.WebGLRenderer}>
    <StageLight strength={light} />
    <OrbitControls enablePan={false} minDistance={near} maxDistance={far} key={still ? 'still' : 'free'} enabled={!still} makeDefault autoRotate={spin !== false && !still} autoRotateSpeed={spin || 0} />
    {still && <StraightOn at={camera.position} />}
    {children}
    {shadow && <SoftShadow {...shadow} />}
  </Canvas>
);
