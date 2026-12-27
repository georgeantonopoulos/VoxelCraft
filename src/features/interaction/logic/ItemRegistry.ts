import { ItemType } from '@/types';
import { MADE, MADE_ITEMS, madeKey, type MadeItem, type MadeKey } from '@features/making/makings';
import torchImg from '@/assets/images/torch_gemini.png';
import floraImg from '@/assets/images/flora_icon.png';
import stickImg from '@/assets/images/stick.svg';
import stoneImg from '@/assets/images/stone.svg';
import pickaxeImg from '@/assets/images/pickaxe_icon.png';
import axeImg from '@/assets/images/axe_icon.png';

/** Everything that is carried by number, by its name in the inventory: declared here, and nowhere else. */
const GATHERED = ['inventoryCount', 'torchCount', 'stickCount', 'stoneCount', 'shardCount', 'ropeCount', 'bladeCount'] as const;
export type CountKey = typeof GATHERED[number] | MadeKey;
export const COUNT_KEYS: readonly CountKey[] = [...GATHERED, ...MADE_ITEMS.map(madeKey)];

export interface ItemMetadata {
    name: string;
    color: string;
    isStackable: boolean;
    stateKey?: CountKey; // Mapping to InventoryStore property
    icon?: string;
    emissive?: string;
    emissiveIntensity?: number;
}

/** What is made of finds is declared in makings.ts. */
const made = Object.fromEntries(MADE_ITEMS.map((i) => [i, { name: MADE[i].name, color: MADE[i].color, isStackable: true, stateKey: madeKey(i) }])) as Record<MadeItem, ItemMetadata>;

export const ITEM_REGISTRY: Record<ItemType, ItemMetadata> = {
    ...made,
    [ItemType.STONE]: {
        name: 'Stone',
        color: '#cfcfd6',
        isStackable: true,
        stateKey: 'stoneCount',
        icon: stoneImg,
    },
    [ItemType.STICK]: {
        name: 'Stick',
        color: '#c99a63',
        isStackable: true,
        stateKey: 'stickCount',
        icon: stickImg,
    },
    [ItemType.SHARD]: {
        name: 'Flint',
        color: '#aaaaaa',
        isStackable: true,
        stateKey: 'shardCount',
        // Shard currently uses no icon (renders CSS shape)
    },
    [ItemType.ROPE]: {
        name: 'Rope',
        color: '#b59a68',
        isStackable: true,
        stateKey: 'ropeCount',
    },
    [ItemType.BLADE]: {
        name: 'Copper blade',
        color: '#c9764a',
        isStackable: true,
        stateKey: 'bladeCount',
    },
    [ItemType.PICKAXE]: {
        name: 'Pickaxe',
        color: '#666666',
        isStackable: false,
        icon: pickaxeImg,
    },
    [ItemType.FIRE]: {
        name: 'Fire',
        color: '#ffaa00',
        isStackable: false,
        emissive: '#ff5500',
        emissiveIntensity: 2.5,
    },
    [ItemType.FLORA]: {
        name: 'Flora',
        color: '#62e6d8',
        isStackable: true,
        stateKey: 'inventoryCount',
        icon: floraImg,
        emissive: '#00FFFF',
        emissiveIntensity: 1.2,
    },
    [ItemType.TORCH]: {
        name: 'Torch',
        color: '#ffdbb1',
        isStackable: true,
        stateKey: 'torchCount',
        icon: torchImg,
        emissive: '#ffdbb1',
        emissiveIntensity: 1.5,
    },
    [ItemType.AXE]: {
        name: 'Axe',
        color: '#777777',
        isStackable: false,
        icon: axeImg,
    },
};

export const STACKABLE_ITEMS = Object.values(ItemType).filter(t => ITEM_REGISTRY[t].isStackable);

export const getItemMetadata = (type: ItemType | string): ItemMetadata | undefined => {
    if (typeof type === 'string' && type.startsWith('tool_')) {
        return {
            name: 'Custom Tool',
            color: '#c99a63',
            isStackable: false,
            icon: stickImg, // Fallback icon
        };
    }
    return ITEM_REGISTRY[type as ItemType];
};

export const getItemColor = (type: ItemType | string): string => {
    return getItemMetadata(type)?.color || '#ffffff';
};
