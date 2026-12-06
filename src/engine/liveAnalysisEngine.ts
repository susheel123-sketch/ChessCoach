import { Chess } from 'chess.js';
import type { EngineEval } from '../types/chess';

/** One engine line (a "principal variation") for the live analysis panel. */
export interface LiveLine {
  /** 1 = best line, 2 = second best, ... */
  multipv: number;
  depth: number;
  /** Evaluation from White's point of view. */
  eval: EngineEval;
  pvUci: string[];
}

export interface LiveAnalysisState {
  fen: string;
  /** Depth of the best line so far. */
  depth: number;
  maxDepth: number;
  lines: LiveLine[];
  /** True once the search reached maxDepth (or the position is game over). */
  done: boolean;
}

type Listener = (state: LiveAnalysisState) => void;

const WORKER_URL = '/stockfish/stockfish-19-lite-single.js';
const EMIT_INTERVAL_MS = 150;

/**
 * A separate Stockfish worker for live, multi-line analysis of whatever position
 * is on the board. Kept apart from the shared engine so full-game analysis and
 * live analysis never wait on each other's queue.
 *
 * Only one search runs at a time. When a new position arrives mid-search, the
 * old search is stopped and the new one starts as soon as Stockfish confirms.
 */
export class LiveAnalysisEngine {
  private worker: Worker | null = null;
  private ready = false;
  private searching = false;
  private disposed = false;

  private currentFen: string | null = null;
  private pendingFen: string | null = null;
  private lines = new Map<number, LiveLine>();

  private listener: Listener | null = null;
  private emitTimer: number | null = null;

  private readonly maxDepth: number;
  private readonly multiPv: number;

  constructor(maxDepth = 16, multiPv = 3) {
    this.maxDepth = maxDepth;
    this.multiPv = multiPv;
  }

  setListener(listener: Listener | null) {
    this.listener = listener;
  }

  /** Start analysing a position (stops any search already running). */
  analyze(fen: string) {
    if (this.disposed) return;
    this.pendingFen = fen;
    this.ensureWorker();
    if (!this.ready) return;
    if (this.searching) {
      this.worker?.postMessage('stop');
      return;
    }
    this.startPending();
  }

  /** Stop the current search and forget any queued position. */
  stop() {
    this.pendingFen = null;
    this.currentFen = null;
    if (this.searching) this.worker?.postMessage('stop');
  }

  dispose() {
    this.disposed = true;
    this.listener = null;
    if (this.emitTimer !== null) window.clearTimeout(this.emitTimer);
    this.worker?.terminate();
    this.worker = null;
  }

  private ensureWorker() {
    if (this.worker || this.disposed || typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(WORKER_URL);
      worker.addEventListener('message', this.onMessage);
      this.worker = worker;
      worker.postMessage('uci');
    } catch {
      this.worker = null;
    }
  }

  private onMessage = (ev: MessageEvent<string>) => {
    const line = String(ev.data ?? '').trim();

    if (line === 'uciok') {
      this.worker?.postMessage('setoption name Hash value 16');
      this.worker?.postMessage(`setoption name MultiPV value ${this.multiPv}`);
      this.worker?.postMessage('isready');
      return;
    }
    if (line === 'readyok') {
      if (!this.ready) {
        this.ready = true;
        this.startPending();
      }
      return;
    }
    if (line.startsWith('info ')) {
      // Ignore output from a search we have already asked to stop.
      if (this.searching && this.currentFen && this.pendingFen === null) {
        this.parseInfo(line, this.currentFen);
      }
      return;
    }
    if (line.startsWith('bestmove')) {
      this.searching = false;
      if (this.pendingFen) {
        this.startPending();
      } else if (this.currentFen) {
        this.emit(true);
      }
    }
  };

  private startPending() {
    if (!this.worker || !this.ready || this.searching || !this.pendingFen) return;
    const fen = this.pendingFen;
    this.pendingFen = null;
    this.currentFen = fen;
    this.lines.clear();

    // Checkmate / stalemate: nothing to search.
    try {
      if (new Chess(fen).isGameOver()) {
        this.emit(true);
        return;
      }
    } catch {
      return;
    }

    this.searching = true;
    this.emit(false);
    this.worker.postMessage(`position fen ${fen}`);
    this.worker.postMessage(`go depth ${this.maxDepth}`);
  }

  private parseInfo(line: string, fen: string) {
    if (line.includes(' upperbound') || line.includes(' lowerbound')) return;

    const depthMatch = /\bdepth (\d+)\b/.exec(line);
    const pvIdxMatch = /\bmultipv (\d+)\b/.exec(line);
    const cpMatch = /\bscore cp (-?\d+)\b/.exec(line);
    const mateMatch = /\bscore mate (-?\d+)\b/.exec(line);
    const pvPos = line.indexOf(' pv ');
    if (!depthMatch || (!cpMatch && !mateMatch) || pvPos === -1) return;

    const multipv = pvIdxMatch ? Number(pvIdxMatch[1]) : 1;
    const pvUci = line.slice(pvPos + 4).trim().split(/\s+/).filter(Boolean);
    if (pvUci.length === 0) return;

    // Stockfish scores from the side to move; convert to White's point of view.
    const sign = fen.split(' ')[1] === 'b' ? -1 : 1;
    const evalWhite: EngineEval = mateMatch
      ? { cp: null, mate: Number(mateMatch[1]) * sign }
      : { cp: Number(cpMatch![1]) * sign, mate: null };

    this.lines.set(multipv, { multipv, depth: Number(depthMatch[1]), eval: evalWhite, pvUci });
    this.scheduleEmit();
  }

  private scheduleEmit() {
    if (this.emitTimer !== null) return;
    this.emitTimer = window.setTimeout(() => {
      this.emitTimer = null;
      this.emit(false);
    }, EMIT_INTERVAL_MS);
  }

  private emit(done: boolean) {
    if (!this.listener || !this.currentFen) return;
    if (done && this.emitTimer !== null) {
      window.clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    const lines = [...this.lines.values()].sort((a, b) => a.multipv - b.multipv);
    this.listener({
      fen: this.currentFen,
      depth: lines[0]?.depth ?? 0,
      maxDepth: this.maxDepth,
      lines,
      done,
    });
  }
}
