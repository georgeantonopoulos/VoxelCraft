import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ItemStage } from '@ui/grove/ItemStage';
import { UniversalTool } from '@features/interaction/components/UniversalTool';
import { ItemType, type CustomTool } from '@/types';
import { ForageMesh } from '@features/making/MadeMeshes';
import type { ForageKind } from '@features/making/makings';
import { RaftSmall } from '@features/raft/RaftLayer';
import { KilnSmall } from '@features/kiln/KilnLayer';
import { HearthSmall } from '@features/hearth/HearthLayer';
import { POUCH_THINGS } from './PouchPictures';

/**
 * ?debug=items&item=<name>: one item on nothing, posed for the hotbar.
 * scripts/hyperreal/item-pictures.mjs photographs them into src/assets/items.
 */
const S = ItemType.SHARD, C = ItemType.BLADE, Z = ItemType.BRONZE;
const tool = (attachments: CustomTool['attachments']): CustomTool => ({ id: 'tool_picture', baseType: ItemType.STICK, attachments });

/** What it is, and how it lies in its place: turned in the picture, then towards the eye. */
const PICTURES: Record<string, { item?: ItemType | CustomTool; find?: ForageKind; pouch?: keyof typeof POUCH_THINGS; see?: React.FC; roll: number; yaw?: number; pitch?: number }> = {
  stick: { item: ItemType.STICK, roll: -0.8, yaw: 0.5 },
  stone: { item: ItemType.STONE, roll: 0.3, yaw: 0.6, pitch: 0.5 },
  shard: { item: ItemType.SHARD, roll: -0.65, yaw: 3.5, pitch: 0.2 },
  flora: { item: ItemType.FLORA, roll: 0, yaw: 0.5, pitch: 0.12 },
  torch: { item: ItemType.TORCH, roll: -0.7 },
  pickaxe: { item: ItemType.PICKAXE, roll: -0.7, yaw: 0.25 },
  axe: { item: ItemType.AXE, roll: -0.7, yaw: Math.PI + 0.25 },
  saw: { item: tool({ edge_1: S, edge_2: S, edge_3: S }), roll: -0.75, yaw: 0.25 },
  spear: { item: tool({ tip_center: S }), roll: -0.78, yaw: 0.3 },
  maul: { item: tool({ tip_center: ItemType.STONE }), roll: -0.75, yaw: 0.3 },
  lamp: { item: tool({ tip_center: ItemType.FLORA }), roll: -0.6, yaw: 0.3 },
  rope: { item: ItemType.ROPE, roll: 0.12, yaw: 0.35 },
  hook: { item: tool({ side_left: S, side_right: S, tail: ItemType.ROPE }), roll: -0.7, yaw: 0.25 },
  blade: { item: C, roll: -0.65, yaw: 0.35, pitch: 0.2 },
  copperaxe: { item: tool({ side_left: C, tip_center: C }), roll: -0.7, yaw: Math.PI + 0.25 },
  copperpick: { item: tool({ side_left: C, side_right: C }), roll: -0.7, yaw: 0.25 },
  copperspear: { item: tool({ tip_center: C }), roll: -0.78, yaw: 0.3 },
  bronzeblade: { item: Z, roll: -0.65, yaw: 0.35, pitch: 0.2 },
  bronzeaxe: { item: tool({ side_left: Z, tip_center: Z }), roll: -0.7, yaw: Math.PI + 0.25 },
  bronzepick: { item: tool({ side_left: Z, side_right: Z }), roll: -0.7, yaw: 0.25 },
  bronzespear: { item: tool({ tip_center: Z }), roll: -0.78, yaw: 0.3 },
  bronze: { pouch: 'bronze', roll: 0.25, yaw: 0.6, pitch: 0.55 },
  tinstone: { find: 'tinstone', roll: 0.2, yaw: 0.5, pitch: 0.6 },
  pitch: { item: ItemType.PITCH, roll: -0.7 },
  marker: { item: ItemType.MARKER, roll: -0.35, yaw: 1.7 },
  chime: { item: ItemType.CHIME, roll: 0, yaw: 0.35, pitch: 0.1 },
  whistle: { item: ItemType.WHISTLE, roll: -0.7, yaw: 0.5, pitch: 0.2 },
  lantern: { item: ItemType.LANTERN, roll: 0, yaw: 0.6, pitch: 0.3 },
  ladder: { item: ItemType.LADDER, roll: 0.35, yaw: 0.6, pitch: 0.45 },
  shovel: { item: ItemType.SHOVEL, roll: -0.7, yaw: 0.35 },
  resin: { find: 'resin', roll: 0.5, pitch: 1.0 },
  feather: { find: 'feather', roll: 0.75, pitch: 1.15 },
  shell: { find: 'shell', roll: 0.6, pitch: 1.0 },
  antler: { find: 'antler', roll: 0.5, pitch: 1.1 },
  copper: { pouch: 'copper', roll: 0.3, yaw: 0.5, pitch: 0.4 },
  hinges: { pouch: 'hinges', roll: 0.5, yaw: 0.25, pitch: 0.2 },
  sand: { pouch: 'sand', roll: 0, yaw: 0.4, pitch: 0.55 },
  earth: { pouch: 'earth', roll: 0, yaw: 0.4, pitch: 0.55 },
  glass: { pouch: 'glass', roll: 0, yaw: 0.3, pitch: 0.6 },
  bag: { item: ItemType.BAG, roll: 0, yaw: -0.35, pitch: 0.15 },
  glasslamp: { item: ItemType.GLASSLAMP, roll: 0, yaw: 0.3, pitch: 0.12 },
  hanging: { item: ItemType.HANGING, roll: 0, yaw: 0.25, pitch: 0.05 },
  antlers: { item: ItemType.ANTLERS, roll: 0, yaw: 0.35, pitch: 0.1 },
  nestbox: { item: ItemType.NESTBOX, roll: 0, yaw: 0.55, pitch: 0.12 },
  spyglass: { item: ItemType.SPYGLASS, roll: -0.85, yaw: 0.5, pitch: 0.5 },
  suncatcher: { item: ItemType.SUNCATCHER, roll: 0, yaw: 0.35, pitch: 0.1 },
  crystal: { pouch: 'crystal', roll: 0.1, yaw: 0.4, pitch: 0.25 },
  bell: { item: ItemType.BELL, roll: 0, yaw: 0.5, pitch: 0.12 },
  berries: { item: ItemType.BERRIES, roll: 0, yaw: 0.5, pitch: 0.85 },
  skewer: { item: ItemType.SKEWER, roll: -0.7, yaw: 0.4 },
  roast: { item: ItemType.ROAST, roll: -0.75, yaw: 0.35 },
  conch: { item: ItemType.CONCH, roll: -0.95, yaw: 1.2, pitch: 0.2 },
  acorn: { item: ItemType.ACORN, roll: 0, yaw: -0.5, pitch: 0.95 },
  pinecone: { item: ItemType.CONE, roll: 0.95, yaw: 0.2, pitch: 0.35 },
  seedpod: { item: ItemType.POD, roll: 0.35, yaw: 0.2, pitch: 1.15 },
  gumnut: { item: ItemType.GUMNUT, roll: 0.2, yaw: -0.3, pitch: 0.8 },
  daisy: { item: ItemType.DAISY, roll: -0.12, yaw: 0.2, pitch: 0.35 },
  buttercup: { item: ItemType.BUTTERCUP, roll: -0.12, yaw: 0.2, pitch: 0.35 },
  poppy: { item: ItemType.POPPY, roll: -0.12, yaw: 0.2, pitch: 0.35 },
  cornflower: { item: ItemType.CORNFLOWER, roll: -0.12, yaw: 0.2, pitch: 0.35 },
  knapweed: { item: ItemType.KNAPWEED, roll: -0.12, yaw: 0.2, pitch: 0.35 },
  bluebell: { item: ItemType.BLUEBELL, roll: -0.12, yaw: 0.2, pitch: 0.2 },
  anemone: { item: ItemType.ANEMONE, roll: -0.12, yaw: 0.2, pitch: 0.4 },
  rod: { item: ItemType.ROD, roll: -0.7, yaw: 0.4 },
  mushroom: { find: 'mushroom', roll: 0.12, yaw: 0.4, pitch: 0.25 },
  fish: { pouch: 'fish', roll: 0.35, yaw: 0.25, pitch: 0.1 },
  kiln: { see: KilnSmall, roll: 0, yaw: -0.45, pitch: 0.28 },
  hearth: { see: HearthSmall, roll: 0, yaw: -0.45, pitch: 0.12 },
  raft: { see: RaftSmall, roll: 0, yaw: 0.75, pitch: 0.6 },
  fibre: { pouch: 'fibre', roll: -0.55, yaw: 0.3 },
  staff: { item: tool({ side_right: ItemType.STICK }), roll: -0.75, yaw: 0.3 },
};

