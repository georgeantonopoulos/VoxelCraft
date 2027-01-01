/** Maps read back to the page: WebGPU gives the first row first, WebGL the last (shaders are put right by three.js, this is not). */
export const rowsFromBelow = (renderer: unknown): boolean => !!(renderer as { backend?: { isWebGLBackend?: boolean } }).backend?.isWebGLBackend;
