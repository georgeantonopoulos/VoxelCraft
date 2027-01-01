
export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

// Reordered for smoother transitions
// Updated for Water support and new Biomes
export enum MaterialType {
  AIR = 0,
  BEDROCK = 1,
  STONE = 2,
  DIRT = 3,
  GRASS = 4,
  SAND = 5,
  SNOW = 6,
  CLAY = 7,
  WATER = 8,
  MOSSY_STONE = 10,
  // New Biome Materials
  RED_SAND = 11,
  TERRACOTTA = 12,
  ICE = 13,
  JUNGLE_GRASS = 14,
  GLOW_STONE = 15,
  OBSIDIAN = 16
}

export interface MaterialProperties {
  absorptionRate: number; // How fast it gains wetness (0-255 scale per tick)
  dryingRate: number;     // How fast it loses wetness
  mossGrowthRate: number; // How fast mossiness increases if wet
  mossDecayRate: number;  // How fast mossiness decreases if dry
}

// Flexible Metadata Structure
export type MetadataLayer = Uint8Array;

export interface ChunkMetadata {
  [key: string]: MetadataLayer;
}

export interface ChunkData {
  id: string;
  density: Float32Array;
  material: Uint8Array; // Stores material ID per voxel
  metadata: ChunkMetadata; // Flexible metadata storage
  vegetationData?: Record<number, Float32Array>; // Ambient Vegetation
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  position: Vector3;
}

export interface MeshData {
  positions: Float32Array;
  indices: Uint32Array;
  normals: Float32Array;
  matWeightsA: Float32Array; // Materials 0-3
  matWeightsB: Float32Array; // Materials 4-7
  matWeightsC: Float32Array; // Materials 8-11
  matWeightsD: Float32Array; // Materials 12-15
  wetness: Float32Array; // Attribute for wetness
  mossiness: Float32Array; // Attribute for mossiness
  cavity: Float32Array; // Attribute for baked micro-occlusion (creases/cavities)
  lightColors: Float32Array; // Per-vertex GI light color, and copper in the rock (RGB + copper, stride 4)
  baseHumidity?: Float32Array; // Per-vertex base humidity from biome + water proximity (0-1)

  // Water Mesh Data
  waterPositions: Float32Array;
  waterIndices: Uint32Array;
  waterNormals: Float32Array;
  // Pre-computed shoreline SDF mask (CHUNK_SIZE_XZ x CHUNK_SIZE_XZ Uint8).
  // Computed in worker so main thread doesn't run the BFS.
  waterShoreMask: Uint8Array;

  // Simplified Physics Collider (Optional, used if trimesh is too heavy)
  colliderPositions?: Float32Array;
  colliderIndices?: Uint32Array;
  colliderHeightfield?: Float32Array;
  isHeightfield?: boolean;
}

export enum ToolMode {
  DIG = 'DIG',
  BUILD = 'BUILD',
  PAINT = 'PAINT'
}

export type ChunkKey = string; // "x,z"

export interface ChunkState {
  key: ChunkKey;
  cx: number;
  cz: number;
  // Optional: if false, the chunk renders without a physics collider to reduce streaming hitches.
  // Collision can be enabled later when the chunk is near the player.
  colliderEnabled?: boolean;
  // Timestamp (seconds) when the chunk first became renderable.
  // Used for time-based fade-in to hide pop-in at render distance.
  spawnedAt?: number;
  density: Float32Array;
  material: Uint8Array;
  terrainVersion: number; // Triggers mesh rebuild
  /** Bumped only when voxel shape changes; keys the physics collider. */
  colliderVersion?: number;
  visualVersion: number;  // Triggers Visual Update Only

  meshPositions: Float32Array;
  meshIndices: Uint32Array;
  meshMatWeightsA: Float32Array;
  meshMatWeightsB: Float32Array;
  meshMatWeightsC: Float32Array;
  meshMatWeightsD: Float32Array;
  meshNormals: Float32Array;
  meshWetness: Float32Array;
  meshMossiness: Float32Array;
  meshCavity: Float32Array;
  meshLightColors?: Float32Array;  // Per-vertex GI light and copper (stride 4)
  meshBaseHumidity?: Float32Array;  // Per-vertex base humidity from biome + water (0-1)

  floraPositions?: Float32Array;
  treePositions?: Float32Array;
  /** Saved digs or builds were already in it when it was made. */
  reshaped?: boolean;
  /** Stumps of felled trees (stride 5 like treePositions: x, y, z, type, scale; chunk-local). */
  felledStumps?: Float32Array;
  // Pre-computed instance matrices (worker-computed to avoid main-thread loops).
  // Key is "type:variant", value contains count and pre-built 4x4 matrices.
  treeInstanceBatches?: Record<string, { type: number; variant: number; count: number; matrices: Float32Array; originalIndices: Int32Array }>;
  rootHollowPositions?: Float32Array;
  fireflyPositions?: Float32Array; // stride 4: x, y, z, seed (WORLD SPACE)
  // Small ground pickups (chunk-local XZ, world-space Y). Stride is documented in `GroundItemsLayer.tsx`.
  stickPositions?: Float32Array;
  rockPositions?: Float32Array;
  drySticks?: Float32Array;
  jungleSticks?: Float32Array;
  rockDataBuckets?: Record<number, Float32Array>;
  // Non-pickup large rocks with collision. Stride is documented in `GroundItemsLayer.tsx`.
  largeRockPositions?: Float32Array;
  vegetationData?: Record<number, Float32Array>;