/** Fills the frame whatever the item's size, and says when it has been drawn often enough to photograph. */
const Framed: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const group = useRef<THREE.Group>(null);
  const frames = useRef(0);
  useEffect(() => () => { delete document.body.dataset.ready; }, []);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    if (++frames.current === 20) {
      const box = new THREE.Box3().setFromObject(g, true), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      const k = 1 / Math.max(size.x, size.y);
      g.scale.setScalar(k);
      g.position.copy(mid).multiplyScalar(-k);
    }
    if (frames.current === 90) document.body.dataset.ready = 'true';
  });
  return <group ref={group}>{children}</group>;
};

export const ItemPictures: React.FC = () => {
  const p = PICTURES[new URLSearchParams(window.location.search).get('item') ?? 'axe'];
  if (!p) return null;
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <style>{'html, body, #root { background: transparent !important; }'}</style>
      <ItemStage camera={{ position: [0, 0, 4], fov: 20 }} near={1} far={9} light={1.25} shadow={{ y: -50, size: 0.01 }}>
        <Framed>
          <group rotation={[p.pitch ?? 0, 0, 0]}><group rotation={[0, 0, p.roll]}><group rotation={[0, p.yaw ?? 0, 0]}>{p.see ? React.createElement(p.see) : p.pouch ? React.createElement(POUCH_THINGS[p.pouch]) : p.find ? <ForageMesh kind={p.find} /> : <UniversalTool item={p.item!} />}</group></group></group>
        </Framed>
      </ItemStage>
    </div>
  );
};

export const PICTURE_NAMES = Object.keys(PICTURES);
