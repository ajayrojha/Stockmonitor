// Pure signal engines + consensus vote, shared by the live dashboard
// (useMarketData / Dashboard) and the verdict-accuracy replay, so both
// compute the verdict with exactly the same code.

export type SignalType = 'BUY_CALL' | 'BUY_PUT' | 'HOLD';

export interface Signal {
  engine: string;
  type: SignalType;
  strength: number; // 0 to 100
  prediction: string;
}

export interface TechnicalDetails {
  type: SignalType;
  strength: number;
  prediction: string;
  rsi: { value: number; status: 'OVERSOLD' | 'OVERBOUGHT' | 'NEUTRAL' };
  macd: { macdLine: number; signalLine: number; status: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'NEUTRAL' };
  bollingerBands: { upper: number; lower: number; percentB: number; status: string };
  stochastic: { value: number; status: 'OVERSOLD' | 'OVERBOUGHT' | 'NEUTRAL' };
  emaCross: { ema20: number; ema50: number; status: 'GOLDEN_ALIGNMENT' | 'BEARISH_ALIGNMENT' | 'NEUTRAL' };
}

export interface SuiteMetrics {
  projectedTarget: number;
  regressionSlope: number;
  emaVelocity: number;
  confidence: number;
  expectedRange: { upper: number; lower: number };
  directionalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  rsi: number;
  stochK: number;
}

