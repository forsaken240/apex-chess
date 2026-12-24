export type PieceColor = 'w' | 'b';

export type StandardPieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type ChessMode =
  | 'standard'
  | 'chess960'
  | 'koth'
  | 'threeCheck'
  | 'atomic'
  | 'antichess'
  | 'horde'
  | 'crazyhouse'
  | 'racingKings'
  | 'custom';

export interface ModeMetadata {
  id: ChessMode;
  name: string;
  shortName: string;
  description: string;
  stockfishNative: boolean;
  rulesSummary: string;
}

export const CHESS_MODES: ModeMetadata[] = [
  {
    id: 'standard',
    name: 'Standard',
    shortName: 'Standard',
    description: 'Classic FIDE tournament chess with castling, en passant, and promotion.',
    stockfishNative: true,
    rulesSummary: 'Checkmate the opponent king.',
  },
  {
    id: 'chess960',
    name: 'Chess960',
    shortName: '960',
    description: 'Fischer Random starting positions with castling to standard g/c squares.',
    stockfishNative: true,
    rulesSummary: '960 randomized back ranks.',
  },
  {
    id: 'koth',
    name: 'King of the Hill',
    shortName: 'KOTH',
    description: 'Win by checkmate or by marching your king onto d4, d5, e4, or e5.',
    stockfishNative: false,
    rulesSummary: 'Control the center hill with your king.',
  },
  {
    id: 'threeCheck',
    name: 'Three-Check',
    shortName: '3-Check',
    description: 'Deliver three checks against the enemy king to win on the spot.',
    stockfishNative: false,
    rulesSummary: 'First to 3 checks or checkmate wins.',
  },
  {
    id: 'atomic',
    name: 'Atomic',
    shortName: 'Atomic',
    description: 'Every capture triggers a 3x3 blast destroying adjacent non-pawn pieces.',
    stockfishNative: false,
    rulesSummary: 'Explode the enemy king without blowing up yours.',
  },
  {
    id: 'antichess',
    name: 'Antichess',
    shortName: 'Antichess',
    description: 'Captures are forced and there is no check. Lose all pieces to win.',
    stockfishNative: false,
    rulesSummary: 'First player to lose all pieces wins.',
  },
  {
    id: 'horde',
    name: 'Horde',
    shortName: 'Horde',
    description: 'White commands a 36-pawn swarm against Black’s full royal army.',
    stockfishNative: false,
    rulesSummary: 'Pawns must mate; Black must clear every pawn.',
  },
  {
    id: 'crazyhouse',
    name: 'Crazyhouse',
    shortName: 'Crazyhouse',
    description: 'Captured pieces join your pocket and can be dropped onto empty squares.',
    stockfishNative: false,
    rulesSummary: 'Drop captured pieces back into battle.',
  },
  {
    id: 'racingKings',
    name: 'Racing Kings',
    shortName: 'Racing',
    description: 'Both kings start on ranks 1–2 and sprint to rank 8. No checks allowed.',
    stockfishNative: false,
    rulesSummary: 'First king to rank 8 wins the race.',
  },
  {
    id: 'custom',
    name: 'Custom Mode',
    shortName: 'Custom',
    description: 'Deploy your AI-forged custom pieces with unlimited overpowered abilities.',
    stockfishNative: false,
    rulesSummary: 'Unlimited custom abilities vs Stockfish or players.',
  },
];

export type AbilityType =
  | 'area_blast'
  | 'line_laser'
  | 'teleport'
  | 'convert'
  | 'summon'
  | 'freeze'
  | 'shield'
  | 'extra_turn'
  | 'revive'
  | 'swap'
  | 'chain_lightning'
  | 'immortal'
  | 'push_pull'
  | 'global_strike'
  | 'win_on_reach'
  | 'aura_buff'
  | 'paint_tiles'
  | 'invisible';

export type TileEffectKind = 'paint' | 'hazard' | 'freeze' | 'buff' | 'portal' | 'scorch';
export type TilePattern = 'square' | 'cross' | 'checker' | 'ring' | 'line';

export interface BoardTileEffect {
  /** Validated 6-digit hex color used to tint the board square */
  color: string;
  /** Optional short label displayed on tooltip / subtle corner badge */
  label?: string;
  /** Visual/gameplay classification */
  kind?: TileEffectKind;
  /** Remaining full turn cycles before fading (0 = permanent) */
  turnsRemaining: number;
  /** Color of the player who painted this square */
  sourceColor?: PieceColor;
  /** If true, enemy pieces stepping onto this tile suffer hazard destruction (respecting shields/immortality) */
  damageEnemies?: boolean;
}

