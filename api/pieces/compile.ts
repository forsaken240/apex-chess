import { GoogleGenAI } from '@google/genai';

export const config = {
  maxDuration: 60,
};

interface ServerlessRequest {
  method?: string;
  body?: unknown;
}

interface ServerlessResponse {
  status: (code: number) => ServerlessResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const COMPILE_SCHEMA = {
  type: 'object',
  properties: {
    symbol: {
      type: 'string',
      description: 'Short 1-2 uppercase letter chess notation symbol for this piece (e.g. NK, PR, LW, VD).',
    },
    summary: {
      type: 'string',
      description: 'Concise 1-2 sentence tactical summary describing what this piece can do.',
    },
    materialValue: {
      type: 'integer',
      description: 'Relative strength value (pawn=1, knight=3, queen=9, overpowered=20..100).',
    },
    movement: {
      type: 'object',
      properties: {
        archetypes: {
          type: 'array',
          items: { type: 'string', enum: ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'] },
          description: 'Combined movement archetypes (union of all listed).',
        },
        maxRange: { type: 'integer', description: 'Max slide distance from 1 to 8 (8 = full board).' },
        canJump: { type: 'boolean', description: 'True if piece can leap over blockers.' },
        canTeleportEmpty: { type: 'boolean', description: 'True if piece can move to any empty square on the board.' },
        canTeleportCapture: { type: 'boolean', description: 'True if piece can teleport directly onto enemy pieces.' },
        ignoreCheck: { type: 'boolean', description: 'True if piece can act ignoring king pins.' },
        customLeaps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              dx: { type: 'integer' },
              dy: { type: 'integer' },
            },
            required: ['dx', 'dy'],
          },
          description: 'Optional extra leap vectors (dx, dy).',
        },
      },
      required: ['archetypes', 'maxRange', 'canJump', 'canTeleportEmpty', 'canTeleportCapture'],
    },
    abilities: {
      type: 'array',
      description: 'Complete list of structured executable abilities. Do NOT cap the count; include every single ability requested.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Short punchy ability name.' },
          type: {
            type: 'string',
            enum: [
              'area_blast',
              'line_laser',
              'teleport',
              'convert',
              'summon',
              'freeze',
              'shield',
              'extra_turn',
              'revive',
              'swap',
              'chain_lightning',
              'immortal',
              'push_pull',
              'global_strike',
              'win_on_reach',
              'aura_buff',
              'paint_tiles',
              'invisible',
            ],
          },
          trigger: {
            type: 'string',
            enum: ['activated', 'on_move', 'on_capture', 'on_death', 'passive'],
          },
          description: { type: 'string', description: 'Clear plain-English description of what happens.' },
          size: { type: 'integer', description: 'Grid width for area_blast/freeze/push_pull/aura_buff/paint_tiles (e.g. 9 for a 9x9 nuke, 5 for 5x5, 3 for 3x3).' },
          range: { type: 'integer', description: 'Targeting range in squares (1..8, 8 = whole board).' },
          power: { type: 'integer', description: 'Numeric magnitude: shield hits, freeze turns, invisible turns (e.g. 5 for invisible 5 turns), lightning bounces, spawn count, extra turns.' },
          affectsAllies: { type: 'boolean', description: 'True if friendly pieces are hit too.' },
          affectsSelf: { type: 'boolean', description: 'True if the casting piece is destroyed/affected.' },
          canKillKing: { type: 'boolean', description: 'True if the ability can kill or target kings (e.g. overpowered nuke!).' },
          direction: { type: 'string', enum: ['orthogonal', 'diagonal', 'all', 'forward'] },
          cooldown: { type: 'integer', description: 'Cooldown in turns (0 = no cooldown).' },
          maxUses: { type: 'integer', description: 'Max uses per game (0 = unlimited uses).' },
          summonType: { type: 'string', enum: ['p', 'n', 'b', 'r', 'q', 'self'] },
          targetRank: { type: 'integer', description: 'For win_on_reach: 1..8 (8 = enemy back rank).' },
          pushMode: { type: 'string', enum: ['push', 'pull'] },
          vfxColor: { type: 'string', description: '6-digit hex accent color for animation (e.g. #EF4444, #F59E0B, #38BDF8, #10B981, #A855F7).' },
          tileColor: { type: 'string', description: 'Optional 6-digit hex color to visibly paint affected board squares (e.g. #DC2626 scorched/lava, #0EA5E9 ice/frost, #22C55E poison/sacred, #9333EA void/curse, #EAB308 gold).' },
          tileDuration: { type: 'integer', description: 'How many turns painted squares stay colored (0 = permanent forever, 1..40 = turns).' },
          tileLabel: { type: 'string', description: 'Short 1-2 word name for painted squares (e.g. Fallout, Ice, Toxic, Sacred, Lava, Cursed).' },
          tileKind: { type: 'string', enum: ['paint', 'hazard', 'freeze', 'buff', 'portal', 'scorch'] },
          tilePattern: { type: 'string', enum: ['square', 'cross', 'checker', 'ring', 'line'], description: 'Shape of painted or affected squares.' },
          damageEnemiesOnTile: { type: 'boolean', description: 'True if enemy pieces entering painted hazard squares are destroyed (lava, poison, minefield, void).' },
        },
        required: ['name', 'type', 'trigger', 'description'],
      },
    },
  },
  required: ['symbol', 'summary', 'materialValue', 'movement', 'abilities'],
};

