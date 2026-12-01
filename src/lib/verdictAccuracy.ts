// Verdict accuracy replay.
//
// For every completed 1-minute bar M of the session, recompute the verdict
// exactly as the dashboard would with the bars available at the end of M
// (same engines + consensus code), then score it against what the S&P did
// over the NEXT minute (close of M+1 vs close of M). No look-ahead: the
// verdict at minute M only ever sees bars up to and including M.
//
//   BULLISH + S&P up   → hit      BEARISH + S&P down → hit
//   otherwise          → miss     NEUTRAL (no trade) → not scored
//   unchanged close    → flat, not scored

import { computeEngines, computeConsensus, type Consensus } from './engines';

/** Bars the indicators need before the verdict is meaningful (EMA30). */
export const WARMUP_BARS = 30;

export type MinuteResult = 'hit' | 'miss' | 'no-trade' | 'flat';

export interface VerdictPoint {
  decisionTime: number;  // epoch ms the verdict was known (end of bar M)
  outcomeEnd: number;    // epoch ms the outcome minute ended (end of bar M+1)
  verdict: Consensus;
  agree: number;         // engines agreeing with the verdict (out of 4)
  fromPrice: number;     // close of bar M
  toPrice: number;       // close of bar M+1
  move: number;          // toPrice - fromPrice
  result: MinuteResult;
  cumHits: number;
  cumScored: number;
  cumAccuracy: number | null; // % of scored minutes that were hits, so far
}

export interface AccuracySummary {
  points: VerdictPoint[];
  hits: number;
  scored: number;
  accuracy: number | null;
  calls: { hits: number; scored: number };
  puts: { hits: number; scored: number };
  noTrade: number;
  flat: number;
  unanimous: { hits: number; scored: number }; // 4/4 minutes only
}

export function computeVerdictAccuracy(bars: { time: number; close: number }[]): AccuracySummary {
  const closes = bars.map(b => b.close);
  const points: VerdictPoint[] = [];
  let hits = 0, scored = 0, noTrade = 0, flat = 0;
  const calls = { hits: 0, scored: 0 };
  const puts = { hits: 0, scored: 0 };
  const unanimous = { hits: 0, scored: 0 };

  for (let i = WARMUP_BARS - 1; i < bars.length - 1; i++) {
    const { signals, technical } = computeEngines(closes.slice(0, i + 1));
    const { consensus, callCount, putCount, allSignals } = computeConsensus(signals, technical.type);
    const move = closes[i + 1] - closes[i];

    let result: MinuteResult;
    if (consensus === 'NEUTRAL') result = 'no-trade';
    else if (move === 0) result = 'flat';
    else result = (consensus === 'BULLISH') === (move > 0) ? 'hit' : 'miss';

    const agree = Math.max(callCount, putCount);
    if (result === 'hit' || result === 'miss') {
      const isHit = result === 'hit';
      scored++; if (isHit) hits++;
      const bucket = consensus === 'BULLISH' ? calls : puts;
      bucket.scored++; if (isHit) bucket.hits++;
      if (agree === allSignals.length) { unanimous.scored++; if (isHit) unanimous.hits++; }
    } else if (result === 'no-trade') noTrade++;
    else flat++;

    points.push({
      decisionTime: bars[i].time + 60000,
      outcomeEnd: bars[i + 1].time + 60000,
      verdict: consensus,
      agree,
      fromPrice: closes[i],
      toPrice: closes[i + 1],
      move,
      result,
      cumHits: hits,
      cumScored: scored,
      cumAccuracy: scored > 0 ? (hits / scored) * 100 : null,
    });
  }

  return {
    points, hits, scored,
    accuracy: scored > 0 ? (hits / scored) * 100 : null,
    calls, puts, noTrade, flat, unanimous,
  };
}