export type AbilityTrigger = 'activated' | 'on_move' | 'on_capture' | 'on_death' | 'passive';

export interface CustomAbility {
  id: string;
  name: string;
  type: AbilityType;
  trigger: AbilityTrigger;
  description: string;
  /** Square grid width for area_blast/freeze/summon (e.g. 9 for a 9x9 nuke!) */
  size?: number;
  /** Range in squares (0 or 99 = whole board / unlimited) */
  range?: number;
  /** Number of hits/turns/targets/spawns */
  power?: number;
  /** Affects friendly pieces as well */
  affectsAllies?: boolean;
  /** Destroys/affects the piece itself */
  affectsSelf?: boolean;
  /** Can destroy or target kings */
  canKillKing?: boolean;
  /** Laser direction mode */
  direction?: 'orthogonal' | 'diagonal' | 'all' | 'forward';
  /** Cooldown in full turns (0 = every turn) */
  cooldown?: number;
  /** Max uses per game (0 = unlimited) */
  maxUses?: number;
  /** For summon: which piece type to spawn */
  summonType?: StandardPieceType | 'self';
  /** For win_on_reach: target rank relative to owner (8 = enemy back rank) */
  targetRank?: number;
  /** For push_pull: push away or pull toward */
  pushMode?: 'push' | 'pull';
  /** Color accent for VFX */
  vfxColor?: string;
  /** Optional hex color to paint affected board squares (e.g. '#EF4444', '#38BDF8', '#22C55E', '#A855F7') */
  tileColor?: string;
  /** Turns the painted square color remains on the board (0 = permanent, default 3) */
  tileDuration?: number;
  /** Short 1-2 word label for painted squares (e.g. 'Fallout', 'Ice', 'Blessed', 'Toxic') */
  tileLabel?: string;
  /** Visual/gameplay style for painted squares */
  tileKind?: TileEffectKind;
  /** Geometric shape for painted squares */
  tilePattern?: TilePattern;
  /** If true, enemy non-immortal pieces landing on painted hazard squares are destroyed */
  damageEnemiesOnTile?: boolean;
}

export interface CustomLeap {
  dx: number;
  dy: number;
}

export interface CustomMovement {
  /** Base movement archetypes combined (union of all listed!) */
  archetypes: Array<'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king'>;
  /** Max sliding distance (1–8, 8 = unlimited board range) */
  maxRange: number;
  /** Can jump over blocking pieces like a knight */
  canJump: boolean;
  /** Can teleport to any empty square on the board */
  canTeleportEmpty: boolean;
  /** Can teleport directly onto an enemy to capture it */
  canTeleportCapture: boolean;
  /** Custom jump vectors (dx, dy) */
  customLeaps?: CustomLeap[];
  /** Can move even if pinned (ignored if not king) */
  ignoreCheck?: boolean;
}

export interface CustomPieceDef {
  id: string;
  name: string;
  /** Short 1-2 character fallback symbol */
  symbol: string;
  /** Data URL (uploaded image) or generated asset path */
  imageUrl: string;
  /** AI or author flavor summary */
  summary: string;
  /** Approximate material value for AI eval (can be 1 to 1000!) */
  materialValue: number;
  movement: CustomMovement;
  /** UNLIMITED abilities — no cap! */
  abilities: CustomAbility[];
  /** Optional raw prompt history so user can stack more abilities */
  promptHistory?: string[];
  isStarter?: boolean;
  createdAt: number;
}

export interface BoardPiece {
  id: string;
  type: StandardPieceType;
  color: PieceColor;
  customId?: string;
  hasMoved: boolean;
  shields: number;
  frozenTurns: number;
  /** Was originally a pawn and promoted (for Crazyhouse reversion) */
  promoted?: boolean;
  /** Tracks per-ability cooldowns remaining */
  abilityCooldowns?: Record<string, number>;
  /** Tracks per-ability uses spent */
  abilityUses?: Record<string, number>;
  /** If true, cannot be captured/blasted */
  immortal?: boolean;
  /** Aura bonus range / shield */
  auraBuffed?: boolean;
  /** Number of opponent turns remaining while hidden from the opponent */
  invisibleTurns?: number;
}

export interface SquareCoord {
  rank: number; // 0 (rank 1, White back) .. 7 (rank 8, Black back)
  file: number; // 0 (a) .. 7 (h)
}

