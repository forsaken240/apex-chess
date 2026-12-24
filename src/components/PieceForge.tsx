import { useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  ImagePlus,
  Loader2,
  Plus,
  RotateCcw,
  Share2,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import type { CustomAbility, CustomPieceDef } from '../shared/types';
import { STARTER_CUSTOM_PIECES } from '../shared/starterPieces';
import { CustomPieceAvatar } from './ChessPieces';
import { PieceForgeGuide } from './PieceForgeGuide';
import { useI18n } from '../lib/i18n';
import {
  IMAGE_FILE_ACCEPT,
  isLikelyImageFile,
  resizeSquarePieceArt,
} from '../lib/imageUpload';

interface PieceForgeProps {
  pieces: CustomPieceDef[];
  isSignedIn?: boolean;
  onSavePiece: (piece: CustomPieceDef) => void;
  onDeletePiece: (id: string) => void;
  onImportPieces: (imported: CustomPieceDef[]) => void;
  onPlayCustomNow: (pieceId?: string) => void;
  onShareToWorkshop?: (piece: CustomPieceDef) => void;
}

const EXAMPLE_PROMPTS = [
  'Ghost Assassin: Moves like a knight + bishop. Activate to become invisible for 5 turns so your opponent cannot see it on the board, and strikes silently from stealth.',
  'Nuke: Kills every piece in a 9x9 square including kings when activated or captured, leaving glowing red Fallout squares for 4 turns. Can jump and teleport to any empty square.',
  'Plague Alchemist: Moves like a bishop + knight. Paints a 3x3 cross of toxic lime-green Acid tiles that destroy enemy pieces stepping on them for 5 turns, and throws a global strike.',
  'Frost Monarch: Freezes a 5x5 zone for 2 turns turning the squares icy sky blue, shields adjacent allies on golden blessed squares, and leaves a permanent frost trail when moving.',
];

async function parseJsonResponse(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    if (res.status === 404) {
      throw new Error('AI piece endpoint (/api/pieces/compile) was not found on this host.');
    }
    throw new Error(`Server returned an unexpected response (HTTP ${res.status}).`);
  }
}

