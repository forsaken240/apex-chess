import { useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Crosshair,
  EyeOff,
  Flame,
  Footprints,
  Paintbrush,
  Plus,
  Search,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import type { AbilityTrigger, AbilityType } from '../shared/types';

interface PieceForgeGuideProps {
  /** Inserts a ready-made prompt snippet straight into the Piece Forge builder. */
  onInsertSnippet: (snippet: string) => void;
  /** True when a piece is already compiled, so snippets hint they append cleanly. */
  hasCompiledPiece?: boolean;
  defaultOpen?: boolean;
}

type GuideCategory = 'all' | 'offense' | 'defense' | 'utility' | 'tiles';

interface TriggerInfo {
  id: AbilityTrigger;
  label: string;
  badgeColor: string;
  kind: 'Manual' | 'Automatic';
  when: string;
  howToUse: string;
  examplePhrase: string;
  icon: typeof Zap;
}

const TRIGGERS: TriggerInfo[] = [
  {
    id: 'activated',
    label: 'Active (Activated)',
    badgeColor: 'text-[#D4A04B] border-[#D4A04B]/45 bg-[#D4A04B]/10',
    kind: 'Manual',
    when: 'Whenever you choose to fire it on your turn.',
    howToUse:
      'Tap the piece on the board, open its ability button in the right panel, and either cast instantly (self-buffs like Shield or Invisible) or pick a highlighted target square.',
    examplePhrase: '"When activated, blast a 5x5 area..." / "Activate to become invisible for 5 turns."',
    icon: Zap,
  },
  {
    id: 'passive',
    label: 'Passive',
    badgeColor: 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10',
    kind: 'Automatic',
    when: 'Active right from turn 1 — never needs a button press.',
    howToUse:
      'Runs automatically at game start or continuously (for example starting with Shield charges, being Immortal, or spawning Invisible for the opening turns).',
    examplePhrase: '"Starts with 2 shields" / "Always immortal" / "Starts invisible for 4 turns."',
    icon: Shield,
  },
  {
    id: 'on_move',
    label: 'On Move',
    badgeColor: 'text-sky-300 border-sky-400/40 bg-sky-500/10',
    kind: 'Automatic',
    when: 'Every time this piece finishes a move or teleport.',
    howToUse:
      'Great for leaving colored trails, painting hazard tiles, refreshing shields, or vanishing into stealth after every reposition.',
    examplePhrase: '"Whenever it moves, leave a 3x3 frost zone" / "Turns invisible after moving."',
    icon: Footprints,
  },
  {
    id: 'on_capture',
    label: 'On Capture',
    badgeColor: 'text-orange-300 border-orange-400/40 bg-orange-500/10',
    kind: 'Automatic',
    when: 'Immediately after this piece captures an enemy.',
    howToUse:
      'Rewards aggressive plays with chain reactions — extra turns, chain lightning, instant stealth escape, or a shockwave around the captured square.',
    examplePhrase: '"On capture, gain an extra turn" / "Vanishes for 3 turns after a kill."',
    icon: Swords,
  },
  {
    id: 'on_death',
    label: 'On Death',
    badgeColor: 'text-rose-300 border-rose-400/40 bg-rose-500/10',
    kind: 'Automatic',
    when: 'The moment an enemy captures or blasts this piece.',
    howToUse:
      'Turns your piece into a trap or martyr — e.g. exploding in a revenge blast, scorching the ground, or freezing nearby attackers.',
    examplePhrase: '"When captured, explode in a 3x3 blast" / "Freezes enemies nearby on death."',
    icon: Skull,
  },
];

interface AbilityDoc {
  type: AbilityType;
  name: string;
  category: Exclude<GuideCategory, 'all'>;
  summary: string;
  bestTriggers: AbilityTrigger[];
  keyOptions: string[];
  snippet: string;
}

const ABILITY_DOCS: AbilityDoc[] = [
  {
    type: 'area_blast',
    name: 'Area Blast',
    category: 'offense',
    summary: 'Destroys every piece inside a square blast zone (from 3x3 up to a full-board 9x9 nuke).',
    bestTriggers: ['activated', 'on_death', 'on_capture'],
    keyOptions: ['size (3–9)', 'range (1–8)', 'canKillKing', 'affectsAllies', 'affectsSelf', 'tileColor'],
    snippet: 'When activated, detonates a 5x5 blast (can hit kings) and leaves scorched red Fallout tiles for 4 turns.',
  },
  {
    type: 'line_laser',
    name: 'Line Laser',
    category: 'offense',
    summary: 'Fires a beam straight along a rank, file, or diagonal, wiping out targets in its path.',
    bestTriggers: ['activated', 'on_move'],
    keyOptions: ['direction (orthogonal / diagonal / all / forward)', 'range', 'canKillKing', 'tileColor'],
    snippet: 'Activate to fire an orthogonal laser beam across the board, burning squares orange for 2 turns.',
  },
  {
    type: 'global_strike',
    name: 'Global Strike',
    category: 'offense',
    summary: 'Targets and eliminates any piece anywhere on the board regardless of blockers.',
    bestTriggers: ['activated'],
    keyOptions: ['range (up to 8)', 'canKillKing', 'cooldown', 'maxUses'],
    snippet: 'Activate to call a global strike on any enemy piece anywhere on the board (2-turn cooldown).',
  },
  {
    type: 'chain_lightning',
    name: 'Chain Lightning',
    category: 'offense',
    summary: 'Strikes a target and arcs to multiple nearby enemy pieces in sequence.',
    bestTriggers: ['activated', 'on_capture'],
    keyOptions: ['power (bounce count)', 'range', 'canKillKing'],
    snippet: 'Activate to unleash chain lightning that bounces between up to 4 enemy pieces.',
  },
  {
    type: 'convert',
    name: 'Convert',
    category: 'offense',
    summary: 'Switches an enemy piece onto your team instead of capturing it.',
    bestTriggers: ['activated', 'on_capture'],
    keyOptions: ['range', 'cooldown', 'maxUses', 'tileColor'],
    snippet: 'Activate to convert an enemy piece within 2 squares to your side (1 use per game).',
  },
  {
    type: 'invisible',
    name: 'Invisible (Stealth)',
    category: 'defense',
    summary: 'Hides the piece from your opponent for N turns. You still see it faded with a turn timer, while they see an empty square.',
    bestTriggers: ['activated', 'on_move', 'on_capture', 'passive'],
    keyOptions: ['power (turns hidden, default 5)', 'cooldown', 'maxUses'],
    snippet: 'Activate to become invisible for 5 turns so your opponent cannot see it on the board.',
  },
  {
    type: 'shield',
    name: 'Shield',
    category: 'defense',
    summary: 'Adds hit-absorbing shield charges that block captures, blasts, and hazard tiles.',
    bestTriggers: ['passive', 'activated', 'on_move'],
    keyOptions: ['power (shield charges)', 'cooldown'],
    snippet: 'Starts with 2 passive shields, and can activate to gain +1 shield every 3 turns.',
  },
  {
    type: 'immortal',
    name: 'Immortal',
    category: 'defense',
    summary: 'Makes the piece completely immune to captures, blasts, and tile hazards.',
    bestTriggers: ['passive', 'activated'],
    keyOptions: ['cooldown', 'maxUses'],
    snippet: 'Activate to become permanently immortal so it cannot be captured or blasted.',
  },
  {
    type: 'aura_buff',
    name: 'Aura Buff',
    category: 'defense',
    summary: 'Grants protective shields and buffs to nearby friendly pieces inside a zone around you.',
    bestTriggers: ['activated', 'on_move'],
    keyOptions: ['size', 'power (shields granted)', 'tilePattern', 'tileColor'],
    snippet: 'Activate to shield all allies in a 3x3 aura and tint those squares golden for 4 turns.',
  },
  {
    type: 'freeze',
    name: 'Freeze',
    category: 'utility',
    summary: 'Locks pieces inside a chosen area so they cannot move or activate abilities for N turns.',
    bestTriggers: ['activated', 'on_death', 'on_move'],
    keyOptions: ['size', 'power (frozen turns)', 'range', 'affectsAllies', 'tileColor'],
    snippet: 'Activate to freeze a 3x3 area for 2 turns, turning those squares icy sky blue.',
  },
  {
    type: 'push_pull',
    name: 'Push / Pull',
    category: 'utility',
    summary: 'Knocks surrounding pieces outward (shockwave) or drags them inward (gravity vortex).',
    bestTriggers: ['activated', 'on_move'],
    keyOptions: ['pushMode (push / pull)', 'size', 'range', 'tileColor'],
    snippet: 'Activate to unleash a 5x5 shockwave that pushes nearby enemy pieces away.',
  },
  {
    type: 'teleport',
    name: 'Teleport',
    category: 'utility',
    summary: 'Instantly blinks the piece to another square anywhere within targeting range.',
    bestTriggers: ['activated'],
    keyOptions: ['range (8 = whole board)', 'cooldown', 'tileColor'],
    snippet: 'Activate to teleport to any empty square on the board, leaving a purple portal tile.',
  },
  {
    type: 'swap',
    name: 'Swap',
    category: 'utility',
    summary: 'Trades positions with another piece on the board instantly.',
    bestTriggers: ['activated'],
    keyOptions: ['range', 'affectsAllies', 'cooldown'],
    snippet: 'Activate to swap places with any friendly piece within 4 squares.',
  },
  {
    type: 'summon',
    name: 'Summon',
    category: 'utility',
    summary: 'Spawns a brand-new friendly piece (pawn, knight, bishop, rook, queen, or a clone of itself) on an empty square.',
    bestTriggers: ['activated', 'on_capture'],
    keyOptions: ['summonType (p / n / b / r / q / self)', 'range', 'maxUses'],
    snippet: 'Activate to summon a friendly knight on an empty square within 2 tiles (2-turn cooldown).',
  },
  {
    type: 'revive',
    name: 'Revive',
    category: 'utility',
    summary: 'Brings one of your captured pieces back onto an empty square.',
    bestTriggers: ['activated'],
    keyOptions: ['range', 'maxUses', 'cooldown'],
    snippet: 'Activate to revive a captured friendly piece onto an empty square nearby.',
  },
  {
    type: 'extra_turn',
    name: 'Extra Turn',
    category: 'utility',
    summary: 'Lets you move again immediately before your opponent gets a turn.',
    bestTriggers: ['on_capture', 'activated'],
    keyOptions: ['power (extra turns)', 'cooldown', 'maxUses'],
    snippet: 'Whenever it captures an enemy piece, gain 1 extra turn immediately.',
  },
  {
    type: 'win_on_reach',
    name: 'Win on Reach',
    category: 'utility',
    summary: 'Declares instant victory if this piece reaches the target rank (e.g. rank 8).',
    bestTriggers: ['passive', 'on_move'],
    keyOptions: ['targetRank (1–8)'],
    snippet: 'Wins the game instantly if this piece reaches the enemy back rank (rank 8).',
  },
  {
    type: 'paint_tiles',
    name: 'Paint Tiles',
    category: 'tiles',
    summary: 'Colors squares in custom shapes (square, cross, checker, ring, or line) and can turn them into deadly hazards.',
    bestTriggers: ['activated', 'on_move'],
    keyOptions: ['tileColor', 'tilePattern', 'size', 'tileDuration (0 = forever)', 'damageEnemiesOnTile'],
    snippet: 'Activate to paint a 3x3 cross of toxic lime-green Acid tiles that destroy enemies stepping on them for 5 turns.',
  },
];

const CATEGORY_TABS: Array<{ id: GuideCategory; label: string }> = [
  { id: 'all', label: 'All (18)' },
  { id: 'offense', label: 'Offense' },
  { id: 'defense', label: 'Stealth & Defense' },
  { id: 'utility', label: 'Control & Utility' },
  { id: 'tiles', label: 'Board & Tiles' },
];

const TRIGGER_SHORT_LABEL: Record<AbilityTrigger, string> = {
  activated: 'Active',
  passive: 'Passive',
  on_move: 'On Move',
  on_capture: 'On Capture',
  on_death: 'On Death',
};

export function PieceForgeGuide({
  onInsertSnippet,
  hasCompiledPiece = false,
  defaultOpen = true,
}: PieceForgeGuideProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [category, setCategory] = useState<GuideCategory>('all');
  const [query, setQuery] = useState('');

  const filteredAbilities = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ABILITY_DOCS.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.bestTriggers.some((tr) => tr.includes(q) || TRIGGER_SHORT_LABEL[tr].toLowerCase().includes(q)) ||
        item.keyOptions.some((op) => op.toLowerCase().includes(q))
      );
    });
  }, [category, query]);

  return (
    <section
      id="piece-forge-guide"
      className="bg-[#1B212A] border border-white/10 rounded-lg overflow-hidden"
    >
      {/* Collapsible Header */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full px-4 sm:px-6 py-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/[0.02] transition-colors min-h-[56px]"
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-md bg-[#D4A04B]/12 border border-[#D4A04B]/30 flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4 text-[#D4A04B]" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[#ECEAE4] leading-tight">
              Piece Forge Ability Guide
            </h2>
            <p className="text-xs text-[#9AA3B2] mt-0.5">
              Passive vs. Active triggers, all 18 ability types, stealth, tile painting, and quick prompt snippets.
            </p>
          </div>
        </div>
        <span className="shrink-0 flex items-center gap-1.5 text-xs font-medium text-[#D4A04B]">
          <span className="hidden sm:inline">{open ? 'Hide guide' : 'Show guide'}</span>
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {open && (
        <div className="px-4 sm:px-6 pb-6 pt-2 border-t border-white/10 space-y-8">
          {/* 1. Passive vs Active At-a-Glance */}
          <div className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#ECEAE4]">
                Passive vs. Active — What&apos;s the difference?
              </h3>
              <p className="text-xs text-[#9AA3B2] leading-relaxed max-w-3xl">
                Every ability has a <strong className="text-[#ECEAE4]">trigger</strong> that controls{' '}
                <em>when</em> it fires. Think of it like two buckets: <strong className="text-[#D4A04B]">Active</strong>{' '}
                abilities wait for you to press a button, while <strong className="text-emerald-300">Passive</strong>{' '}
                and event-triggered abilities fire automatically.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-4 rounded-md bg-[#13171D] border border-[#D4A04B]/30 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#D4A04B]">
                  <Zap className="w-3.5 h-3.5" />
                  Active (Manual Button)
                </div>
                <p className="text-xs text-[#CFD5DF] leading-relaxed">
                  You decide the exact moment. On your turn, tap the piece, click the ability button in the right
                  panel, and target a highlighted square (self-buffs like <strong>Invisible</strong>,{' '}
                  <strong>Shield</strong>, and <strong>Immortal</strong> cast immediately).
                </p>
                <p className="text-[11px] text-[#9AA3B2]">
                  Uses your turn · Supports cooldowns &amp; max uses per game.
                </p>
              </div>
              <div className="p-4 rounded-md bg-[#13171D] border border-emerald-400/25 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  Passive &amp; Event Triggers (Automatic)
                </div>
                <p className="text-xs text-[#CFD5DF] leading-relaxed">
                  No button needed. <strong>Passive</strong> starts active from move 1 (e.g. Immortal, Shield, opening
                  stealth). <strong>On Move</strong>, <strong>On Capture</strong>, and <strong>On Death</strong> fire
                  automatically when those events happen.
                </p>
                <p className="text-[11px] text-[#9AA3B2]">
                  Stacks on top of your normal chess moves · Combine as many as you want.
                </p>
              </div>
            </div>

            {/* All 5 Trigger Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {TRIGGERS.map((tr) => {
                const Icon = tr.icon;
                return (
                  <div
                    key={tr.id}
                    className="p-3 rounded-md bg-[#13171D] border border-white/8 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${tr.badgeColor}`}
                      >
                        <Icon className="w-3 h-3" />
                        {TRIGGER_SHORT_LABEL[tr.id]}
                      </span>
                      <span className="text-[10px] font-mono text-[#788394]">{tr.kind}</span>
                    </div>
                    <p className="text-[11px] font-medium text-[#ECEAE4] leading-snug">{tr.when}</p>
                    <p className="text-[11px] text-[#9AA3B2] leading-relaxed flex-1">{tr.howToUse}</p>
                    <p className="text-[10px] font-mono text-[#8893A5] pt-1 border-t border-white/6 leading-snug">
                      {tr.examplePhrase}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Searchable All 18 Ability Types */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#ECEAE4]">All 18 Engine Abilities</h3>
                <p className="text-xs text-[#9AA3B2]">
                  Tap <span className="text-[#D4A04B]">Add to prompt</span> on any card to drop a working example into{' '}
                  {hasCompiledPiece ? 'your stacker input above.' : 'Step 3 above.'}
                </p>
              </div>
              <div className="relative w-full sm:w-64 shrink-0">
                <Search className="w-3.5 h-3.5 text-[#788394] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search abilities (e.g. invisible)..."
                  aria-label="Search abilities"
                  className="w-full min-h-[40px] pl-8 pr-3 py-2 text-xs bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] placeholder:text-[#667085] focus:border-[#D4A04B] outline-none"
                />
              </div>
            </div>

            {/* Category filter strip (horizontally scrollable on small phones) */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-white/8">
              {CATEGORY_TABS.map((tab) => {
                const active = category === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategory(tab.id)}
                    className={`px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer min-h-[40px] ${
                      active
                        ? 'border-[#D4A04B] text-[#ECEAE4]'
                        : 'border-transparent text-[#9AA3B2] hover:text-[#ECEAE4]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {filteredAbilities.length === 0 ? (
              <p className="text-xs text-[#9AA3B2] py-6 text-center">
                No abilities matched &ldquo;{query}&rdquo;. Try searching for blast, stealth, freeze, or tiles.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredAbilities.map((ab) => (
                  <div
                    key={ab.type}
                    className="p-3.5 rounded-md bg-[#13171D] border border-white/8 hover:border-white/20 transition-colors flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-xs font-semibold text-[#ECEAE4]">{ab.name}</h4>
                        <span className="font-mono text-[10px] text-[#788394]">{ab.type}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onInsertSnippet(ab.snippet)}
                        className="shrink-0 min-h-[32px] px-2.5 py-1 rounded bg-[#1E2530] hover:bg-[#D4A04B] text-[#D4A04B] hover:text-[#13171D] border border-white/10 text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                        title="Insert example into prompt"
                      >
                        <Plus className="w-3 h-3" />
                        Add
                      </button>
                    </div>

                    <p className="text-[11px] text-[#CFD5DF] leading-relaxed flex-1">{ab.summary}</p>

                    <div className="space-y-1 pt-2 border-t border-white/6 text-[10px]">
                      <div className="text-[#9AA3B2]">
                        <span className="text-[#ECEAE4] font-medium">Best triggers:</span>{' '}
                        {ab.bestTriggers.map((tr) => TRIGGER_SHORT_LABEL[tr]).join(' · ')}
                      </div>
                      <div className="font-mono text-[#788394] leading-snug">
                        {ab.keyOptions.join(' · ')}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Movement, Limits & Tile Painting Quick Reference */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-white/10">
            <div className="p-4 rounded-md bg-[#13171D] border border-white/8 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#ECEAE4]">
                <Crosshair className="w-3.5 h-3.5 text-[#D4A04B]" />
                Movement &amp; Leaps
              </div>
              <ul className="text-[11px] text-[#9AA3B2] space-y-1.5 leading-relaxed">
                <li>
                  <strong className="text-[#CFD5DF]">Combine shapes:</strong> &ldquo;Moves like a queen + knight&rdquo;
                  merges multiple chess pieces.
                </li>
                <li>
                  <strong className="text-[#CFD5DF]">Jump &amp; Teleport:</strong> Say &ldquo;can jump blockers&rdquo;
                  or &ldquo;teleports to any empty square.&rdquo;
                </li>
                <li>
                  <strong className="text-[#CFD5DF]">Unusual leaps:</strong> Custom offsets like camel (3,1) or zebra
                  (3,2) work too.
                </li>
              </ul>
            </div>

            <div className="p-4 rounded-md bg-[#13171D] border border-white/8 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#ECEAE4]">
                <EyeOff className="w-3.5 h-3.5 text-purple-300" />
                Stealth, Limits &amp; Kings
              </div>
              <ul className="text-[11px] text-[#9AA3B2] space-y-1.5 leading-relaxed">
                <li>
                  <strong className="text-[#CFD5DF]">Stealth turns:</strong> Hidden pieces stay visible (faded + timer)
                  to you while hidden from opponents &amp; Stockfish POV.
                </li>
                <li>
                  <strong className="text-[#CFD5DF]">Cooldown &amp; uses:</strong> Use{' '}
                  <span className="font-mono text-[#CFD5DF]">0</span> for every turn / unlimited uses.
                </li>
                <li>
                  <strong className="text-[#CFD5DF]">Friendly fire &amp; kings:</strong> Explicitly state &ldquo;can
                  hit kings&rdquo; or &ldquo;spares allies.&rdquo;
                </li>
              </ul>
            </div>

            <div className="p-4 rounded-md bg-[#13171D] border border-white/8 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#ECEAE4]">
                <Paintbrush className="w-3.5 h-3.5 text-sky-300" />
                Colored Board Tiles
              </div>
              <ul className="text-[11px] text-[#9AA3B2] space-y-1.5 leading-relaxed">
                <li>
                  <strong className="text-[#CFD5DF]">Patterns:</strong> Square, cross, checkerboard, ring, or line.
                </li>
                <li>
                  <strong className="text-[#CFD5DF]">Duration:</strong> Name exact turns (e.g. 4 turns) or say
                  &ldquo;permanent / forever.&rdquo;
                </li>
                <li>
                  <strong className="text-[#CFD5DF]">Hazards:</strong> Add &ldquo;destroys enemies stepping on
                  it&rdquo; for lava, acid, or minefields.
                </li>
              </ul>
            </div>
          </div>

          {/* 4. Crisp Prompt Tip */}
          <div className="p-4 rounded-md bg-[#13171D] border border-[#D4A04B]/25 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300">
                <Flame className="w-3 h-3" /> Vague prompt
              </span>
              <p className="text-[#9AA3B2] italic">&ldquo;Make a strong shadow guy with cool powers.&rdquo;</p>
            </div>
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                <Sparkles className="w-3 h-3" /> Crisp prompt (exact AI output)
              </span>
              <p className="text-[#CFD5DF]">
                &ldquo;Moves like a knight + bishop. Starts with 1 passive shield. Activate to become invisible for 5
                turns (2-turn cooldown). On capture, gain an extra turn.&rdquo;
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
