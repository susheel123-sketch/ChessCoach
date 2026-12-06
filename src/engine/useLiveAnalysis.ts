import { useEffect, useRef, useState } from 'react';
import { LiveAnalysisEngine, type LiveAnalysisState } from './liveAnalysisEngine';

/**
 * Runs live multi-line Stockfish analysis on `fen` while `enabled` is true.
 * Returns the latest result for exactly this position, or null while nothing is known yet.
 */
export function useLiveAnalysis(
  fen: string,
  enabled: boolean,
  maxDepth = 16,
  multiPv = 3
): LiveAnalysisState | null {
  const engineRef = useRef<LiveAnalysisEngine | null>(null);
  const [state, setState] = useState<LiveAnalysisState | null>(null);

  // Shut the worker down when the view goes away.
  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      engineRef.current?.stop();
      return;
    }
    if (!engineRef.current) {
      const engine = new LiveAnalysisEngine(maxDepth, multiPv);
      engine.setListener(setState);
      engineRef.current = engine;
    }
    engineRef.current.analyze(fen);
  }, [fen, enabled, maxDepth, multiPv]);

  return enabled && state && state.fen === fen ? state : null;
}
