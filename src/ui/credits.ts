/**
 * Whose work is in the game. The one list: the credits sheet in the menus shows it
 * (ui/grove/Credits.tsx) and `credits.test.ts` fails when a scan, an animal or a
 * library is used and not named here. Licence texts of the libraries: public/licences.txt
 * (scripts/licences.mjs).
 */
export interface Credit {
  /** What it is in the game. */
  what: string;
  who: string;
  /** Names of the sources this covers: scans, body files, packages. */
  covers: readonly string[];
}
export interface CreditGroup { title: string; from: string; link?: { href: string; words: string }; credits: readonly Credit[] }

export const CREDITS: readonly CreditGroup[] = [
  {
    title: 'Animals',
    from: 'The bodies began as models given to the public domain on OpenGameArt. Coats, movement and behaviour were made for the game.',
    link: { href: 'https://opengameart.org', words: 'opengameart.org' },
    credits: [
      { what: 'Deer, hare, fish, pike and butterflies', who: 'Čestmír Dammer', covers: ['doe', 'stag', 'hare', 'fish', 'trout', 'pike', 'butterfly'] },
      { what: 'Boar', who: 'Teh_Bucket', covers: ['boar'] },
      { what: 'Fox and wolves', who: 'NewDLC', covers: ['fox', 'wolf'] },
      { what: 'Birds', who: 'pistachio', covers: ['bird'] },
      { what: 'The forest guide and the owl', who: 'made for the game', covers: ['rootling', 'owl'] },
    ],
  },
  {
    title: 'Ground, bark, stone and wood',
    from: 'Photo scans given to the public domain on Poly Haven, recoloured for the game.',
    link: { href: 'https://polyhaven.com', words: 'polyhaven.com' },
    credits: [
      { what: 'Turf, willow bark and worked wood', who: 'Charlotte Baglioni', covers: ['leafy_grass', 'bark_willow_02', 'hinoki_planks'] },
      { what: 'Dark rock and river pebbles', who: 'Amal Kumar', covers: ['dark_rock', 'dark_rock_02', 'ganges_river_pebbles'] },
      { what: 'Oak bark, jungle floor, mossy rock, dry mud and snow', who: 'Rob Tuytel', covers: ['bark_brown_02', 'forest_leaves_02', 'mossy_rock', 'brown_mud_dry', 'snow_02'] },
      { what: 'Forest soil', who: 'Rob Tuytel and Rico Cilliers', covers: ['forest_ground_04'] },
      { what: 'Boulders and palm bark', who: 'Dimitrios Savva and Rico Cilliers', covers: ['rock_boulder_dry', 'palm_tree_bark'] },
      { what: 'Pine bark', who: 'Dimitrios Savva', covers: ['pine_bark'] },
      { what: 'Fallen leaves and acacia bark', who: 'Dario Barresi and Dimitrios Savva', covers: ['leaves_forest_ground', 'bark_willow'] },
      { what: 'Cliffs', who: 'James Ray Cock, Jenelle van Heerden and Dario Barresi', covers: ['cliff_side'] },
      { what: 'Red sand', who: 'Rohit Seervi', covers: ['red_sand'] },
    ],
  },
  {
    title: 'Pictures, letters and sound',
    from: 'The music, the weather, the water and the voices of the animals are played live by the game.',
    credits: [
      { what: 'Leaf sprays, menu pictures and sketches', who: 'made with OpenAI image generation', covers: [] },
      { what: 'Bark and leaves of the river gum', who: 'made for the game', covers: [] },
      { what: 'Torch picture', who: 'made with Google Gemini', covers: ['torch_gemini.png'] },
      { what: 'Knocks of wood and stone', who: 'made for the game', covers: ['clunk.wav', 'stone_hit.wav'] },
      { what: 'Stick and stone drawings', who: 'made for the game', covers: ['stick.svg', 'stone.svg'] },
      { what: 'Alegreya and Alegreya Sans', who: 'Juan Pablo del Peral, Huerta Tipográfica', covers: ['Alegreya', 'Alegreya Sans'] },
    ],
  },
  {
    title: 'Built with',
    from: 'Free software, and the people who keep it going.',
    credits: [
      { what: 'three.js', who: 'the three.js authors', covers: ['three'] },
      { what: 'React', who: 'Meta and contributors', covers: ['react', 'react-dom'] },
      { what: 'React Three Fiber, Drei, Zustand and Leva', who: 'Poimandres', covers: ['@react-three/fiber', '@react-three/drei', '@react-three/rapier', 'zustand', 'leva'] },
      { what: 'Rapier physics', who: 'Dimforge', covers: ['@dimforge/rapier3d-compat'] },
      { what: 'Dexie', who: 'David Fahlander', covers: ['dexie'] },
      { what: 'fast-simplex-noise', who: 'Josh Forisha', covers: ['fast-simplex-noise'] },
    ],
  },
];

/** In the game, but where it came from is not known. Trace or replace each; add nothing here. */
export const UNTRACED: readonly string[] = [
  'fire.mp3', 'pickaxe_dig.wav', 'Dig_1.wav', 'Dig_2.wav', 'Dig_3.wav',
  'lumabee.glb', 'axe_icon.png', 'pickaxe_icon.png', 'flora_icon.png', 'luma_shape.png',
];