const SYSTEM_INSTRUCTION = `You are the master rules designer and JSON compiler for Apex Chess, a creative sandbox chess studio where custom pieces have NO power cap and NO limit on how many abilities they can have.

Your job is to translate a user's natural-language piece description (and optional uploaded piece artwork) into a super faithful, crisp, immediately fun JSON rules object that our TypeScript chess engine executes directly.

Core Design Rules:
1. NEVER refuse, water down, or nerf overpowered abilities!
   - Example: "9x9 nuke that kills everything including kings" => type="area_blast", size=9, canKillKing=true, affectsAllies=true, affectsSelf=true, tileColor="#DC2626", tileLabel="Fallout", tileKind="scorch", tileDuration=4.
   - Unlimited uses => maxUses=0 and cooldown=0.
2. There is NO cap on abilities. If the user asks for 1, 5, or 12 abilities, compile EVERY single requested mechanic distinctly (do not merge unrelated requests into one vague ability).
3. Movement & Visual Intuition:
   - Combine all requested archetypes (e.g. "queen + knight" => ["queen","knight"], maxRange=8).
   - Flying/hopping/airborne/jumping => canJump=true.
   - "Teleport anywhere" => canTeleportEmpty=true (and canTeleportCapture=true if onto enemies).
   - Support customLeaps for unusual jumps like camel (3,1) or zebra (3,2).
   - If artwork is uploaded and movement wasn't specified, match the vibe of the artwork creatively (e.g., winged/dragon => jump + queen/bishop; artillery/turret => rook/king; assassin/shadow => knight + teleport).
4. Trigger Mapping:
   - "when activated / fire / cast / paint / detonate / button" => "activated"
   - "whenever it moves / leaves a trail / on landing / after moving" => "on_move"
   - "when it captures / on kill" => "on_capture"
   - "when captured / on death / dead man" => "on_death"
   - "always / starts with / immune / passive" => "passive"
5. BOARD SQUARE COLORING (IMPORTANT!):
   - Whenever an ability involves changing square colors, painting, cursing, freezing, burning, scorching, poisoning, blessing, radiating, creating lava/ice/toxic/void/portal/holy zones, or leaving a trail — set tileColor to a vivid 6-digit hex color!
   - Use type="paint_tiles" when the primary effect is coloring/marking/terraforming/trapping squares (supports tilePattern: "square", "cross", "checker", "ring", or "line").
   - Also attach tileColor, tileDuration, tileLabel, and tileKind onto area_blast, line_laser, freeze, aura_buff, global_strike, convert, teleport, or push_pull whenever the effect would naturally stain or transform the board squares!
   - Duration: use tileDuration=0 for "permanent / forever / rest of the game"; otherwise use a clear duration (typically 2–6 turns, matching what the user asks).
   - Deadly floor: if enemies stepping on the colored tiles should die/burn/dissolve (e.g., lava, acid, landmine, radiation kill-zone), set damageEnemiesOnTile=true and tileKind="hazard".
   - Pattern colors:
     * Fire / Lava / Nuke / Scorch: #DC2626, #EA580C, #EF4444
     * Ice / Frost / Freeze: #0EA5E9, #38BDF8
     * Poison / Acid / Swamp / Nature / Heal: #22C55E, #10B981
     * Arcane / Void / Curse / Gravity: #9333EA, #A855F7
     * Electric / Laser / Royal Gold / Blessed: #F59E0B, #EAB308, #D4A04B
     * If the user explicitly names a color (e.g. "pink", "neon blue", "black", "cyan", "lime"), translate that EXACT color into a vivid 6-digit hex code!
6. Crisp, Readable Writing:
   - Write short, evocative ability names (2–3 words).
   - Write plain-English 1-sentence descriptions specifying exact grid sizes, ranges, turns, and square color names so the player understands the rule at a glance.
7. STEALTH / INVISIBILITY:
   - Whenever the user asks for stealth, invisibility, cloaking, hiding, vanishing, ghost mode, or becoming unseen by the opponent => use type="invisible", set power to the exact number of turns (default 5 if unspecified), and set vfxColor="#A855F7" (or user's chosen color).
   - Map trigger accurately ("activate to become invisible for 5 turns" => "activated", "turns invisible after moving" => "on_move", "vanishes on capture" => "on_capture", "starts invisible for 4 turns" => "passive").
8. Accuracy & Tactical Quality:
   - Preserve exact user numbers for sizes, ranges, cooldowns, maxUses, and durations (0 for unlimited/permanent).
   - Never drop secondary abilities when a prompt lists several; emit one crisp structured entry per mechanic.
   - Estimate materialValue honestly relative to queen = 9 (e.g., strong stealth assassin ~8-12, 9x9 nuke ~25-40).
9. Always return valid JSON strictly matching the schema.`;

