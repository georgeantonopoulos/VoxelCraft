import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { buildRockGeometry } from '@core/items/ItemGeometry';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { litMaterial } from '@core/render/materials';
import { type BrookBed, depthAt, SITS, SQUAT } from '../logic/brookBed';
import { type Brook, STRIDE } from '../logic/brooks';
import { GROUND_ATLAS_GLSL, groundAtlas } from '../logic/groundAtlas';
import { STONE_FRAGMENT } from './BeachStones';

/**
 * The cobbles that stand in a brook, each where `brookBed.ts` says and the water
 * goes round it: broken rock the water has rounded a little, pale and dry on
 * top, dark and grown with algae below the water. The ground is read in the shader.
 */
const FAR = 70, SHAPES = 3;

const VERTEX = /* glsl */ `
  ${GROUND_ATLAS_GLSL}
  attribute vec4 aLies;    // where, half its length, its own number
  attribute float aDeep;   // depth of the water there
  varying vec3 vStoneColor;
  varying vec3 vStoneN;
  varying vec3 vOnStone;
  varying vec3 vWetGi;     // x wet, y shine, z daylight
  void main() {
    vec3 up; float land;
    vec4 g = groundAt(aLies.xy, vec2(0.0), up, land);
    float own = aLies.w, dist = length(aLies.xy - cameraPosition.xz), there = step(0.5, g.w) * (1.0 - smoothstep(${(FAR - 14).toFixed(1)}, ${FAR.toFixed(1)}, dist + own * 6.0));
    vStoneColor = vec3(0.0); vStoneN = up; vOnStone = position; vWetGi = vec3(0.0, 0.0, g.z);
    if (there < 0.02) {
      csm_Position = vec3(0.0, -9999.0, 0.0);
      csm_Normal = vec3(0.0, 1.0, 0.0);
    } else {
      float ang = own * 6.2831853, R = aLies.z * there;
      vec3 stood = normalize(up + vec3(fract(own * 7.3) - 0.5, 0.0, fract(own * 13.7) - 0.5) * 0.45);
      vec3 along = normalize(cross(vec3(cos(ang), 0.0, sin(ang)), stood)), side = cross(along, stood);
      csm_Position = vec3(aLies.x, g.x, aLies.y) + up * R * ${(SITS * SQUAT).toFixed(3)} + (along * position.x + stood * position.y + side * position.z) * R;
      vStoneN = normalize(along * normal.x + stood * normal.y + side * normal.z);
      csm_Normal = vStoneN;
      vec3 slate = vec3(0.115, 0.118, 0.112), grey = vec3(0.265, 0.258, 0.238), buff = vec3(0.300, 0.245, 0.175), chalk = vec3(0.500, 0.480, 0.435);
      float pick = fract(own * 5.17), high = csm_Position.y - g.x - aDeep;
      vStoneColor = (pick < 0.2 ? slate : (pick < 0.55 ? grey : (pick < 0.75 ? buff : chalk))) * mix(0.8, 1.15, fract(own * 29.1));
      float damp = 1.0 - smoothstep(0.008, 0.035, high + 0.02 * (fract(own * 3.3) - 0.5));
      vStoneColor = mix(vStoneColor, vStoneColor * vec3(0.52, 0.50, 0.30), 1.0 - smoothstep(-0.03, 0.012, high));
      vOnStone = position * R * 14.0 + own * 31.0;
      vWetGi = vec3(damp, 0.3 * damp, g.z);
    }
  }
`;

let kept: THREE.Material | null = null;
const stone = (): THREE.Material => kept ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: STONE_FRAGMENT, roughness: 0.78, metalness: 0,
  uniforms: { uGround: { value: groundAtlas.texture }, uNoiseTexture: { value: getNoiseTexture() } },
});

export const BrookStones: React.FC<{ brook: Brook; bed: BrookBed }> = React.memo(({ brook, bed }) => {
  const sets = useMemo(() => Array.from({ length: SHAPES }, (_, shape) => {
    const mine = bed.stones.filter((s) => Math.floor(s.own * 997) % SHAPES === shape), rock = buildRockGeometry(1, 40 + shape * 3, 2, SQUAT), g = new THREE.InstancedBufferGeometry();
    g.setIndex(rock.getIndex());
    for (const name of ['position', 'normal']) g.setAttribute(name, rock.getAttribute(name));
    g.setAttribute('aLies', new THREE.InstancedBufferAttribute(new Float32Array(mine.flatMap((s) => [s.x, s.z, s.r, s.own])), 4));
    g.setAttribute('aDeep', new THREE.InstancedBufferAttribute(new Float32Array(mine.map((s) => { const i = Math.floor(s.along); return depthAt(brook.points[i * STRIDE + 2], bed.calm[i]); })), 1));
    g.instanceCount = mine.length;
    // Round all of the brook: what is behind the eye is not drawn.
    const box = new THREE.Box3();
    for (const s of mine) for (const y of [-40, 200]) box.expandByPoint(new THREE.Vector3(s.x, y, s.z));
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    return { g, many: mine.length };
  }), [brook, bed]);
  useEffect(() => () => sets.forEach((s) => s.g.dispose()), [sets]);
  return <>{sets.map((s, i) => (s.many ? <mesh key={i} geometry={s.g} material={stone()} receiveShadow renderOrder={DRAW_ORDER.grassMiddle} userData={{ cost: 'brooks' }} /> : null))}</>;
});
