import React, { useEffect, useMemo } from 'react';
import { litMaterial, type LitOptions, type UniformMaterial } from './materials';

const withoutRef = ({ ref: _ref, ...options }: LitOptions & { ref?: unknown }): LitOptions => options;

/**
 * `litMaterial` as an element inside a mesh. The material is rebuilt when a
 * shader or the uniforms object changes: pass memoized ones.
 */
export const LitMaterial: React.FC<LitOptions & { ref?: React.Ref<UniformMaterial>; attach?: string }> = ({ attach = 'material', baseMaterial, vertexShader, fragmentShader, uniforms, defines, ...rest }) => {
  const material = useMemo(
    () => litMaterial({ baseMaterial, vertexShader, fragmentShader, uniforms, defines, ...withoutRef(rest) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rest is applied by <primitive>
    [baseMaterial, vertexShader, fragmentShader, uniforms, defines],
  );
  useEffect(() => () => material.dispose(), [material]);
  return <primitive object={material} attach={attach} {...rest} />;
};