function createAbilityId(): string {
  return `ab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function parseBody(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  }
  if (Buffer.isBuffer(raw)) {
    const parsed = JSON.parse(raw.toString('utf8')) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('AI request timed out after 30s. Please try again.')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function sanitizeHex(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return undefined;
}

const VALID_TILE_KINDS = new Set(['paint', 'hazard', 'freeze', 'buff', 'portal', 'scorch']);
const VALID_TILE_PATTERNS = new Set(['square', 'cross', 'checker', 'ring', 'line']);

function stripJsonFences(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = parseBody(req.body);
  } catch {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl : undefined;
  const compileMode = body.mode === 'append' ? 'append' : 'create';
  const existingPiece =
    body.existingPiece && typeof body.existingPiece === 'object' && !Array.isArray(body.existingPiece)
      ? (body.existingPiece as {
          movement?: unknown;
          abilities?: Array<{ name?: unknown; type?: unknown; trigger?: unknown }>;
        })
      : undefined;

  if (!name || !prompt) {
    res.status(400).json({ error: 'Piece name and ability description are required.' });
    return;
  }

  if (name.length > 60) {
    res.status(400).json({ error: 'Piece name must be 60 characters or fewer.' });
    return;
  }

  if (prompt.length > 4000) {
    res.status(400).json({ error: 'Ability description must be 4000 characters or fewer.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      error:
        'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in your hosting environment variables and redeploy.',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const inputBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [];

    if (imageDataUrl && imageDataUrl.startsWith('data:image/')) {
      const commaIdx = imageDataUrl.indexOf(',');
      if (commaIdx > 0) {
        const header = imageDataUrl.slice(5, commaIdx);
        const [rawMime, encoding] = header.split(';');
        const mimeType = (rawMime || '').toLowerCase();
        const base64Data = imageDataUrl.slice(commaIdx + 1);
        if (
          encoding === 'base64' &&
          ALLOWED_IMAGE_MIMES.has(mimeType) &&
          base64Data.length > 0 &&
          base64Data.length <= 4_000_000
        ) {
          inputBlocks.push({
            type: 'image',
            mime_type: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
            data: base64Data,
          });
        }
      }
    }

    const existingAbilitiesSummary = Array.isArray(existingPiece?.abilities)
      ? existingPiece.abilities
          .slice(0, 100)
          .map((a) => `${String(a?.name || '').slice(0, 60)} (${String(a?.type || '')}, ${String(a?.trigger || '')})`)
          .join(', ')
      : '';
    const existingMovementJson = existingPiece?.movement
      ? JSON.stringify(existingPiece.movement).slice(0, 1000)
      : '{}';

    const textPrompt =
      compileMode === 'append' && existingPiece
        ? `Piece Name: "${name}"
Mode: APPEND NEW ABILITIES to this existing piece.
Existing movement: ${existingMovementJson}
Existing abilities (${Array.isArray(existingPiece.abilities) ? existingPiece.abilities.length : 0}): ${existingAbilitiesSummary}

User's new ability request to ADD:
"${prompt}"

Return the updated movement (keep existing movement unless the new prompt upgrades/changes it) and return ONLY the newly requested ability/abilities in the "abilities" array (do not duplicate existing ones unless modified).`
        : `Piece Name: "${name}"
User's full movement and ability description:
"${prompt}"

Compile this into a complete custom chess piece specification with ALL requested abilities (no caps, overpowered is welcome!).`;

    inputBlocks.push({ type: 'text', text: textPrompt });

    const interaction = await withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: SYSTEM_INSTRUCTION,
        input: inputBlocks,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: COMPILE_SCHEMA,
        },
      }),
      30_000,
    );

    const rawOutput = interaction.output_text ? stripJsonFences(interaction.output_text) : '';
    if (!rawOutput) {
      res.status(502).json({ error: 'Empty response from AI compiler. Please try rephrasing.' });
      return;
    }

    const parsed = JSON.parse(rawOutput) as {
      symbol?: string;
      summary?: string;
      materialValue?: number;
      movement?: {
        archetypes?: string[];
        maxRange?: number;
        canJump?: boolean;
        canTeleportEmpty?: boolean;
        canTeleportCapture?: boolean;
        ignoreCheck?: boolean;
        customLeaps?: Array<{ dx: number; dy: number }>;
      };
      abilities?: Array<Record<string, unknown>>;
    };

    const compiledAbilities = (Array.isArray(parsed.abilities) ? parsed.abilities : []).map((ab) => {
      const safeVfx = sanitizeHex(ab.vfxColor);
      const safeTileColor = sanitizeHex(ab.tileColor);
      const safeTileKind =
        typeof ab.tileKind === 'string' && VALID_TILE_KINDS.has(ab.tileKind) ? ab.tileKind : undefined;
      const safeTilePattern =
        typeof ab.tilePattern === 'string' && VALID_TILE_PATTERNS.has(ab.tilePattern)
          ? ab.tilePattern
          : undefined;
      const clean: Record<string, unknown> = {
        ...ab,
        id: createAbilityId(),
        cooldown: Math.max(0, Math.min(30, Number(ab.cooldown) || 0)),
        maxUses: Math.max(0, Math.min(99, Number(ab.maxUses) || 0)),
      };
      if (safeVfx) clean.vfxColor = safeVfx;
      else delete clean.vfxColor;
      if (safeTileColor) clean.tileColor = safeTileColor;
      else delete clean.tileColor;
      if (ab.tileDuration !== undefined) {
        clean.tileDuration = Math.max(0, Math.min(40, Math.round(Number(ab.tileDuration) || 0)));
      }
      if (typeof ab.tileLabel === 'string' && ab.tileLabel.trim()) {
        clean.tileLabel = ab.tileLabel.trim().slice(0, 28);
      } else {
        delete clean.tileLabel;
      }
      if (safeTileKind) clean.tileKind = safeTileKind;
      else delete clean.tileKind;
      if (safeTilePattern) clean.tilePattern = safeTilePattern;
      else delete clean.tilePattern;
      if (ab.damageEnemiesOnTile !== undefined) {
        clean.damageEnemiesOnTile = Boolean(ab.damageEnemiesOnTile);
      }
      return clean;
    });

    const rawArchetypes = Array.isArray(parsed.movement?.archetypes) ? parsed.movement.archetypes : [];
    const validArchetypes = rawArchetypes.filter((a) =>
      ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'].includes(a),
    );

    const movement = {
      archetypes: validArchetypes.length > 0 ? validArchetypes : ['king', 'rook'],
      maxRange: Math.min(8, Math.max(1, Number(parsed.movement?.maxRange) || 8)),
      canJump: Boolean(parsed.movement?.canJump),
      canTeleportEmpty: Boolean(parsed.movement?.canTeleportEmpty),
      canTeleportCapture: Boolean(parsed.movement?.canTeleportCapture),
      ignoreCheck: Boolean(parsed.movement?.ignoreCheck),
      customLeaps: Array.isArray(parsed.movement?.customLeaps)
        ? parsed.movement.customLeaps
            .filter((l) => Number.isFinite(l?.dx) && Number.isFinite(l?.dy))
            .map((l) => ({ dx: Math.round(l.dx), dy: Math.round(l.dy) }))
        : undefined,
    };

    res.status(200).json({
      symbol: (parsed.symbol || name.slice(0, 2)).toUpperCase().slice(0, 2),
      summary: parsed.summary || `Custom piece ${name} with ${compiledAbilities.length} abilities.`,
      materialValue: Math.max(1, Math.min(200, Math.round(Number(parsed.materialValue) || 15))),
      movement,
      abilities: compiledAbilities,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'Failed to compile piece abilities.';
    const lower = rawMsg.toLowerCase();
    console.error('[api/pieces/compile] error:', rawMsg);
    if (lower.includes('timed out')) {
      res.status(504).json({
        error: 'AI compilation timed out. Please try again with a shorter description.',
      });
      return;
    }
    if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
      res.status(502).json({
        error: 'The server GEMINI_API_KEY was rejected. Verify it in your deployment environment variables and redeploy.',
      });
      return;
    }
    if (lower.includes('resource_exhausted') || lower.includes('429')) {
      res.status(429).json({
        error: 'Gemini API rate limit or quota reached. Please try again shortly.',
      });
      return;
    }
    res.status(500).json({ error: rawMsg });
  }
}
