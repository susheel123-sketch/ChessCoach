import { Chess } from 'chess.js';
import type { EngineEval, EngineSearchResult } from '../types/chess';

interface QueuedSearch {
  fen: string;
  depth: number;
  skillLevel: number;
  resolve: (res: EngineSearchResult) => void;
  reject: (err: Error) => void;
}

/**
 * Single-threaded browser Stockfish 19 WASM worker wrapper with serialized UCI command queue.
 */
export class StockfishEngine {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private queue: QueuedSearch[] = [];
  private activeJob: QueuedSearch | null = null;
  private latestInfo: {
    depth: number;
    cp: number | null;
    mate: number | null;
    pvUci: string[];
  } = { depth: 0, cp: 0, mate: null, pvUci: [] };
  private disposed = false;
  private currentSkillLevel = 20;

  private ensureWorker(): Promise<void> {
    if (this.disposed) {
      return Promise.reject(new Error('Stockfish engine was disposed'));
    }
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = new Worker('/stockfish/stockfish-19-lite-single.js');
        this.worker = worker;

        let uciOk = false;
        const onInitMessage = (ev: MessageEvent<string>) => {
          const line = String(ev.data ?? '').trim();
          if (line === 'uciok' && !uciOk) {
            uciOk = true;
            worker.postMessage('setoption name Hash value 16');
            worker.postMessage('isready');
          } else if (line === 'readyok') {
            worker.removeEventListener('message', onInitMessage);
            worker.addEventListener('message', this.handleMessage);
            resolve();
          }
        };

        worker.addEventListener('message', onInitMessage);
        worker.addEventListener('error', (e) => {
          const msg = e.message || 'Failed to load Stockfish Web Worker';
          reject(new Error(msg));
          this.failActiveAndReset(new Error(msg));
        });

        worker.postMessage('uci');
      } catch (err) {
        this.readyPromise = null;
    this.currentSkillLevel = 20;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });

    return this.readyPromise;
  }

  private handleMessage = (ev: MessageEvent<string>) => {
    const line = String(ev.data ?? '').trim();
    if (!this.activeJob) return;

    if (line.startsWith('info ')) {
      this.parseInfoLine(line);
      return;
    }

    if (line.startsWith('bestmove ')) {
      const parts = line.split(/\s+/);
      const rawBest = parts[1] ?? '';
      const bestMoveUci = rawBest === '(none)' ? '' : rawBest;
      const job = this.activeJob;
      this.activeJob = null;

      // Convert Stockfish score (side-to-move POV) -> White POV
      const turn = this.getTurnFromFen(job.fen);
      const sign = turn === 'w' ? 1 : -1;

      const evalWhite: EngineEval =
        this.latestInfo.mate !== null
          ? { cp: null, mate: this.latestInfo.mate * sign }
          : {
              cp: (this.latestInfo.cp ?? 0) * sign,
              mate: null,
            };

      job.resolve({
        eval: evalWhite,
        bestMoveUci,
        pvUci: this.latestInfo.pvUci.length > 0 ? this.latestInfo.pvUci : bestMoveUci ? [bestMoveUci] : [],
        depth: this.latestInfo.depth || job.depth,
      });

      this.pumpQueue();
    }
  };

  private parseInfoLine(line: string) {
    // Ignore upperbound/lowerbound aspiration lines if we already have an exact score at same depth
    const isBound = line.includes(' upperbound') || line.includes(' lowerbound');
    const depthMatch = /\bdepth (\d+)\b/.exec(line);
    const depth = depthMatch ? Number(depthMatch[1]) : 0;

    if (isBound && depth <= this.latestInfo.depth) {
      return;
    }

    const mateMatch = /\bscore mate (-?\d+)\b/.exec(line);
    const cpMatch = /\bscore cp (-?\d+)\b/.exec(line);
    if (!mateMatch && !cpMatch) return;

    const pvIndex = line.indexOf(' pv ');
    const pvUci =
      pvIndex !== -1
        ? line
            .slice(pvIndex + 4)
            .trim()
            .split(/\s+/)
            .filter(Boolean)
        : [];

    if (depth >= this.latestInfo.depth) {
      this.latestInfo = {
        depth,
        cp: cpMatch ? Number(cpMatch[1]) : null,
        mate: mateMatch ? Number(mateMatch[1]) : null,
        pvUci: pvUci.length > 0 ? pvUci : this.latestInfo.pvUci,
      };
    }
  }

  private getTurnFromFen(fen: string): 'w' | 'b' {
    const parts = fen.split(' ');
    return parts[1] === 'b' ? 'b' : 'w';
  }

  private pumpQueue() {
    if (this.activeJob || this.queue.length === 0 || !this.worker) return;
    const next = this.queue.shift()!;

    // Fast-path terminal positions (checkmate or stalemate) without invoking search
    try {
      const chess = new Chess(next.fen);
      if (chess.isGameOver()) {
        const turn = chess.turn();
        let evalWhite: EngineEval;
        if (chess.isCheckmate()) {
          // Side to move is checkmated -> mate: 0 from their POV
          evalWhite = { cp: null, mate: turn === 'w' ? -1 : 1 };
        } else {
          evalWhite = { cp: 0, mate: null };
        }
        next.resolve({
          eval: evalWhite,
          bestMoveUci: '',
          pvUci: [],
          depth: next.depth,
        });
        this.pumpQueue();
        return;
      }
    } catch {
      // Fall through to engine
    }

    this.activeJob = next;
    this.latestInfo = { depth: 0, cp: 0, mate: null, pvUci: [] };
    if (next.skillLevel !== this.currentSkillLevel) {
      this.currentSkillLevel = next.skillLevel;
      this.worker.postMessage(`setoption name Skill Level value ${next.skillLevel}`);
    }
    this.worker.postMessage(`position fen ${next.fen}`);
    this.worker.postMessage(`go depth ${next.depth}`);
  }

  async newGame(): Promise<void> {
    await this.ensureWorker();
    if (this.worker && !this.activeJob) {
      this.worker.postMessage('ucinewgame');
    }
  }

  async evaluate(
    fen: string,
    depth = 11,
    options?: { skillLevel?: number }
  ): Promise<EngineSearchResult> {
    await this.ensureWorker();
    const skillLevel = Math.max(0, Math.min(20, options?.skillLevel ?? 20));
    return new Promise<EngineSearchResult>((resolve, reject) => {
      this.queue.push({ fen, depth, skillLevel, resolve, reject });
      this.pumpQueue();
    });
  }

  /**
   * Cancels queued and running searches by resetting the worker cleanly.
   */
  cancelAll() {
    const err = new Error('Analysis cancelled');
    this.failActiveAndReset(err);
  }

  private failActiveAndReset(err: Error) {
    if (this.activeJob) {
      this.activeJob.reject(err);
      this.activeJob = null;
    }
    while (this.queue.length > 0) {
      this.queue.shift()!.reject(err);
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.readyPromise = null;
    this.currentSkillLevel = 20;
  }

  dispose() {
    this.disposed = true;
    this.failActiveAndReset(new Error('Engine disposed'));
  }
}

let sharedEngine: StockfishEngine | null = null;

export function getSharedEngine(): StockfishEngine {
  if (!sharedEngine) {
    sharedEngine = new StockfishEngine();
  }
  return sharedEngine;
}