export const getEMA = (data: number[], period: number) => {
  if (data.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = data[0];
  for (let i = 1; i < data.length; i++) ema = data[i] * k + ema * (1 - k);
  return ema;
};

export const getRegressionSlope = (data: number[]) => {
  const N = data.length;
  if (N < 2) return 0;
  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  for (let i = 0; i < N; i++) {
    sumX += i;
    sumY += data[i];
    sumXY += i * data[i];
    sumXX += i * i;
  }
  return (N * sumXY - sumX * sumY) / (N * sumXX - sumX * sumX);
};

/**
 * Run the three engines + composite technical score on a price series.
 * @param prices      closes, oldest first; the last value may be the live price
 * @param rsiPrices   series RSI is computed on (the live dashboard uses the
 *                    unpatched bar closes here); defaults to `prices`
 * @param latestPrice latest bar close (slope % and "price > EMA10" use it)
 */
export function computeEngines(prices: number[], rsiPrices: number[] = prices, latestPrice = prices[prices.length - 1]) {
  const currentPrice = prices[prices.length - 1];

  // 1. Linear regression trend
  const slope = getRegressionSlope(prices);
  const pctSlope = latestPrice > 0 ? (slope / latestPrice) * 100 : 0;
  const regressionType: SignalType = pctSlope > 0.0003 ? 'BUY_CALL' : pctSlope < -0.0003 ? 'BUY_PUT' : 'HOLD';
  const regressionStrength = Math.min(100, Math.max(55, Math.round(50 + Math.abs(pctSlope) * 3000)));
  const regressionSignal: Signal = {
    engine: 'Trend Regression Engine (10m)',
    type: regressionType,
    strength: regressionType === 'HOLD' ? 50 : regressionStrength,
    prediction: regressionType === 'BUY_CALL' ? 'Positive linear price trajectory projected' :
                regressionType === 'BUY_PUT' ? 'Negative linear price trajectory projected' :
                'Neutral flat price projection',
  };

  // 2. EMA trend (10 vs 30)
  const ema10 = getEMA(prices, 10);
  const ema30 = getEMA(prices, 30);
  const emaDiff = ema10 - ema30;
  const pctEmaDiff = ema30 > 0 ? ((ema10 - ema30) / ema30) * 100 : 0;
  const emaType: SignalType = pctEmaDiff > 0.001 ? 'BUY_CALL' : pctEmaDiff < -0.001 ? 'BUY_PUT' : 'HOLD';
  const emaStrength = Math.min(100, Math.max(55, Math.round(50 + Math.abs(pctEmaDiff) * 5000)));
  const emaTrendSignal: Signal = {
    engine: 'EMA Trend Engine (10m)',
    type: emaType,
    strength: emaType === 'HOLD' ? 50 : emaStrength,
    prediction: emaType === 'BUY_CALL' ? 'EMA crossover signals bullish acceleration' :
                emaType === 'BUY_PUT' ? 'EMA crossover signals bearish deceleration' :
                'EMA lines converged, trend is flat',
  };

  // 3. Oscillators
  // RSI (14)
  const r14 = rsiPrices.slice(-14);
  let gains = 0, losses = 0;
  for (let i = 1; i < r14.length; i++) {
    const d = r14[i] - r14[i - 1];
    if (d > 0) gains += d; else if (d < 0) losses -= d;
  }
  const rs = losses === 0 ? 100 : gains / losses;
  const rsiVal = Math.round(100 - (100 / (1 + rs)));
  const rsiStatus = rsiVal < 35 ? 'OVERSOLD' : rsiVal > 65 ? 'OVERBOUGHT' : 'NEUTRAL';

  // MACD (12, 26, 9). Equivalent to taking EMA12/EMA26 of every prefix
  // prices[0..idx) for idx = min(26, N)..N, but in one running pass (O(N)).
  const macdValues: number[] = [];
  if (prices.length > 0) {
    const k12 = 2 / 13, k26 = 2 / 27;
    let e12 = prices[0], e26 = prices[0];
    const startIdx = Math.min(26, prices.length);
    for (let i = 0; i < prices.length; i++) {
      if (i > 0) {
        e12 = prices[i] * k12 + e12 * (1 - k12);
        e26 = prices[i] * k26 + e26 * (1 - k26);
      }
      if (i + 1 >= startIdx) macdValues.push(e12 - e26);
    }
  }
  const macdLine = macdValues.length > 0 ? macdValues[macdValues.length - 1] : 0;
  const signalLine = macdValues.length > 9 ? getEMA(macdValues, 9) : macdLine * 0.92;
  const macdStatus = macdLine > signalLine ? 'BULLISH_CROSS' : 'BEARISH_CROSS';

  // Bollinger Bands (20, 2)
  const slice20 = prices.slice(-20);
  const sma20 = slice20.reduce((a, b) => a + b, 0) / (slice20.length || 1);
  const variance = slice20.reduce((a, b) => a + Math.pow(b - sma20, 2), 0) / (slice20.length || 1);
  const sd = Math.sqrt(variance);
  const bbUpper = sma20 + 2 * sd;
  const bbLower = sma20 - 2 * sd;
  const percentB = bbUpper === bbLower ? 50 : Math.round(((currentPrice - bbLower) / (bbUpper - bbLower)) * 100);
  const bbStatus = percentB > 95 ? 'Price At Upper Band' : percentB < 5 ? 'Price At Lower Band' : 'Price Inside Bands';

  // Stochastic (14)
  const slice14 = prices.slice(-14);
  const high14 = slice14.length > 0 ? Math.max(...slice14) : currentPrice;
  const low14 = slice14.length > 0 ? Math.min(...slice14) : currentPrice;
  const stochK = high14 === low14 ? 50 : Math.round(((currentPrice - low14) / (high14 - low14)) * 100);
  const stochStatus = stochK < 20 ? 'OVERSOLD' : stochK > 80 ? 'OVERBOUGHT' : 'NEUTRAL';

  // Statistical momentum engine (trend-aware oscillators)
  const isBullishTrend = ema10 > ema30 || pctSlope > 0;
  let stochType: SignalType = 'HOLD';
  let stochStrength = 50;
  let stochPrediction = 'Oscillators in neutral zone';
  if (isBullishTrend) {
    if (rsiVal < 35 || stochK < 20) {
      stochType = 'BUY_CALL'; stochStrength = 90;
      stochPrediction = 'Oversold level in bull trend indicates prime reentry';
    } else if (rsiVal > 48 || stochK > 45) {
      stochType = 'BUY_CALL';
      stochStrength = Math.min(95, Math.max(60, Math.round((rsiVal + stochK) / 1.5)));
      stochPrediction = 'Strong bullish momentum expansion detected';
    }
  } else {
    if (rsiVal > 65 || stochK > 80) {
      stochType = 'BUY_PUT'; stochStrength = 90;
      stochPrediction = 'Overbought level in bear trend indicates shorting opportunity';
    } else if (rsiVal < 52 || stochK < 55) {
      stochType = 'BUY_PUT';
      stochStrength = Math.min(95, Math.max(60, Math.round(100 - (rsiVal + stochK) / 2)));
      stochPrediction = 'Strong bearish momentum expansion detected';
    }
  }
  const statisticalMomentumSignal: Signal = {
    engine: 'Statistical Momentum Engine (10m)',
    type: stochType,
    strength: stochStrength,
    prediction: stochPrediction,
  };

  // Composite score (trend-focused with momentum confirmation)
  let score = 0;
  score += ema10 > ema30 ? 2 : -2;
  if (pctSlope > 0.0003) score += 2;
  else if (pctSlope < -0.0003) score -= 2;
  score += macdStatus === 'BULLISH_CROSS' ? 1.5 : -1.5;
  score += latestPrice > ema10 ? 1 : -1;
  if (score > 0) {
    if (rsiVal > 50) score += 1;
    if (stochK > 50) score += 1;
    if (percentB > 50) score += 0.5;
    if (rsiVal < 35 && stochK < 20) score += 1.5; // bullish dip
  } else if (score < 0) {
    if (rsiVal < 50) score -= 1;
    if (stochK < 50) score -= 1;
    if (percentB < 50) score -= 0.5;
    if (rsiVal > 65 && stochK > 80) score -= 1.5; // bearish pull
  }

  const techType: SignalType = score >= 1.5 ? 'BUY_CALL' : score <= -1.5 ? 'BUY_PUT' : 'HOLD';
  const techStrength = Math.min(100, Math.max(50, Math.round(50 + Math.abs(score) * 6)));
  const technical: TechnicalDetails = {
    type: techType,
    strength: techStrength,
    prediction: techType === 'BUY_CALL' ? 'Technical indicators confirm active bullish trend' :
                techType === 'BUY_PUT' ? 'Technical indicators confirm active bearish distribution' :
                'Technical indicators are conflicting/neutral',
    rsi: { value: rsiVal, status: rsiStatus },
    macd: { macdLine, signalLine, status: macdStatus },
    bollingerBands: { upper: bbUpper, lower: bbLower, percentB, status: bbStatus },
    stochastic: { value: stochK, status: stochStatus },
    emaCross: { ema20: ema10, ema50: ema30, status: ema10 > ema30 ? 'GOLDEN_ALIGNMENT' : 'BEARISH_ALIGNMENT' },
  };

  const suite: SuiteMetrics = {
    projectedTarget: latestPrice + slope * 10,
    regressionSlope: slope,
    emaVelocity: emaDiff,
    confidence: techStrength,
    expectedRange: { upper: bbUpper, lower: bbLower },
    directionalBias: score >= 1.5 ? 'BULLISH' : score <= -1.5 ? 'BEARISH' : 'NEUTRAL',
    rsi: rsiVal,
    stochK,
  };

  return { signals: [regressionSignal, emaTrendSignal, statisticalMomentumSignal], technical, suite };
}

export type Consensus = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

/**
 * The headline verdict: a majority vote of the 3 engines + the composite
 * technical score (4 distinct signals). Ties are NEUTRAL.
 */
export function computeConsensus(signals: Pick<Signal, 'engine' | 'type'>[], technicalType: SignalType) {
  const find = (k: string, fallback: string) => signals.find(s => s.engine.includes(k)) || { engine: fallback, type: 'HOLD' as SignalType };
  const allSignals = [
    find('Regression', 'Regression'),
    find('EMA', 'EMA Trend'),
    find('Momentum', 'Momentum'),
    { engine: 'Technical', type: technicalType },
  ];
  const callCount = allSignals.filter(s => s.type === 'BUY_CALL').length;
  const putCount = allSignals.filter(s => s.type === 'BUY_PUT').length;
  const consensus: Consensus = callCount > putCount ? 'BULLISH' : putCount > callCount ? 'BEARISH' : 'NEUTRAL';
  return { consensus, callCount, putCount, allSignals };
}
