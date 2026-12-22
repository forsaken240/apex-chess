import type { StockfishEval } from '../shared/types';

export interface StockfishMoveResult {
  uci: string;
  eval: StockfishEval | null;
}

/**
 * Browser Web Worker wrapper around Stockfish 19 (single-threaded lite WASM).
 * Works cleanly inside iframes with zero COOP/COEP headers required.
 */
export class StockfishClient {
  private worker: Worker | null = null;
  private ready = false;
  private initFailed = false;
  private pendingReadyResolvers: Array<() => void> = [];
  private activeSearchResolve: ((res: StockfishMoveResult) => void) | null = null;
  private activeEval: StockfishEval | null = null;
  private activeSideToMove: 'w' | 'b' = 'w';
  private searchTimer: number | null = null;
  private evalListener: ((ev: StockfishEval) => void) | null = null;

  public onEval(cb: ((ev: StockfishEval) => void) | null): void {
    this.evalListener = cb;
  }

  public isAvailable(): boolean {
    return !this.initFailed;
  }

  public async ensureReady(): Promise<boolean> {
    if (this.initFailed) return false;
    if (this.ready && this.worker) return true;

    try {
      const worker = new Worker('/stockfish/stockfish-19-lite-single.js');
      this.worker = worker;

      worker.onmessage = (event: MessageEvent<string>) => {
        const line = typeof event.data === 'string' ? event.data : '';
        if (!line) return;

        if (line === 'uciok') {
          worker.postMessage('isready');
          return;
        }
        if (line === 'readyok') {
          this.ready = true;
          const resolvers = this.pendingReadyResolvers.splice(0);
          resolvers.forEach((fn) => fn());
          return;
        }

        // Parse live evaluation info (UCI reports scores from the side-to-move perspective)
        if (line.startsWith('info ') && line.includes(' score ')) {
          const mateMatch = line.match(/score mate (-?\d+)/);
          const cpMatch = line.match(/score cp (-?\d+)/);
          const sign = this.activeSideToMove === 'b' ? -1 : 1;
          if (mateMatch) {
            this.activeEval = { type: 'mate', value: parseInt(mateMatch[1], 10) * sign };
            this.evalListener?.(this.activeEval);
          } else if (cpMatch) {
            this.activeEval = { type: 'cp', value: parseInt(cpMatch[1], 10) * sign };
            this.evalListener?.(this.activeEval);
          }
        }

        if (line.startsWith('bestmove ')) {
          const parts = line.split(' ');
          const uci = parts[1];
          if (this.searchTimer !== null) {
            window.clearTimeout(this.searchTimer);
            this.searchTimer = null;
          }
          const resolve = this.activeSearchResolve;
          this.activeSearchResolve = null;
          if (resolve) {
            resolve({
              uci: uci && uci !== '(none)' ? uci : '',
              eval: this.activeEval,
            });
          }
        }
      };

      worker.onerror = () => {
        this.initFailed = true;
        this.ready = false;
        const resolvers = this.pendingReadyResolvers.splice(0);
        resolvers.forEach((fn) => fn());
        if (this.activeSearchResolve) {
          this.activeSearchResolve({ uci: '', eval: null });
          this.activeSearchResolve = null;
        }
      };

      const ok = await new Promise<boolean>((resolve) => {
        const timeout = window.setTimeout(() => {
          if (!this.ready) {
            this.initFailed = true;
            resolve(false);
          }
        }, 6000);
        this.pendingReadyResolvers.push(() => {
          window.clearTimeout(timeout);
          resolve(this.ready);
        });
        worker.postMessage('uci');
      });

      return ok;
    } catch {
      this.initFailed = true;
      return false;
    }
  }

  public async findBestMove(
    fen: string,
    options: { skillLevel: number; isChess960?: boolean; movetimeMs?: number },
  ): Promise<StockfishMoveResult | null> {
    const ok = await this.ensureReady();
    if (!ok || !this.worker) return null;

    // Cancel any previous search
    if (this.activeSearchResolve) {
      this.worker.postMessage('stop');
      this.activeSearchResolve({ uci: '', eval: null });
      this.activeSearchResolve = null;
    }

    const clampedSkill = Math.max(0, Math.min(20, Math.round(options.skillLevel)));
    const movetime =
      options.movetimeMs ??
      (clampedSkill <= 4 ? 220 : clampedSkill <= 10 ? 450 : clampedSkill <= 15 ? 750 : 1100);

    this.activeEval = null;
    this.activeSideToMove = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    this.worker.postMessage(`setoption name Skill Level value ${clampedSkill}`);
    this.worker.postMessage(`setoption name UCI_Chess960 value ${options.isChess960 ? 'true' : 'false'}`);
    this.worker.postMessage(`position fen ${fen}`);

    return new Promise<StockfishMoveResult>((resolve) => {
      this.activeSearchResolve = resolve;
      this.searchTimer = window.setTimeout(() => {
        if (this.worker && this.activeSearchResolve) {
          this.worker.postMessage('stop');
        }
      }, movetime + 1800);
      this.worker?.postMessage(`go movetime ${movetime}`);
    });
  }

  public stop(): void {
    if (this.worker) {
      this.worker.postMessage('stop');
    }
  }

  public destroy(): void {
    if (this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.ready = false;
  }
}