export interface CastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
  /** Rook starting files for Chess960 castling */
  wKRookFile: number;
  wQRookFile: number;
  bKRookFile: number;
  bQRookFile: number;
}

export type MoveJudgmentKind =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface MoveRecord {
  ply: number;
  color: PieceColor;
  notation: string;
  from?: string;
  to?: string;
  pieceName: string;
  capturedName?: string;
  specialTag?: string;
  abilityName?: string;
  judgment?: MoveJudgmentKind;
  judgmentNote?: string;
  evalAfterCp?: number;
}

export type EffectKind =
  | 'blast'
  | 'laser'
  | 'lightning'
  | 'freeze'
  | 'convert'
  | 'summon'
  | 'teleport'
  | 'shield'
  | 'revive'
  | 'swap'
  | 'push'
  | 'banner';

export interface VisualEffect {
  id: string;
  kind: EffectKind;
  color: string;
  center?: SquareCoord;
  from?: SquareCoord;
  to?: SquareCoord;
  squares: SquareCoord[];
  label?: string;
  createdAt: number;
}

export type GameStatus = 'waiting' | 'active' | 'checkmate' | 'stalemate' | 'draw' | 'victory';

export interface GameState {
  mode: ChessMode;
  board: Array<Array<BoardPiece | null>>; // [rank 0..7][file 0..7]
  turn: PieceColor;
  castling: CastlingRights;
  enPassant: SquareCoord | null;
  halfMoveClock: number;
  fullMoveNumber: number;
  checksDelivered: { w: number; b: number };
  /** Crazyhouse pocket pieces & captured tracking for revive */
  pocket: { w: StandardPieceType[]; b: StandardPieceType[] };
  capturedHistory: { w: Array<{ type: StandardPieceType; customId?: string }>; b: Array<{ type: StandardPieceType; customId?: string }> };
  status: GameStatus;
  winner: PieceColor | 'draw' | null;
  endReason?: string;
  /** Extra turn counter granted by custom abilities */
  extraTurns: number;
  /** For Racing Kings: if White hits rank 8, Black gets one final turn to tie */
  racingWhiteFinished?: boolean;
  /** Registry of custom piece definitions in play (synced over WS!) */
  customPieces: Record<string, CustomPieceDef>;
  /** Move log */
  history: MoveRecord[];
  /** Last move highlight */
  lastMove?: { from: SquareCoord; to: SquareCoord } | null;
  /** Active VFX burst (cleared client-side after animation) */
  effects: VisualEffect[];
  /** Persistent or timed custom square color overlays keyed by "rank,file" */
  tileEffects?: Record<string, BoardTileEffect>;
  /** Initial Chess960 index if applicable */
  chess960Index?: number;
  /** Position counts for threefold repetition */
  positionCounts?: Record<string, number>;
}

export interface CustomSlotAssignment {
  square: string; // e.g. 'd1', 'a2'
  customId: string;
}

export interface TimeControl {
  label: string;
  initialSeconds: number;
  incrementSeconds: number;
}

export const TIME_CONTROLS: TimeControl[] = [
  { label: 'Bullet 1+0', initialSeconds: 60, incrementSeconds: 0 },
  { label: 'Blitz 3+2', initialSeconds: 180, incrementSeconds: 2 },
  { label: 'Rapid 5+3', initialSeconds: 300, incrementSeconds: 3 },
  { label: 'Rapid 10+0', initialSeconds: 600, incrementSeconds: 0 },
  { label: 'Classical 15+10', initialSeconds: 900, incrementSeconds: 10 },
  { label: 'Untimed', initialSeconds: 0, incrementSeconds: 0 },
];

export type OpponentType = 'stockfish' | 'multiplayer' | 'local';

export type BoardTheme = 'walnut' | 'emerald' | 'slate' | 'maple';

export type BoardThemeTexture = 'none' | 'wood' | 'marble' | 'linen' | 'carbon';

export type BoardImageFit = 'cover' | 'contain' | 'repeat';

