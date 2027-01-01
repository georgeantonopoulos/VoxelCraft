import React from 'react';
import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { COPPER_SHADER } from '@core/graphics/GroundItemShaders';
import { copperUniforms } from '@core/graphics/scans';
import { createBladeGeometry } from '@core/items/ItemGeometry';

const made: Record<string, THREE.Material> = {};
/** A blade of copper, dented by the stone it was beaten with, or one cast of bronze and rubbed smooth; one material for all of a metal. */
export const BladeMesh: React.FC<{ bronze?: boolean; scale?: number }> = ({ bronze = false, scale = 1 }) => {
  const material = (made[String(bronze)] ??= litMaterial({
    baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment,
    uniforms: bronze ? copperUniforms(1.5, 0.076, 'bronze') : copperUniforms(9, 0.066),
  }) as THREE.Material);
  return <mesh scale={scale} geometry={createBladeGeometry(bronze)} material={material} castShadow receiveShadow />;
};