  meshWaterPositions: Float32Array;
  meshWaterIndices: Uint32Array;
  meshWaterNormals: Float32Array;
  // Pre-computed shoreline SDF mask (32x32 Uint8Array) — computed in worker to avoid main-thread BFS.
  meshWaterShoreMask?: Uint8Array;

  colliderPositions?: Float32Array;
  colliderIndices?: Uint32Array;
  colliderHeightfield?: Float32Array;
  isHeightfield?: boolean;

  lightPositions?: Float32Array;
  lodLevel?: number; // Distance in chunks from player (continuous, quantized)

  // Voxel-based Global Illumination light grid
  // RGBA Uint8Array of size LIGHT_GRID_SIZE_XZ * LIGHT_GRID_SIZE_Y * LIGHT_GRID_SIZE_XZ * 4
  // Stores indirect light color (RGB) and intensity (A) per cell
  lightGrid?: Uint8Array;

  // Procedural grass textures (GPU-friendly replacement for vegetationData)
  // All are 32x32 textures matching chunk XZ grid
  grassHeightTex?: Float32Array;   // Surface Y in world space (-999 = no surface)
  waterBedTex?: Float32Array;      // What the water's depth is measured from: its bed, never what hangs over it
  grassMaterialTex?: Uint8Array;   // 255 = grass-friendly material, 0 = no grass
  grassNormalTex?: Uint8Array;     // RG format (2 bytes): packed XZ normal components
  grassBiomeTex?: Uint8Array;      // Biome ID (0-15)
  grassCaveTex?: Uint8Array;       // 255 = solid ground, 0 = cave opening
}

export interface CustomTool {
  id: string;
  baseType: ItemType;
  attachments: Record<string, ItemType>; // slotId -> itemType
}

export enum ItemType {
  STONE = 'stone',
  STICK = 'stick',
  SHARD = 'shard',
  PICKAXE = 'pickaxe',
  FIRE = 'fire',
  FLORA = 'flora',
  TORCH = 'torch',
  AXE = 'axe',
  ROPE = 'rope',
  /** A blade beaten out of copper: does what a flint does, twice over. */
  BLADE = 'blade',
  /** Copper and tin, melted together in the kiln and beaten out: the hardest edge there is, and the only one that opens crystal rock. */
  BRONZE = 'bronzeblade',
  /** Three crystals on a stick: throws little rainbows when the sun is on it. */
  SUNCATCHER = 'suncatcher',
  /** Two crystals in a tube of bronze: far things stand near (features/spyglass). */
  SPYGLASS = 'spyglass',
  // Made on the stump of what lies about (features/making/makings.ts).
  /** A torch coated with resin: rain does not put it out. */
  PITCH = 'pitch',
  MARKER = 'marker',
  CHIME = 'chime',
  WHISTLE = 'whistle',
  LANTERN = 'lantern',
  /** Digs earth, sand and snow; rock is for the pickaxe. */
  SHOVEL = 'shovel',
  /** A rope ladder, to hang from an edge. */
  LADDER = 'ladder',
  /** Carries the sand and earth one digs. */
  BAG = 'bag',
  /** A flame of resin under glass: neither rain nor wind reaches it. */
  GLASSLAMP = 'glasslamp',
  /** Knotted cord with feathers and shells, for a wall. */
  HANGING = 'hanging',
  /** A pair of shed antlers, for a wall. */
  ANTLERS = 'antlers',
  /** Sawn from a plank; a pair of birds moves in. */
  NESTBOX = 'nestbox',
  /** Beaten out of copper in the fire: rung by hand. */
  BELL = 'bell',
  // To eat, and to come by it (features/food).
  BERRIES = 'berries',
  SKEWER = 'skewer',
  ROAST = 'roast',
  /** Stick, line and feather. */
  ROD = 'rod',
  /** A great sea shell, worn open at its tip: blown, it is heard a long way up (features/visitors). */
  CONCH = 'conch',
  // Put into the ground, they grow (features/garden): seeds from under their trees, flowers with the root.
  ACORN = 'acorn',
  CONE = 'pinecone',
  POD = 'seedpod',
  GUMNUT = 'gumnut',
  DAISY = 'daisy',
  BUTTERCUP = 'buttercup',
  POPPY = 'poppy',
  CORNFLOWER = 'cornflower',
  KNAPWEED = 'knapweed',
  BLUEBELL = 'bluebell',
  ANEMONE = 'anemone'
}

export interface ActivePhysicsItem {
  id: string;
  type: ItemType;
  customToolData?: CustomTool; // Full tool data for custom tools in the world
  position: [number, number, number];
  velocity: [number, number, number];
  /** How it lies (x, y, z, w); upright without it. */
  rotation?: [number, number, number, number];
  isPlanted?: boolean; // For sticks
  isAnchored?: boolean; // For stones near fire materials - prevents physics push
  heat?: number; // 0-10, for fire creation progress
  carried?: boolean; // In an animal's mouth: no body of its own; never saved, it lies where it was taken up
}