export interface CustomBoardThemeDef {
  id: string;
  name: string;
  description: string;
  light: string;
  dark: string;
  lightCoord: string;
  darkCoord: string;
  lastMoveColor?: string;
  borderColor?: string;
  texture: BoardThemeTexture;
  autoContrastCoords?: boolean;
  /** Optional compressed WebP/JPEG/HTTPS image for light squares */
  lightImageUrl?: string;
  /** Optional compressed WebP/JPEG/HTTPS image for dark squares */
  darkImageUrl?: string;
  /** Optional compressed WebP/JPEG/HTTPS backdrop spanning the full 8x8 board */
  boardImageUrl?: string;
  /** Opacity (0.15 - 1.0) controlling how strongly uploaded images show over base colors */
  imageOpacity?: number;
  /** Sizing mode for uploaded square / board images */
  imageFit?: BoardImageFit;
  authorName?: string;
  authorId?: string;
  createdAt: number;
  isCustomTheme?: true;
}

export type PieceSetStyle = 'classic' | 'modern' | 'obsidian' | 'royal' | 'alpha';

export type PieceImageSlot =
  | 'wk' | 'wq' | 'wr' | 'wb' | 'wn' | 'wp'
  | 'bk' | 'bq' | 'br' | 'bb' | 'bn' | 'bp';

export type CustomPieceSetImages = Partial<Record<PieceImageSlot, string>>;

export interface CustomPieceSetDef {
  id: string;
  name: string;
  description: string;
  /** Compressed square data URLs (128x128 WebP/JPEG) keyed by wk..bp */
  images: CustomPieceSetImages;
  /** Fallback built-in SVG style for any slot left blank */
  fallbackStyle: PieceSetStyle;
  /** When true, missing Black slots reuse White images with a dark rim/tint */
  autoMirrorColors?: boolean;
  authorName?: string;
  authorId?: string;
  createdAt: number;
  isCustomSet?: true;
}

export interface WorkshopPieceItem {
  id: string;
  authorId: string;
  authorName: string;
  piece: CustomPieceDef;
  likes: number;
  downloads: number;
  createdAt: number;
}

export interface WorkshopPieceSetItem {
  id: string;
  authorId: string;
  authorName: string;
  pieceSet: CustomPieceSetDef;
  likes: number;
  downloads: number;
  createdAt: number;
}

export interface WorkshopBoardThemeItem {
  id: string;
  authorId: string;
  authorName: string;
  boardTheme: CustomBoardThemeDef;
  likes: number;
  downloads: number;
  createdAt: number;
}

export type ModeEloMap = Record<ChessMode, number>;

export type CustomPieceFrame = 'circle' | 'shield' | 'square';

export type AppLanguage = 'en' | 'es' | 'fr' | 'de' | 'pt' | 'ru' | 'ja' | 'zh';

export interface UserPreferences {
  /** Built-in PieceSetStyle OR "custom:<setId>" for user-uploaded/Workshop piece sets */
  pieceSet: PieceSetStyle | string;
  /** Built-in BoardTheme OR "custom:<themeId>" for user-created/Workshop board themes */
  boardTheme: BoardTheme | string;
  customFrame: CustomPieceFrame;
  showCoordinates: boolean;
  showTileEffects: boolean;
  soundEnabled: boolean;
  premovesEnabled?: boolean;
  showMoveJudgments?: boolean;
  language?: AppLanguage;
}

export interface PlayerInfo {
  id: string;
  name: string;
  connected: boolean;
  elo?: number;
}

export interface ChatMessage {
  id: string;
  sender: string;
  color: PieceColor | 'spectator';
  text: string;
  timestamp: number;
}

export interface RoomSummary {
  code: string;
  mode: ChessMode;
  timeControl: TimeControl;
  whiteName: string;
  blackName: string | null;
  spectatorCount: number;
  status: GameStatus;
  customCount: number;
  createdAt: number;
}

export interface RoomSnapshot {
  code: string;
  mode: ChessMode;
  timeControl: TimeControl;
  clocks: { w: number; b: number };
  players: { w: PlayerInfo | null; b: PlayerInfo | null };
  spectatorCount: number;
  game: GameState;
  drawOfferBy: PieceColor | null;
  chat: ChatMessage[];
  customLoadouts: { w: CustomSlotAssignment[]; b: CustomSlotAssignment[] };
}

export interface LegalAction {
  from: SquareCoord;
  to: SquareCoord;
  promotion?: StandardPieceType;
  isCastle?: 'K' | 'Q';
  isEnPassant?: boolean;
  isCapture?: boolean;
  isAbilityTeleport?: boolean;
}

export interface ActiveAbilityRequest {
  piecePos: SquareCoord;
  abilityId: string;
  target?: SquareCoord;
  direction?: { dr: number; df: number };
}

export type StockfishEval =
  | { type: 'cp'; value: number }
  | { type: 'mate'; value: number };
