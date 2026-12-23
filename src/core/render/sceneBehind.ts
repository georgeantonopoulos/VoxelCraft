import * as THREE from 'three';

/**
 * A copy of the picture and its depth, taken in the middle of drawing the scene:
 * everything solid is in it, nothing see-through yet. Water looks through it at
 * its bed and mirrors the banks from it.
 */
class SceneBehind {
  readonly uniforms = {
    uBehind: { value: null as THREE.Texture | null },
    uBehindDepth: { value: null as THREE.Texture | null },
    /** 1 when there is a copy; without post-processing there is none to take. */
    uHasBehind: { value: 0 },
    uNearFar: { value: new THREE.Vector2(0.05, 3600) },
    uViewProjection: { value: new THREE.Matrix4() },
  };
  private copy: THREE.WebGLRenderTarget | null = null;
  private frame = -1;

  /** From a see-through mesh's onBeforeRender. Copies on the first call of each render. */
  capture(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const frame = renderer.info.render.frame;
    if (frame === this.frame) return;
    this.frame = frame;
    const u = this.uniforms;
    const lens = camera as THREE.PerspectiveCamera;
    u.uNearFar.value.set(lens.near, lens.far);
    u.uViewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    const source = renderer.getRenderTarget() as THREE.WebGLRenderTarget | null;
    if (!source?.depthTexture || source.samples > 0) { u.uHasBehind.value = 0; return; }
    const { width, height } = source;
    const depth = source.depthTexture;
    if (!this.copy || this.copy.width !== width || this.copy.height !== height || this.copy.depthTexture?.type !== depth.type || this.copy.depthTexture?.format !== depth.format) {
      this.copy?.dispose();
      const depthTexture = new THREE.DepthTexture(width, height, depth.type);
      depthTexture.format = depth.format;
      this.copy = new THREE.WebGLRenderTarget(width, height, {
        type: source.texture.type, format: source.texture.format as THREE.PixelFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        depthTexture, stencilBuffer: source.stencilBuffer,
      });
      renderer.initRenderTarget(this.copy);
      u.uBehind.value = this.copy.texture;
      u.uBehindDepth.value = depthTexture;
    }
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const buffers = renderer.properties as unknown as { get(o: object): { __webglFramebuffer: WebGLFramebuffer } };
    const from = buffers.get(source).__webglFramebuffer, to = buffers.get(this.copy).__webglFramebuffer;
    const scissor = gl.isEnabled(gl.SCISSOR_TEST);
    if (scissor) gl.disable(gl.SCISSOR_TEST);
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, from);
    if (scissor) gl.enable(gl.SCISSOR_TEST);
    u.uHasBehind.value = 1;
  }
}

export const sceneBehind = new SceneBehind();
