import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';
import {
  applyAbility,
  applyDrop,
  applyMove,
  createInitialGameState,
  enemyOf,
  nextId,
  parseCustomFEN,
} from './src/shared/chessEngine';
import type {
  ActiveAbilityRequest,
  ChatMessage,
  ChessMode,
  CustomAbility,
  CustomPieceDef,
  CustomSlotAssignment,
  GameState,
  PieceColor,
  PlayerInfo,
  RoomSnapshot,
  RoomSummary,
  SquareCoord,
  StandardPieceType,
  TimeControl,
} from './src/shared/types';
import { mirrorSquareForBlack } from './src/shared/starterPieces';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client (User-Agent header per guidelines)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.use(express.json({ limit: '8mb' }));

// Ensure Stockfish WASM gets the right MIME type and OAuth popups keep window.opener
app.use((req, res, next) => {
  if (req.path.endsWith('.wasm')) {
    res.type('application/wasm');
  }
  if (!req.path.startsWith('/api/')) {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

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

const SYSTEM_INSTRUCTION = `You are the master chess rules designer and JSON compiler for Apex Chess, a creative sandbox chess studio where custom pieces have NO power cap and NO limit on how many abilities they can have.

Your job is to translate a user's natural-language piece description (and optional uploaded piece artwork) into a super faithful, unambiguous, immediately fun JSON rules object that our TypeScript chess engine executes directly.

Decompose EVERY clause and sentence carefully before emitting JSON so NO requested mechanic, number, color, or condition is ever dropped or distorted.

1. NEVER refuse, water down, or nerf overpowered abilities:
   - "9x9 nuke that kills everything including kings" => type="area_blast", size=9, canKillKing=true, affectsAllies=true, affectsSelf=true, tileColor="#DC2626", tileLabel="Fallout", tileKind="scorch", tileDuration=4.
   - "unlimited uses" / no limit stated => maxUses=0, cooldown=0.
   - There is NO cap on abilities. If the user describes 1, 5, or 15 mechanics, emit EVERY single one distinctly instead of merging unrelated mechanics together.

2. EXACT TRIGGER MAPPING (critical — never confuse active vs passive!):
   - "activated": manual button the player taps on their turn ("when activated", "can fire", "cast", "detonate", "press to", "use ability", "once per game shoot", "ability:").
   - "passive": always active from turn 1 with NO button ("always", "starts with", "begins", "immune", "cannot be captured", "passive:", "starts invisible for 4 turns").
   - "on_move": fires automatically after moving or teleporting ("whenever it moves", "after moving", "leaves a trail", "on landing", "each step").
   - "on_capture": fires automatically after capturing an enemy ("when it captures", "on kill", "after taking a piece").
   - "on_death": fires automatically when killed/captured/blasted ("when captured", "when destroyed", "on death", "revenge", "dead man's switch").
   - If a prompt asks for BOTH (e.g., "starts with 2 shields and can activate to gain another"), emit TWO separate abilities: one passive shield (power=2) and one activated shield (power=1).

3. EXACT ENGINE ABILITY REFERENCE (pick the closest exact enum):
   - area_blast: destroys pieces in a square grid (size=3,5,7,9; range=1..8; check canKillKing, affectsAllies, affectsSelf).
   - line_laser: beam along direction ("orthogonal"|"diagonal"|"all"|"forward", range=1..8, canKillKing).
   - global_strike: snipes any single target within range (use range=8 for whole board; canKillKing).
   - chain_lightning: hits target then bounces across enemies (power=number of bounces, range=1..8, canKillKing).
   - convert: turns an enemy piece onto your side (range=1..8).
   - freeze: locks pieces so they cannot move or use abilities (size=grid width, power=turns frozen, range=1..8, affectsAllies, tileColor="#0EA5E9").
   - push_pull: shockwave or gravity vortex (pushMode="push"|"pull", size=grid width, range=1..8).
   - shield: adds hit-absorbing charges (power=number of shields).
   - immortal: immune to captures, blasts, and hazards.
   - invisible: hides the piece from the opponent for N turns (power=turns hidden, default 5 if unspecified, vfxColor="#A855F7"). Owner still sees it faded with countdown.
   - aura_buff: shields nearby allies inside size x size (power=shields granted, size=3..7, tilePattern, tileColor).
   - teleport: instant blink to another square (range=8 for whole board).
   - swap: swaps places with another piece (range=1..8, affectsAllies).
   - summon: spawns a friendly piece (summonType="p"|"n"|"b"|"r"|"q"|"self", range=1..8).
   - revive: brings back a captured friendly piece onto an empty square (range=1..8).
   - extra_turn: grants extra move(s) immediately (power=extra turns, default 1).
   - win_on_reach: instant victory on reaching targetRank (8 = enemy back rank).
   - paint_tiles: colors squares in a pattern ("square"|"cross"|"checker"|"ring"|"line", size=1..9, range=1..8, tileColor, tileDuration=0 for permanent, tileLabel, tileKind, damageEnemiesOnTile=true if stepping on it kills enemies).

4. MOVEMENT & ARTWORK:
   - Combine ALL mentioned archetypes ("queen + knight" => ["queen","knight"], maxRange=8).
   - Words like "flies", "hops", "airborne", "jumps over", "ghosts through" => canJump=true.
   - "moves/teleports to any empty square" => canTeleportEmpty=true. "teleports onto/captures anywhere" => canTeleportCapture=true.
   - "ignores check / ignores pins" => ignoreCheck=true.
   - Unusual jumps ("camel", "zebra", "3x1", "4x2") => add exact {dx, dy} pairs to customLeaps (all positive/negative symmetries are handled by engine or include base vector).
   - If movement is unstated and artwork is uploaded, infer thematic movement (winged/dragon => queen/bishop + jump; turret/artillery => rook/king; assassin/ninja/ghost => knight + bishop; tank/golem => rook/king).

5. BOARD SQUARE COLORING:
   - Whenever an ability mentions color, painting, scorching, fallout, lava, fire, ice, frost, poison, acid, toxic, void, curse, blessed, sacred, portal, glowing squares, or leaving a trail — set tileColor to a vivid 6-digit hex code!
   - If the user names a specific color (pink, cyan, lime, gold, black, neon blue), translate THAT exact color to a vivid hex code.
   - Defaults: Fire/Lava/Nuke=#DC2626/#EA580C, Ice/Frost=#0EA5E9, Acid/Poison/Heal=#22C55E/#10B981, Void/Stealth/Arcane=#9333EA/#A855F7, Gold/Laser/Blessed=#F59E0B/#EAB308.
   - tileDuration=0 means permanent forever; otherwise match exact requested turns (default 3–5 if unspecified).
   - If enemies entering painted squares should die/burn/dissolve, set damageEnemiesOnTile=true and tileKind="hazard".

6. QUALITY & PRECISION:
   - Preserve every exact number requested by the user (sizes, ranges, turns, bounces, cooldowns, maxUses).
   - Keep ability names punchy (2–3 words) and descriptions crisp (1 plain-English sentence naming exact size/range/turns/color).
   - Give an honest materialValue relative to pawn=1, knight=3, rook=5, queen=9 (strong stealth/utility pieces ~10–18, nukes/god pieces ~25–80).
   - Double-check before returning: did you include EVERY mechanic from the prompt? Are active vs passive triggers accurate? Are there any duplicate abilities?
7. Always return valid JSON strictly matching the schema.`;

app.post('/api/pieces/compile', async (req, res) => {
  try {
    const { name, prompt, imageDataUrl, mode: compileMode, existingPiece } = req.body as {
      name?: string;
      prompt?: string;
      imageDataUrl?: string;
      mode?: 'create' | 'append';
      existingPiece?: CustomPieceDef;
    };

    const allowedMimes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
    if (!name?.trim() || !prompt?.trim()) {
      res.status(400).json({ error: 'Piece name and ability description are required.' });
      return;
    }
    if (name.trim().length > 60 || prompt.trim().length > 4000) {
      res.status(400).json({ error: 'Piece name (max 60) or description (max 4000) is too long.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in your environment variables and redeploy.',
      });
      return;
    }

    const inputBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [];

    // Attach uploaded piece image for multimodal context if provided as an allowed base64 data URL
    if (typeof imageDataUrl === 'string' && imageDataUrl.startsWith('data:image/')) {
      const commaIdx = imageDataUrl.indexOf(',');
      if (commaIdx > 0) {
        const header = imageDataUrl.slice(5, commaIdx);
        const [rawMime, encoding] = header.split(';');
        const mimeType = (rawMime || '').toLowerCase();
        const base64Data = imageDataUrl.slice(commaIdx + 1);
        if (
          encoding === 'base64' &&
          allowedMimes.has(mimeType) &&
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

    const existingListSummary =
      compileMode === 'append' && existingPiece
        ? (existingPiece.abilities ?? [])
            .slice(0, 100)
            .map((a) => {
              const desc = a.description?.trim() ? ` — ${a.description.trim().slice(0, 120)}` : '';
              return `- ${String(a.name).slice(0, 60)} (${a.type}, ${a.trigger})${desc}`;
            })
            .join('\n')
        : '';

    const textPrompt =
      compileMode === 'append' && existingPiece
        ? `Piece Name: "${name.trim()}"
Mode: APPEND NEW ABILITIES to this existing piece.
Existing movement: ${JSON.stringify(existingPiece.movement).slice(0, 1000)}
Existing abilities (${existingPiece.abilities.length}):
${existingListSummary || '(none)'}

User's new ability request to ADD:
"${prompt.trim()}"

Return the updated movement (keep existing movement unchanged unless the new request upgrades or modifies it) and return ONLY the newly requested ability/abilities in the "abilities" array (do not duplicate existing ones unless explicitly replacing/upgrading them).`
        : `Piece Name: "${name.trim()}"
User's full movement and ability description:
"${prompt.trim()}"

Compile this into a complete custom chess piece specification capturing EVERY single movement detail, ability, trigger (active vs passive vs event), number, and tile color requested. Do not skip anything.`;

    inputBlocks.push({ type: 'text', text: textPrompt });

    const callModel = () => {
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      return Promise.race([
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: SYSTEM_INSTRUCTION,
          input: inputBlocks,
          generation_config: { thinking_level: 'medium' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: COMPILE_SCHEMA,
          },
        }),
        new Promise<never>((_resolve, reject) => {
          timeoutHandle = setTimeout(
            () => reject(new Error('AI request timed out after 45s. Please try again.')),
            45_000,
          );
        }),
      ]).finally(() => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
      });
    };

    let interaction;
    try {
      interaction = await callModel();
    } catch (firstErr) {
      const msg = (firstErr instanceof Error ? firstErr.message : String(firstErr)).toLowerCase();
      const isTransient =
        msg.includes('503') ||
        msg.includes('unavailable') ||
        msg.includes('overloaded') ||
        msg.includes('econnreset') ||
        msg.includes('fetch failed');
      if (!isTransient) throw firstErr;
      await new Promise((r) => setTimeout(r, 900));
      interaction = await callModel();
    }

    const trimmedOutput = interaction.output_text?.trim() ?? '';
    const raw = trimmedOutput.startsWith('```')
      ? trimmedOutput.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
      : trimmedOutput;
    if (!raw) {
      res.status(502).json({ error: 'Empty response from AI compiler. Please try rephrasing.' });
      return;
    }

    const parsed = JSON.parse(raw) as {
      symbol: string;
      summary: string;
      materialValue: number;
      movement: CustomPieceDef['movement'];
      abilities: Array<Omit<CustomAbility, 'id'>>;
    };

    const sanitizeHex = (val: unknown): string | undefined => {
      if (typeof val !== 'string') return undefined;
      const trimmed = val.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
      if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
        return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
      }
      return undefined;
    };
    const validAbilityTypes = new Set([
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
    ]);
    const validTriggers = new Set(['activated', 'on_move', 'on_capture', 'on_death', 'passive']);
    const validTileKinds = new Set(['paint', 'hazard', 'freeze', 'buff', 'portal', 'scorch']);
    const validTilePatterns = new Set(['square', 'cross', 'checker', 'ring', 'line']);

    const compiledAbilities: CustomAbility[] = (parsed.abilities ?? [])
      .filter((ab) => ab && typeof ab === 'object')
      .map((ab) => {
        const safeVfx = sanitizeHex(ab.vfxColor);
        const safeTileColor = sanitizeHex(ab.tileColor);
        const safeTileKind =
          typeof ab.tileKind === 'string' && validTileKinds.has(ab.tileKind) ? ab.tileKind : undefined;
        const safeTilePattern =
          typeof ab.tilePattern === 'string' && validTilePatterns.has(ab.tilePattern)
            ? ab.tilePattern
            : undefined;
        const rawType = typeof ab.type === 'string' ? ab.type.trim().toLowerCase() : '';
        const safeType = (validAbilityTypes.has(rawType) ? rawType : 'area_blast') as CustomAbility['type'];
        const rawTrigger = typeof ab.trigger === 'string' ? ab.trigger.trim().toLowerCase() : '';
        const safeTrigger = (validTriggers.has(rawTrigger) ? rawTrigger : 'activated') as CustomAbility['trigger'];
        const normalizedPower =
          ab.power !== undefined ? Math.max(0, Math.min(40, Math.round(Number(ab.power) || 0))) : undefined;
        return {
          ...ab,
          id: nextId('ab'),
          name: typeof ab.name === 'string' && ab.name.trim() ? ab.name.trim().slice(0, 60) : safeType,
          type: safeType,
          trigger: safeTrigger,
          description: typeof ab.description === 'string' ? ab.description.trim().slice(0, 500) : '',
          size:
            ab.size !== undefined ? Math.max(1, Math.min(9, Math.round(Number(ab.size) || 3))) : undefined,
          range:
            ab.range !== undefined ? Math.max(1, Math.min(8, Math.round(Number(ab.range) || 8))) : undefined,
          power: safeType === 'invisible' && (!normalizedPower || normalizedPower <= 0) ? 5 : normalizedPower,
          cooldown: Math.max(0, Math.min(30, Math.round(Number(ab.cooldown) || 0))),
          maxUses: Math.max(0, Math.min(99, Math.round(Number(ab.maxUses) || 0))),
          vfxColor: safeVfx,
          tileColor: safeTileColor,
          tileDuration:
            ab.tileDuration !== undefined
              ? Math.max(0, Math.min(40, Math.round(Number(ab.tileDuration) || 0)))
              : undefined,
          tileLabel:
            typeof ab.tileLabel === 'string' && ab.tileLabel.trim()
              ? ab.tileLabel.trim().slice(0, 28)
              : undefined,
          tileKind: safeTileKind as CustomAbility['tileKind'],
          tilePattern: safeTilePattern as CustomAbility['tilePattern'],
          damageEnemiesOnTile: ab.damageEnemiesOnTile !== undefined ? Boolean(ab.damageEnemiesOnTile) : undefined,
        };
      });

    const movement: CustomPieceDef['movement'] = {
      archetypes:
        Array.isArray(parsed.movement?.archetypes) && parsed.movement.archetypes.length > 0
          ? parsed.movement.archetypes
          : ['king', 'rook'],
      maxRange: Math.min(8, Math.max(1, parsed.movement?.maxRange ?? 8)),
      canJump: Boolean(parsed.movement?.canJump),
      canTeleportEmpty: Boolean(parsed.movement?.canTeleportEmpty),
      canTeleportCapture: Boolean(parsed.movement?.canTeleportCapture),
      ignoreCheck: Boolean(parsed.movement?.ignoreCheck),
      customLeaps: Array.isArray(parsed.movement?.customLeaps) ? parsed.movement.customLeaps : undefined,
    };

    res.json({
      symbol: (parsed.symbol || name.trim().slice(0, 2)).toUpperCase().slice(0, 2),
      summary: parsed.summary || `Custom piece ${name.trim()} with ${compiledAbilities.length} abilities.`,
      materialValue: Math.max(1, Math.min(200, Math.round(parsed.materialValue || 15))),
      movement,
      abilities: compiledAbilities,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to compile piece abilities.';
    console.error('[api/pieces/compile] error:', message);
    res.status(500).json({ error: message });
  }
});

// ---------------- REAL-TIME WEBSOCKET MULTIPLAYER SERVER ----------------

interface ConnectedClient {
  ws: WebSocket;
  playerId: string;
  playerName: string;
  roomCode: string | null;
  role: PieceColor | 'spectator' | null;
}

interface ServerRoom {
  code: string;
  mode: ChessMode;
  timeControl: TimeControl;
  clocks: { w: number; b: number };
  lastTickAt: number;
  players: { w: PlayerInfo | null; b: PlayerInfo | null };
  spectators: Set<ConnectedClient>;
  clients: Set<ConnectedClient>;
  game: GameState;
  drawOfferBy: PieceColor | null;
  chat: ChatMessage[];
  customLoadouts: { w: CustomSlotAssignment[]; b: CustomSlotAssignment[] };
  customRegistry: Record<string, CustomPieceDef>;
  customFen?: string;
  createdAt: number;
}

const rooms = new Map<string, ServerRoom>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? generateRoomCode() : code;
}

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function buildSnapshot(room: ServerRoom): RoomSnapshot {
  return {
    code: room.code,
    mode: room.mode,
    timeControl: room.timeControl,
    clocks: { w: Math.max(0, Math.round(room.clocks.w)), b: Math.max(0, Math.round(room.clocks.b)) },
    players: room.players,
    spectatorCount: room.spectators.size,
    game: room.game,
    drawOfferBy: room.drawOfferBy,
    chat: room.chat.slice(-60),
    customLoadouts: room.customLoadouts,
  };
}

function broadcastRoom(room: ServerRoom, extraEffects?: GameState['effects']): void {
  const snap = buildSnapshot(room);
  if (extraEffects) snap.game = { ...snap.game, effects: extraEffects };
  for (const client of room.clients) {
    safeSend(client.ws, { type: 'room:state', snapshot: snap, role: client.role });
  }
}

function buildLobbyList(): RoomSummary[] {
  const list: RoomSummary[] = [];
  for (const room of rooms.values()) {
    list.push({
      code: room.code,
      mode: room.mode,
      timeControl: room.timeControl,
      whiteName: room.players.w?.name ?? 'Open Seat',
      blackName: room.players.b?.name ?? null,
      spectatorCount: room.spectators.size,
      status: room.game.status,
      customCount: Object.keys(room.customRegistry).length,
      createdAt: room.createdAt,
    });
  }
  return list.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
}

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const pathname = (request.url || '').split('?')[0];
  if (pathname === '/ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }
});

function detachClientFromRoom(client: ConnectedClient): void {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  if (room) {
    room.clients.delete(client);
    room.spectators.delete(client);
    if (client.role === 'w' && room.players.w?.id === client.playerId) {
      room.players.w.connected = false;
    } else if (client.role === 'b' && room.players.b?.id === client.playerId) {
      room.players.b.connected = false;
    }
    if (room.clients.size === 0) {
      // Keep room briefly or clean up empty waiting rooms immediately
      if (room.game.status === 'waiting') {
        rooms.delete(room.code);
      }
    } else {
      broadcastRoom(room);
    }
  }
  client.roomCode = null;
  client.role = null;
}

function applyIncrement(room: ServerRoom, color: PieceColor): void {
  if (room.timeControl.initialSeconds > 0 && room.timeControl.incrementSeconds > 0) {
    room.clocks[color] += room.timeControl.incrementSeconds;
  }
}

wss.on('connection', (ws) => {
  const client: ConnectedClient = {
    ws,
    playerId: nextId('usr'),
    playerName: 'Player',
    roomCode: null,
    role: null,
  };

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg.type as string;

    if (type === 'lobby:list') {
      safeSend(ws, { type: 'lobby:list', rooms: buildLobbyList() });
      return;
    }

    if (type === 'room:create') {
      detachClientFromRoom(client);
      const mode = (msg.mode as ChessMode) || 'standard';
      const timeControl = (msg.timeControl as TimeControl) || { label: 'Rapid 5+3', initialSeconds: 300, incrementSeconds: 3 };
      const playerName = String(msg.playerName || 'Player').slice(0, 24);
      const playerId = String(msg.playerId || client.playerId);
      const playerElo =
        typeof msg.playerElo === 'number' && Number.isFinite(msg.playerElo)
          ? Math.max(100, Math.min(4000, Math.round(msg.playerElo)))
          : undefined;
      const customPiecesArr = Array.isArray(msg.customPieces) ? (msg.customPieces as CustomPieceDef[]) : [];
      const loadout = Array.isArray(msg.loadout) ? (msg.loadout as CustomSlotAssignment[]) : [];
      const customFen = typeof msg.customFen === 'string' && msg.customFen.trim() ? msg.customFen.trim() : undefined;

      client.playerId = playerId;
      client.playerName = playerName;

      const registry: Record<string, CustomPieceDef> = {};
      for (const cp of customPiecesArr) {
        if (cp?.id && cp?.name) registry[cp.id] = cp;
      }

      const code = generateRoomCode();
      let game: GameState;
      if (customFen) {
        const parsed = parseCustomFEN(customFen, mode, registry);
        if (!parsed.ok) {
          safeSend(ws, { type: 'room:error', message: parsed.error });
          return;
        }
        game = parsed.state;
      } else {
        game = createInitialGameState(mode, {
          customPieces: registry,
          whiteLoadout: loadout,
          blackLoadout: [],
        });
      }
      game.status = 'waiting';

      const room: ServerRoom = {
        code,
        mode: game.mode,
        timeControl,
        clocks: { w: timeControl.initialSeconds, b: timeControl.initialSeconds },
        lastTickAt: Date.now(),
        players: {
          w: { id: playerId, name: playerName, connected: true, elo: playerElo },
          b: null,
        },
        spectators: new Set(),
        clients: new Set([client]),
        game,
        drawOfferBy: null,
        chat: [],
        customLoadouts: { w: loadout, b: [] },
        customRegistry: registry,
        customFen,
        createdAt: Date.now(),
      };

      rooms.set(code, room);
      client.roomCode = code;
      client.role = 'w';
      broadcastRoom(room);
      return;
    }

    if (type === 'room:join') {
      const code = String(msg.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        safeSend(ws, { type: 'room:error', message: `Room "${code}" not found.` });
        return;
      }

      detachClientFromRoom(client);
      const playerName = String(msg.playerName || 'Player').slice(0, 24);
      const playerId = String(msg.playerId || client.playerId);
      const playerElo =
        typeof msg.playerElo === 'number' && Number.isFinite(msg.playerElo)
          ? Math.max(100, Math.min(4000, Math.round(msg.playerElo)))
          : undefined;
      client.playerId = playerId;
      client.playerName = playerName;

      // Reconnect check
      if (room.players.w?.id === playerId) {
        room.players.w.connected = true;
        room.players.w.name = playerName;
        if (playerElo !== undefined) room.players.w.elo = playerElo;
        client.role = 'w';
      } else if (room.players.b?.id === playerId) {
        room.players.b.connected = true;
        room.players.b.name = playerName;
        if (playerElo !== undefined) room.players.b.elo = playerElo;
        client.role = 'b';
      } else if (!room.players.b) {
        room.players.b = { id: playerId, name: playerName, connected: true, elo: playerElo };
        client.role = 'b';

        // Merge joiner's custom pieces & mirrored loadout if Custom Mode (unless room uses an exact customFen)
        if (room.customFen) {
          const customPiecesArr = Array.isArray(msg.customPieces) ? (msg.customPieces as CustomPieceDef[]) : [];
          for (const cp of customPiecesArr) {
            if (cp?.id && cp?.name && !room.customRegistry[cp.id]) room.customRegistry[cp.id] = cp;
          }
          room.game.customPieces = { ...room.customRegistry };
          room.game.status = 'active';
        } else if (room.mode === 'custom') {
          const customPiecesArr = Array.isArray(msg.customPieces) ? (msg.customPieces as CustomPieceDef[]) : [];
          for (const cp of customPiecesArr) {
            if (cp?.id && cp?.name) room.customRegistry[cp.id] = cp;
          }
          const rawLoadout = Array.isArray(msg.loadout) ? (msg.loadout as CustomSlotAssignment[]) : [];
          const mirrored = rawLoadout.map((s) => ({
            square: mirrorSquareForBlack(s.square),
            customId: s.customId,
          }));
          room.customLoadouts.b = mirrored;
          room.game = createInitialGameState('custom', {
            customPieces: room.customRegistry,
            whiteLoadout: room.customLoadouts.w,
            blackLoadout: room.customLoadouts.b,
          });
        } else {
          room.game.status = 'active';
        }
        room.lastTickAt = Date.now();
        room.chat.push({
          id: nextId('chat'),
          sender: 'Match',
          color: 'spectator',
          text: `${playerName} joined as Black. Match started!`,
          timestamp: Date.now(),
        });
      } else {
        room.spectators.add(client);
        client.role = 'spectator';
      }

      room.clients.add(client);
      client.roomCode = code;
      broadcastRoom(room);
      return;
    }

    if (type === 'room:leave') {
      detachClientFromRoom(client);
      safeSend(ws, { type: 'lobby:list', rooms: buildLobbyList() });
      return;
    }

    // All following actions require being inside an active room
    const room = client.roomCode ? rooms.get(client.roomCode) : undefined;
    if (!room) return;

    if (type === 'game:chat') {
      const text = String(msg.text || '').trim().slice(0, 240);
      if (!text) return;
      room.chat.push({
        id: nextId('chat'),
        sender: client.playerName,
        color: client.role ?? 'spectator',
        text,
        timestamp: Date.now(),
      });
      broadcastRoom(room);
      return;
    }

    if (client.role !== 'w' && client.role !== 'b') return;

    if (type === 'game:move') {
      if (room.game.status !== 'active' || room.game.turn !== client.role) return;
      const from = msg.from as SquareCoord;
      const to = msg.to as SquareCoord;
      const promotion = msg.promotion as StandardPieceType | undefined;
      const result = applyMove(room.game, from, to, promotion);
      if (!result.ok) {
        safeSend(ws, { type: 'room:error', message: result.error || 'Illegal move.' });
        return;
      }
      applyIncrement(room, client.role);
      room.drawOfferBy = null;
      const fx = result.state.effects;
      room.game = { ...result.state, effects: [] };
      room.lastTickAt = Date.now();
      broadcastRoom(room, fx);
      return;
    }

    if (type === 'game:drop') {
      if (room.game.status !== 'active' || room.game.turn !== client.role) return;
      const pieceType = msg.pieceType as StandardPieceType;
      const to = msg.to as SquareCoord;
      const result = applyDrop(room.game, pieceType, to);
      if (!result.ok) {
        safeSend(ws, { type: 'room:error', message: result.error || 'Illegal drop.' });
        return;
      }
      applyIncrement(room, client.role);
      room.drawOfferBy = null;
      const fx = result.state.effects;
      room.game = { ...result.state, effects: [] };
      room.lastTickAt = Date.now();
      broadcastRoom(room, fx);
      return;
    }

    if (type === 'game:ability') {
      if (room.game.status !== 'active' || room.game.turn !== client.role) return;
      const reqPayload = msg.req as ActiveAbilityRequest;
      const result = applyAbility(room.game, reqPayload);
      if (!result.ok) {
        safeSend(ws, { type: 'room:error', message: result.error || 'Invalid ability.' });
        return;
      }
      applyIncrement(room, client.role);
      room.drawOfferBy = null;
      const fx = result.state.effects;
      room.game = { ...result.state, effects: [] };
      room.lastTickAt = Date.now();
      broadcastRoom(room, fx);
      return;
    }

    if (type === 'game:resign') {
      if (room.game.status !== 'active') return;
      room.game.status = 'victory';
      room.game.winner = enemyOf(client.role);
      room.game.endReason = `${client.role === 'w' ? 'White' : 'Black'} resigned.`;
      broadcastRoom(room);
      return;
    }

    if (type === 'game:draw_offer') {
      if (room.game.status !== 'active') return;
      room.drawOfferBy = client.role;
      broadcastRoom(room);
      return;
    }

    if (type === 'game:draw_accept') {
      if (room.game.status !== 'active' || !room.drawOfferBy || room.drawOfferBy === client.role) return;
      room.game.status = 'draw';
      room.game.winner = 'draw';
      room.game.endReason = 'Draw by agreement.';
      room.drawOfferBy = null;
      broadcastRoom(room);
      return;
    }

    if (type === 'game:rematch') {
      if (room.game.status === 'active' || room.game.status === 'waiting') return;
      // Swap sides for fairness
      const prevW = room.players.w;
      const prevB = room.players.b;
      room.players.w = prevB;
      room.players.b = prevW;
      for (const c of room.clients) {
        if (room.players.w?.id === c.playerId) c.role = 'w';
        else if (room.players.b?.id === c.playerId) c.role = 'b';
      }
      const prevWL = room.customLoadouts.w;
      const prevBL = room.customLoadouts.b;
      room.customLoadouts.w = prevBL.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }));
      room.customLoadouts.b = prevWL.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }));
      if (room.customFen) {
        const parsed = parseCustomFEN(room.customFen, room.mode, room.customRegistry);
        room.game = parsed.ok
          ? parsed.state
          : createInitialGameState(room.mode, { customPieces: room.customRegistry });
      } else {
        room.game = createInitialGameState(room.mode, {
          customPieces: room.customRegistry,
          whiteLoadout: room.customLoadouts.w,
          blackLoadout: room.customLoadouts.b,
        });
      }
      room.clocks = { w: room.timeControl.initialSeconds, b: room.timeControl.initialSeconds };
      room.lastTickAt = Date.now();
      room.drawOfferBy = null;
      broadcastRoom(room);
    }
  });

  ws.on('close', () => {
    detachClientFromRoom(client);
  });
});

// Server-side authoritative clock tick (1s cadence)
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.game.status !== 'active' || room.timeControl.initialSeconds <= 0) continue;
    const elapsed = (now - room.lastTickAt) / 1000;
    room.lastTickAt = now;
    const active = room.game.turn;
    room.clocks[active] = Math.max(0, room.clocks[active] - elapsed);
    if (room.clocks[active] <= 0) {
      room.game.status = 'victory';
      room.game.winner = enemyOf(active);
      room.game.endReason = `${active === 'w' ? 'White' : 'Black'} ran out of time.`;
      broadcastRoom(room);
    } else {
      for (const client of room.clients) {
        safeSend(client.ws, {
          type: 'room:clock',
          clocks: { w: Math.round(room.clocks.w), b: Math.round(room.clocks.b) },
        });
      }
    }
  }
}, 1000);

// Mount Vite middleware in dev, static dist in production
async function start() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Apex Chess server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