export function PieceForge({
  pieces,
  isSignedIn = false,
  onSavePiece,
  onDeletePiece,
  onImportPieces,
  onPlayCustomNow,
  onShareToWorkshop,
}: PieceForgeProps) {
  const { t } = useI18n();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [abilityPrompt, setAbilityPrompt] = useState('');
  const [compiledPiece, setCompiledPiece] = useState<CustomPieceDef | null>(null);
  const [appendPrompt, setAppendPrompt] = useState('');
  const [isCompiling, setIsCompiling] = useState(false);
  const [isAppending, setIsAppending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const importInputRef = useRef<HTMLInputElement>(null);

  const handleInsertSnippet = (snippet: string) => {
    if (compiledPiece) {
      setAppendPrompt((prev) => (prev.trim() ? `${prev.trim()} ${snippet}` : snippet));
      setStatusMsg('Added snippet to the stacker box — tap Add to attach it to your piece.');
      document.getElementById('piece-forge-append')?.focus();
    } else {
      setAbilityPrompt((prev) => (prev.trim() ? `${prev.trim()} ${snippet}` : snippet));
      setStatusMsg('Added snippet to Step 3 — customize or tap Generate Piece with AI.');
      const el = document.getElementById('piece-abilities');
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus();
    }
  };

  const resetDraft = () => {
    setEditingId(null);
    setName('');
    setImageUrl('');
    setAbilityPrompt('');
    setCompiledPiece(null);
    setAppendPrompt('');
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleLoadForEdit = (piece: CustomPieceDef) => {
    setEditingId(piece.id);
    setName(piece.name);
    setImageUrl(piece.imageUrl);
    setAbilityPrompt(piece.promptHistory?.[0] ?? piece.summary);
    setCompiledPiece({ ...piece, abilities: piece.abilities.map((a) => ({ ...a })) });
    setAppendPrompt('');
    setErrorMsg(null);
    setStatusMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!isLikelyImageFile(file)) {
      setErrorMsg('Please upload a PNG, JPG, WebP, HEIC, or GIF image.');
      return;
    }
    try {
      const dataUrl = await resizeSquarePieceArt(file, 200);
      setImageUrl(dataUrl);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image upload failed. Try a JPG or PNG photo.');
    }
  };

  const handleCompile = async () => {
    if (!name.trim()) {
      setErrorMsg('Step 1: Enter a name for your piece first.');
      return;
    }
    if (!abilityPrompt.trim()) {
      setErrorMsg('Step 3: Describe your piece’s abilities for the AI.');
      return;
    }
    setIsCompiling(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const controller = new AbortController();
    const abortTimer = window.setTimeout(() => controller.abort(), 50_000);
    try {
      const res = await fetch('/api/pieces/compile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          name: name.trim(),
          prompt: abilityPrompt.trim(),
          imageDataUrl: imageUrl.startsWith('data:image/') ? imageUrl : undefined,
          mode: 'create',
        }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Could not compile abilities.',
        );
      }

      const created: CustomPieceDef = {
        id: editingId ?? `custom-${Date.now().toString(36)}`,
        name: name.trim(),
        symbol:
          typeof data.symbol === 'string' && data.symbol
            ? data.symbol
            : name.trim().slice(0, 2).toUpperCase(),
        imageUrl: imageUrl || STARTER_CUSTOM_PIECES[0].imageUrl,
        summary: typeof data.summary === 'string' ? data.summary : '',
        materialValue: typeof data.materialValue === 'number' ? data.materialValue : 15,
        movement: data.movement as CustomPieceDef['movement'],
        abilities: Array.isArray(data.abilities)
          ? (data.abilities as CustomAbility[])
          : [],
        promptHistory: [abilityPrompt.trim()],
        createdAt: Date.now(),
      };
      setCompiledPiece(created);
      onSavePiece(created);
      setEditingId(created.id);
      setStatusMsg(`Saved "${created.name}" with ${created.abilities.length} executable ability(s). Add more anytime below.`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('AI piece generation timed out after 50 seconds. Please try again.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'AI compilation failed.');
      }
    } finally {
      window.clearTimeout(abortTimer);
      setIsCompiling(false);
    }
  };

  const handleAppendAbility = async () => {
    if (!compiledPiece || !appendPrompt.trim()) return;
    setIsAppending(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const controller = new AbortController();
    const abortTimer = window.setTimeout(() => controller.abort(), 50_000);
    try {
      const res = await fetch('/api/pieces/compile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          name: compiledPiece.name,
          prompt: appendPrompt.trim(),
          imageDataUrl: imageUrl.startsWith('data:image/') ? imageUrl : undefined,
          mode: 'append',
          existingPiece: compiledPiece,
        }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Could not add ability.',
        );
      }
      const newAbilities: CustomAbility[] = Array.isArray(data.abilities)
        ? (data.abilities as CustomAbility[])
        : [];
      const updated: CustomPieceDef = {
        ...compiledPiece,
        name: name.trim() || compiledPiece.name,
        imageUrl: imageUrl || compiledPiece.imageUrl,
        movement: (data.movement as CustomPieceDef['movement']) ?? compiledPiece.movement,
        materialValue: Math.max(
          compiledPiece.materialValue,
          typeof data.materialValue === 'number' ? data.materialValue : 0,
        ),
        abilities: [...compiledPiece.abilities, ...newAbilities],
        promptHistory: [...(compiledPiece.promptHistory ?? []), appendPrompt.trim()],
      };
      setCompiledPiece(updated);
      onSavePiece(updated);
      setAppendPrompt('');
      setStatusMsg(`Added ${newAbilities.length} new ability(s). Total: ${updated.abilities.length} (no cap!).`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('Adding ability timed out after 50 seconds. Please try again.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to add ability.');
      }
    } finally {
      window.clearTimeout(abortTimer);
      setIsAppending(false);
    }
  };

  const handleRemoveAbility = (abilityId: string) => {
    if (!compiledPiece) return;
    const updated: CustomPieceDef = {
      ...compiledPiece,
      abilities: compiledPiece.abilities.filter((a) => a.id !== abilityId),
    };
    setCompiledPiece(updated);
    onSavePiece(updated);
  };

  const handleExportJson = () => {
    const customOnly = pieces.filter((p) => !p.isStarter);
    const data = JSON.stringify(customOnly.length > 0 ? customOnly : pieces, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'apex-chess-custom-pieces.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const valid = list.filter((x): x is CustomPieceDef => Boolean(x?.id && x?.name && x?.movement && Array.isArray(x?.abilities)));
      if (valid.length === 0) throw new Error('No valid custom pieces found in JSON file.');
      onImportPieces(valid);
      setStatusMsg(`Imported ${valid.length} custom piece(s).`);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid JSON file.');
    }
  };

  const previewDef: CustomPieceDef = compiledPiece ?? {
    id: 'preview',
    name: name || 'Untitled Piece',
    symbol: (name.trim().slice(0, 2) || '??').toUpperCase(),
    imageUrl,
    summary: '',
    materialValue: 15,
    movement: { archetypes: ['queen'], maxRange: 8, canJump: false, canTeleportEmpty: false, canTeleportCapture: false },
    abilities: [],
    createdAt: Date.now(),
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-8 sm:space-y-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 sm:gap-6 pb-5 sm:pb-6 border-b border-white/10">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-[#D4A04B]">{t('forge.eyebrow')}</p>
          <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-semibold tracking-tight text-[#ECEAE4] [text-wrap:balance]">
            {t('forge.title')}
          </h1>
          <p className="text-xs sm:text-sm text-[#9AA3B2] leading-relaxed">{t('forge.desc')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              document.getElementById('piece-forge-guide')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="flex-1 sm:flex-initial justify-center px-3.5 py-2.5 min-h-[40px] text-xs font-medium text-[#ECEAE4] bg-[#1E2530] hover:bg-[#27303E] border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#D4A04B]" />
            Ability Guide
          </button>
          <button
            onClick={resetDraft}
            className="flex-1 sm:flex-initial justify-center px-4 py-2.5 min-h-[40px] text-xs font-medium text-[#ECEAE4] bg-[#1E2530] hover:bg-[#27303E] border border-white/10 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('forge.newPiece')}
          </button>
          <button
            onClick={() => onPlayCustomNow(compiledPiece?.id)}
            className="w-full sm:w-auto justify-center px-4 py-2.5 min-h-[40px] text-xs font-semibold text-[#13171D] bg-[#D4A04B] hover:bg-[#E0AF5D] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('forge.playCustom')}
          </button>
        </div>
      </div>

      {/* Builder Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
        {/* Left: 3-Step Input Form */}
        <div className="lg:col-span-7 bg-[#1B212A] border border-white/10 rounded-lg p-4 sm:p-6 space-y-5 sm:space-y-6">
          {/* Step 1: Name */}
          <div className="space-y-2">
            <label htmlFor="piece-name" className="block text-sm font-semibold text-[#ECEAE4]">
              01. Piece name
            </label>
            <input
              id="piece-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Nuke, Void Empress, Railgun Knight"
              maxLength={40}
              className="w-full px-3.5 py-2.5 text-sm bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] placeholder:text-[#667085] focus:border-[#D4A04B] outline-none"
            />
          </div>

          {/* Step 2: Upload Picture */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-[#ECEAE4]">
              02. Upload piece artwork
            </label>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                void handleFile(e.dataTransfer.files?.[0]);
              }}
              className={`relative flex items-center gap-4 p-4 rounded-md border border-dashed cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[#D4A04B] focus-within:border-[#D4A04B] ${
                isDraggingFile
                  ? 'border-[#D4A04B] bg-[#D4A04B]/10'
                  : 'border-white/15 bg-[#13171D] hover:border-white/30'
              }`}
            >
              <div className="w-16 h-16 shrink-0">
                <CustomPieceAvatar def={previewDef} color="w" sizeClass="w-16 h-16" />
              </div>
              <div className="space-y-1 min-w-0">
                <p className="text-sm font-medium text-[#ECEAE4] flex items-center gap-1.5">
                  <ImagePlus className="w-4 h-4 text-[#D4A04B]" />
                  {imageUrl ? 'Replace uploaded picture' : 'Tap to choose or drop an image'}
                </p>
                <p className="text-xs text-[#9AA3B2]">
                  PNG, JPG, WebP, HEIC, or GIF from Photos. Automatically scaled down to fit the piece frame without cropping and synced into online Custom matches.
                </p>
              </div>
              <input
                type="file"
                accept={IMAGE_FILE_ACCEPT}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleFile(file);
                }}
              />
            </label>
            {/* Quick art buttons from our generated emblems */}
            <div className="flex items-center gap-2 pt-1 flex-wrap">
              <span className="text-xs text-[#9AA3B2]">Or pick starter art:</span>
              {STARTER_CUSTOM_PIECES.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setImageUrl(sp.imageUrl)}
                  className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer whitespace-nowrap ${
                    imageUrl === sp.imageUrl
                      ? 'border-[#D4A04B] bg-[#D4A04B]/15 text-[#ECEAE4]'
                      : 'border-white/10 text-[#9AA3B2] hover:text-[#ECEAE4]'
                  }`}
                >
                  {sp.name}
                </button>
              ))}
            </div>
          </div>

          {/* Step 3: Describe Abilities */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="piece-abilities" className="block text-sm font-semibold text-[#ECEAE4]">
                03. Describe abilities for the AI (no cap, overpowered allowed)
              </label>
              <span
                className={`text-[11px] font-mono tabular-nums shrink-0 ${
                  abilityPrompt.length >= 3600 ? 'text-[#D4A04B]' : 'text-[#788394]'
                }`}
              >
                {abilityPrompt.length}/4000
              </span>
            </div>
            <textarea
              id="piece-abilities"
              rows={4}
              maxLength={4000}
              value={abilityPrompt}
              onChange={(e) => setAbilityPrompt(e.target.value)}
              placeholder="Example: Kills every piece in a 9x9 square and stains the squares red for 4 turns. Or paints a 5x5 purple checkerboard of deadly lava tiles."
              className="w-full px-3.5 py-2.5 text-sm bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] placeholder:text-[#667085] focus:border-[#D4A04B] outline-none resize-y"
            />
            {compiledPiece?.promptHistory && compiledPiece.promptHistory.length > 1 && (
              <p className="text-[11px] text-[#9AA3B2]">
                + {compiledPiece.promptHistory.length - 1} stacked ability prompt(s) also saved on this piece.
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              {EXAMPLE_PROMPTS.map((ex, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    const label = ex.split(':')[0];
                    if (!name.trim()) setName(label);
                    setAbilityPrompt(ex);
                  }}
                  className="text-left text-xs text-[#9AA3B2] hover:text-[#D4A04B] transition-colors cursor-pointer"
                >
                  Try: {ex.split(':')[0]}
                  {i < EXAMPLE_PROMPTS.length - 1 ? ' ·' : ''}
                </button>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-md bg-red-500/12 border border-red-500/35 text-xs text-red-200">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="p-3 rounded-md bg-emerald-500/12 border border-emerald-500/35 text-xs text-emerald-200">
              {statusMsg}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleCompile()}
            disabled={isCompiling}
            className="w-full py-3 px-4 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] disabled:opacity-60 text-[#13171D] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {isCompiling ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Generating abilities with AI...
              </>
            ) : (
              <>
                <Wand2 className="w-4 h-4" />
                {compiledPiece ? 'Recompile Piece with AI' : 'Generate Piece with AI'}
              </>
            )}
          </button>
        </div>

        {/* Right: Live Compiled Blueprint + Unlimited Ability Stacker */}
        <div className="lg:col-span-5 bg-[#1B212A] border border-white/10 rounded-lg p-4 sm:p-6 space-y-5">
          <div className="flex items-center gap-4 pb-4 border-b border-white/10">
            <div className="flex items-center gap-2 shrink-0">
              <CustomPieceAvatar def={previewDef} color="w" sizeClass="w-16 h-16" />
              <CustomPieceAvatar def={previewDef} color="b" sizeClass="w-12 h-12" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-xl font-semibold text-[#ECEAE4] truncate">
                {compiledPiece ? compiledPiece.name : name || 'Live Piece Preview'}
              </h2>
              <p className="text-xs text-[#9AA3B2] mt-0.5 tabular-nums">
                {compiledPiece
                  ? `Value ${compiledPiece.materialValue} · ${compiledPiece.abilities.length} abilities · Symbol ${compiledPiece.symbol}`
                  : 'White & Black rims preview'}
              </p>
            </div>
          </div>

          {compiledPiece ? (
            <div className="space-y-4">
              <p className="text-xs text-[#CFD5DF] leading-relaxed">{compiledPiece.summary}</p>

              {/* Movement summary */}
              <div className="py-2.5 border-y border-white/8 text-xs text-[#9AA3B2] space-y-1">
                <div>
                  <span className="text-[#ECEAE4] font-medium">Movement:</span>{' '}
                  {compiledPiece.movement.archetypes.join(' + ')} (range {compiledPiece.movement.maxRange})
                </div>
                <div className="flex flex-wrap gap-x-2">
                  {compiledPiece.movement.canJump && <span>Can jump blockers</span>}
                  {compiledPiece.movement.canTeleportEmpty && <span>· Teleport empty</span>}
                  {compiledPiece.movement.canTeleportCapture && <span>· Teleport capture</span>}
                  {compiledPiece.movement.ignoreCheck && <span>· Ignores pins</span>}
                </div>
              </div>

              {/* Abilities list (UNLIMITED) */}
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                <p className="text-xs font-medium text-[#9AA3B2]">
                  Compiled abilities ({compiledPiece.abilities.length})
                </p>
                {compiledPiece.abilities.length === 0 ? (
                  <p className="text-xs text-[#667085]">No special abilities yet. Add one below!</p>
                ) : (
                  compiledPiece.abilities.map((ab) => (
                    <div
                      key={ab.id}
                      className="p-3 rounded-md bg-[#13171D] border border-white/8 flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#ECEAE4]">
                          <span
                            className="inline-block w-2 h-2 rounded-sm shrink-0"
                            style={{ backgroundColor: ab.vfxColor || '#D4A04B' }}
                          />
                          <span className="truncate">{ab.name}</span>
                        </div>
                        <p className="text-[11px] text-[#9AA3B2] leading-snug">{ab.description}</p>
                        <p className="text-[10px] font-mono text-[#6E7887] tabular-nums">
                          {ab.trigger.replace('_', ' ')} · {ab.type.replace(/_/g, ' ')}
                          {ab.size ? ` · ${ab.size}x${ab.size}` : ''}
                          {ab.tilePattern && ab.tilePattern !== 'square' ? ` · ${ab.tilePattern}` : ''}
                          {ab.power ? ` · x${ab.power}` : ''}
                          {ab.maxUses ? ` · ${ab.maxUses} use(s)` : ' · unlimited uses'}
                          {ab.canKillKing ? ' · kills king' : ''}
                        </p>
                        {ab.tileColor && (
                          <p className="text-[10px] text-[#CFD5DF] flex items-center gap-1.5 pt-0.5">
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-[2px] border border-white/25 shrink-0"
                              style={{ backgroundColor: ab.tileColor }}
                            />
                            <span>
                              Colors board {ab.tileLabel ? `“${ab.tileLabel}” ` : ''}
                              ({ab.tileDuration === 0 ? 'permanent' : `${ab.tileDuration ?? 3}t`})
                              {ab.damageEnemiesOnTile ? ' · hazard KO' : ''}
                            </span>
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveAbility(ab.id)}
                        className="p-1 text-[#667085] hover:text-red-400 transition-colors cursor-pointer shrink-0"
                        title="Remove ability"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Stack unlimited more abilities */}
              <div className="pt-3 border-t border-white/10 space-y-2">
                <label className="block text-xs font-semibold text-[#ECEAE4]">
                  Add another ability (no cap)
                </label>
                <div className="flex gap-2">
                  <input
                    id="piece-forge-append"
                    type="text"
                    maxLength={4000}
                    value={appendPrompt}
                    onChange={(e) => setAppendPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleAppendAbility();
                    }}
                    placeholder="e.g. Also freeze a 5x5 area when moving"
                    className="flex-1 min-w-0 px-3 py-2 text-xs bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] placeholder:text-[#667085] focus:border-[#D4A04B] outline-none"
                  />
                  <button
                    type="button"
                    disabled={isAppending || !appendPrompt.trim()}
                    onClick={() => void handleAppendAbility()}
                    className="px-3 py-2 rounded-md bg-[#252E3B] hover:bg-[#313D4E] disabled:opacity-50 text-xs font-medium text-[#ECEAE4] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isAppending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    Add
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-[#9AA3B2]">Your AI-compiled piece rules will appear here.</p>
              <p className="text-xs text-[#667085]">
                Once generated, you can keep stacking unlimited additional abilities onto the same piece.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Piece Forge Ability Guide (Passive vs Active, all 18 abilities, snippets) */}
      <PieceForgeGuide
        onInsertSnippet={handleInsertSnippet}
        hasCompiledPiece={Boolean(compiledPiece)}
        defaultOpen
      />

      {/* Saved Custom Pieces Library */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
              Your piece library ({pieces.length})
            </h2>
            <p className="text-xs text-[#9AA3B2]">
              {isSignedIn
                ? 'Synced to your Google account and shared automatically in online Custom Mode matches.'
                : 'Saved locally in this browser. Sign in under Account to back up your pieces to the cloud.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-medium text-[#ECEAE4] bg-[#1E2530] hover:bg-[#27303E] border border-white/10 rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="px-3 py-1.5 text-xs font-medium text-[#ECEAE4] bg-[#1E2530] hover:bg-[#27303E] border border-white/10 rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => void handleImportJson(e.target.files?.[0])}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pieces.map((p) => (
            <div
              key={p.id}
              className="bg-[#1B212A] border border-white/10 rounded-lg p-4 flex flex-col justify-between gap-4 hover:border-white/25 transition-colors"
            >
              <div className="flex items-start gap-3.5">
                <CustomPieceAvatar def={p} color="w" sizeClass="w-14 h-14 shrink-0" />
                <div className="min-w-0 space-y-1">
                  <h3 className="font-semibold text-base text-[#ECEAE4] truncate">{p.name}</h3>
                  <p className="text-xs text-[#9AA3B2] tabular-nums">
                    {p.abilities.length} abilities · Value {p.materialValue}
                    {p.isStarter ? ' · Starter' : ''}
                  </p>
                  <p className="text-xs text-[#CFD5DF]/80 line-clamp-2 leading-relaxed">{p.summary}</p>
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-white/8 text-xs">
                <button
                  type="button"
                  onClick={() => handleLoadForEdit(p)}
                  className="font-medium text-[#D4A04B] hover:text-[#E5B869] cursor-pointer"
                >
                  Edit / Add Abilities
                </button>
                <div className="flex items-center gap-3">
                  {onShareToWorkshop && (
                    <button
                      type="button"
                      onClick={() => onShareToWorkshop(p)}
                      className="font-medium text-[#9AA3B2] hover:text-[#ECEAE4] flex items-center gap-1 cursor-pointer"
                      title="Share to Workshop"
                    >
                      <Share2 className="w-3 h-3" />
                      Share
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onPlayCustomNow(p.id)}
                    className="font-medium text-[#ECEAE4] hover:text-[#D4A04B] cursor-pointer"
                  >
                    Deploy
                  </button>
                  {!p.isStarter && (
                    <button
                      type="button"
                      onClick={() => onDeletePiece(p.id)}
                      className="text-[#667085] hover:text-red-400 cursor-pointer"
                      title="Delete piece"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
