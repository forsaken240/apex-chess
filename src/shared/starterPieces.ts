import type { CustomPieceDef, CustomSlotAssignment } from './types';

export const STARTER_CUSTOM_PIECES: CustomPieceDef[] = [
  {
    id: 'starter-nuke',
    name: 'Tactical Nuke',
    symbol: 'NK',
    imageUrl: '/src/assets/images/piece_nuke_emblem_1797829158530.jpg',
    summary: 'Armageddon warhead that vaporizes every square in a 9x9 radius on detonation or capture.',
    materialValue: 50,
    isStarter: true,
    createdAt: 1700000000001,
    movement: {
      archetypes: ['king', 'rook'],
      maxRange: 4,
      canJump: true,
      canTeleportEmpty: true,
      canTeleportCapture: false,
    },
    abilities: [
      {
        id: 'nuke-9x9-activate',
        name: '9x9 Detonation',
        type: 'area_blast',
        trigger: 'activated',
        description: 'Vaporizes every piece inside a 9x9 square centered on this warhead (or chosen target).',
        size: 9,
        range: 8,
        affectsAllies: true,
        affectsSelf: true,
        canKillKing: true,
        cooldown: 0,
        maxUses: 1,
        vfxColor: '#EF4444',
      },
      {
        id: 'nuke-9x9-death',
        name: 'Dead-Man Fallout',
        type: 'area_blast',
        trigger: 'on_death',
        description: 'If captured or destroyed, detonates a 9x9 blast around its square.',
        size: 9,
        affectsAllies: true,
        affectsSelf: false,
        canKillKing: true,
        cooldown: 0,
        maxUses: 0,
        vfxColor: '#F97316',
      },
    ],
    promptHistory: [
      'Kills every piece in a 9x9 square when activated or if captured. Can jump and reposition anywhere empty.',
    ],
  },
  {
    id: 'starter-prism',
    name: 'Prism Rail',
    symbol: 'PR',
    imageUrl: '/src/assets/images/piece_laser_emblem_1797829158689.jpg',
    summary: 'Armored brass artillery piece that pierces an entire rank, file, or diagonal with an amber beam.',
    materialValue: 18,
    isStarter: true,
    createdAt: 1700000000002,
    movement: {
      archetypes: ['rook', 'king'],
      maxRange: 8,
      canJump: false,
      canTeleportEmpty: false,
      canTeleportCapture: false,
    },
    abilities: [
      {
        id: 'prism-laser',
        name: 'Piercing Beam',
        type: 'line_laser',
        trigger: 'activated',
        description: 'Fires an amber beam along any rank, file, or diagonal, eliminating every piece in its path.',
        direction: 'all',
        range: 8,
        affectsAllies: false,
        canKillKing: false,
        cooldown: 1,
        maxUses: 0,
        vfxColor: '#F59E0B',
      },
      {
        id: 'prism-shield',
        name: 'Brass Aegis',
        type: 'shield',
        trigger: 'passive',
        description: 'Starts fortified with 1 shield charge that blocks a capture or blast.',
        power: 1,
        vfxColor: '#38BDF8',
      },
      {
        id: 'prism-overcharge',
        name: 'Overcharge Volley',
        type: 'extra_turn',
        trigger: 'on_capture',
        description: 'Taking an enemy piece grants an immediate bonus turn.',
        power: 1,
        cooldown: 2,
        maxUses: 3,
        vfxColor: '#D4A04B',
      },
    ],
    promptHistory: [
      'Moves like a rook and king, starts with a shield, fires a piercing laser down any line, and gets an extra turn on capture.',
    ],
  },
  {
    id: 'starter-necro',
    name: 'Lantern Warden',
    symbol: 'LW',
    imageUrl: '/src/assets/images/piece_necromancer_emblem_1797829158140.jpg',
    summary: 'Arcane knight that converts adjacent foes, freezes nearby threats, and raises fallen allies.',
    materialValue: 16,
    isStarter: true,
    createdAt: 1700000000003,
    movement: {
      archetypes: ['knight', 'bishop'],
      maxRange: 5,
      canJump: true,
      canTeleportEmpty: false,
      canTeleportCapture: false,
    },
    abilities: [
      {
        id: 'necro-revive',
        name: 'Raise Fallen',
        type: 'revive',
        trigger: 'activated',
        description: 'Resurrects your most valuable captured ally onto an adjacent empty square.',
        range: 2,
        power: 1,
        cooldown: 2,
        maxUses: 0,
        vfxColor: '#10B981',
      },
      {
        id: 'necro-convert',
        name: 'Lantern Hex',
        type: 'convert',
        trigger: 'activated',
        description: 'Converts a non-king enemy within 2 squares to fight for your side.',
        range: 2,
        canKillKing: false,
        cooldown: 2,
        maxUses: 0,
        vfxColor: '#A855F7',
      },
      {
        id: 'necro-frost',
        name: 'Cold Snap',
        type: 'freeze',
        trigger: 'on_move',
        description: 'Freezes enemy pieces inside a 3x3 area around its destination for 1 turn.',
        size: 3,
        power: 1,
        affectsAllies: false,
        vfxColor: '#38BDF8',
      },
    ],
    promptHistory: [
      'Moves like a knight and bishop, raises captured allies, converts nearby enemies to my team, and freezes adjacent foes when moving.',
    ],
  },
];

export const DEFAULT_CUSTOM_LOADOUT: CustomSlotAssignment[] = [
  { square: 'a1', customId: 'starter-prism' },
  { square: 'd1', customId: 'starter-nuke' },
  { square: 'g1', customId: 'starter-necro' },
];

export const DEFAULT_BOT_LOADOUT: CustomSlotAssignment[] = [
  { square: 'a8', customId: 'starter-prism' },
  { square: 'd8', customId: 'starter-nuke' },
  { square: 'g8', customId: 'starter-necro' },
];

export function mirrorSquareForBlack(square: string): string {
  const file = square[0];
  const rank = parseInt(square[1], 10);
  if (Number.isNaN(rank)) return square;
  return `${file}${9 - rank}`;
}
