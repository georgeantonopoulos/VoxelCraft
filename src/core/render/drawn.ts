/**
 * Share of the picture's pixels (per side) the scene is drawn with. Below 1 the scene is drawn
 * smaller and the picture is still built up at full size over time (`picture.ts`).
 * `AdaptiveResolution` sets it. Whoever works in pixels of the drawn scene (the least width of a
 * raindrop) multiplies the canvas height by it; dots (`sprites.ts`) and the fineness of pictures
 * on surfaces follow by themselves (`core/gpu/detail.ts`).
 */
export const drawn = { share: 1 };
