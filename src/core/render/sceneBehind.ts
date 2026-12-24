import * as THREE from 'three';

/**
 * A copy of the picture and its depth, taken in the middle of drawing the scene:
 * everything solid is in it, nothing see-through yet. Water looks through it at
 * its bed and mirrors the banks from it.
 */
class SceneBehind {
  readonly uniforms = {
    uBehind: { value: null as THREE.Texture | null },
    uBehindDepth: { value: new THREE.DepthTexture(1, 1, THREE.FloatType) as THREE.Texture }, // the shader is built for a depth map
    /** 1 when there is a copy; without post-processing there is none to take. */
    uHasBehind: { value: 0 },
    uNearFar: { value: new THREE.Vector2(0.05, 3600) },
    uViewProjection: { value: new THREE.Matrix4() },
  };
  private frame = -1;
  private tick = 0;
  private pictures: { color: THREE.FramebufferTexture; depth: THREE.DepthTexture } | null = null;

  /** The scene is about to be drawn. */
  nextFrame(): void { this.tick++; }

  /** From a see-through mesh's onBeforeRender (never a material's: the WebGPU renderer does not call that). Copies on the first call of each render. */
  capture(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    if (this.tick === this.frame) return;
    this.frame = this.tick;
    const u = this.uniforms;
    const lens = camera as THREE.PerspectiveCamera;
    u.uNearFar.value.set(lens.near, lens.far);
    u.uViewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    const source = renderer.getRenderTarget() as THREE.WebGLRenderTarget | null;
    if (!source?.depthTexture || source.samples > 0) { u.uHasBehind.value = 0; return; }
    const { width, height } = source;
    const depth = source.depthTexture;
    if (this.pictures?.color.image.width !== width || this.pictures.color.image.height !== height) {
      this.pictures?.color.dispose();
      this.pictures?.depth.dispose();
      const color = new THREE.FramebufferTexture(width, height), copy = new THREE.DepthTexture(width, height, depth.type as THREE.TextureDataType);
      color.type = source.texture.type;
      color.minFilter = color.magFilter = THREE.LinearFilter;
      this.pictures = { color, depth: copy };
      u.uBehind.value = color;
      u.uBehindDepth.value = copy;
    }
    renderer.copyFramebufferToTexture(this.pictures.color);
    renderer.copyFramebufferToTexture(this.pictures.depth as unknown as THREE.FramebufferTexture);
    u.uHasBehind.value = 1;
  }
}

export const sceneBehind = new SceneBehind();
