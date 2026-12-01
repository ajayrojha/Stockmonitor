import { useMemo, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from 'recharts';
import { Target, Check, X, Minus } from 'lucide-react';
import type { MarketData } from '../hooks/useMarketData';
import { computeVerdictAccuracy, WARMUP_BARS, type VerdictPoint, type MinuteResult } from '../lib/verdictAccuracy';

const etTime = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });

const RESULT_STYLE: Record<MinuteResult, { color: string; label: string }> = {
  hit: { color: 'var(--success)', label: 'Hit' },
  miss: { color: 'var(--danger)', label: 'Miss' },
  'no-trade': { color: 'rgba(148,163,184,0.35)', label: 'No trade' },
  flat: { color: 'rgba(148,163,184,0.35)', label: 'Flat' },
};

const ResultIcon = ({ result, size = 14 }: { result: MinuteResult; size?: number }) =>
  result === 'hit' ? <Check size={size} strokeWidth={3} color="var(--success)" />
  : result === 'miss' ? <X size={size} strokeWidth={3} color="var(--danger)" />
  : <Minus size={size} strokeWidth={3} color="var(--text-secondary)" />;

const verdictAction = (p: VerdictPoint) => p.verdict === 'BULLISH' ? 'BUY CALL' : p.verdict === 'BEARISH' ? 'BUY PUT' : 'NO TRADE';
const fmtMove = (m: number) => `${m > 0 ? '+' : ''}${m.toFixed(2)}`;
const pct = (h: number, n: number) => (n > 0 ? `${Math.round((h / n) * 100)}%` : '—');

const PointDetail = ({ p }: { p: VerdictPoint }) => (
  <div style={{ fontSize: '0.75rem', lineHeight: 1.5 }}>
    <div style={{ fontWeight: 700, marginBottom: 2 }}>{etTime(p.decisionTime)} ET verdict</div>
    <div>
      {verdictAction(p)} <span style={{ color: 'var(--text-secondary)' }}>({p.agree}/4 engines)</span>
    </div>
    <div style={{ color: 'var(--text-secondary)' }}>
      S&P {etTime(p.decisionTime)}→{etTime(p.outcomeEnd)}: {p.fromPrice.toFixed(2)} → {p.toPrice.toFixed(2)} ({fmtMove(p.move)})
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
      <ResultIcon result={p.result} size={12} />
      <span style={{ fontWeight: 700 }}>{RESULT_STYLE[p.result].label}</span>
      {p.cumAccuracy !== null && (
        <span style={{ color: 'var(--text-secondary)' }}>· running {p.cumAccuracy.toFixed(1)}% ({p.cumHits}/{p.cumScored})</span>
      )}
    </div>
  </div>
);

const tooltipBox: React.CSSProperties = {
  background: 'rgba(10, 14, 20, 0.95)',
  border: '1px solid rgba(148, 197, 210, 0.2)',
  borderRadius: 8,
  padding: '0.5rem 0.65rem',
  color: 'var(--text-primary)',
};

const Stat = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
  <div style={{ minWidth: 0 }}>
    <div className="text-secondary" style={{ fontSize: '0.65rem', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' }}>{label}</div>
    <div style={{ fontSize: '1.4rem', fontWeight: 800, lineHeight: 1.2 }}>{value}</div>
    <div className="text-secondary" style={{ fontSize: '0.7rem' }}>{sub}</div>
  </div>
);

export const VerdictAccuracy = ({ dayBars, isMobile }: { dayBars: MarketData[]; isMobile: boolean }) => {
  // Bars are immutable once complete, so this only recomputes when a new
  // minute lands (~12ms for a full session).
  const summary = useMemo(() => computeVerdictAccuracy(dayBars), [dayBars]);
  const { points } = summary;
  const [hovered, setHovered] = useState<VerdictPoint | null>(null);

  const chartData = useMemo(() => points.map((p, i) => ({ i, acc: p.cumAccuracy, p })), [points]);
  const recent = points.slice(-8).reverse();
  const tickEvery = Math.max(1, Math.round(points.length / (isMobile ? 4 : 8)));

  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '0.5rem' : '1rem', marginBottom: isMobile ? '0.75rem' : '1.5rem', paddingLeft: '0.25rem' }}>
      <Target size={isMobile ? 14 : 24} className="text-primary" />
      <h2 style={{ fontSize: isMobile ? '0.75rem' : '1.5rem', fontWeight: 700, letterSpacing: '0.02em' }}>
        VERDICT ACCURACY — TODAY
      </h2>
    </div>
  );

  if (points.length === 0) {
    return (
      <section style={{ marginBottom: isMobile ? '1.5rem' : '3rem' }}>
        {header}
        <div className="glass-card" style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
          {dayBars.length === 0
            ? 'Waiting for today’s 1-minute bars…'
            : `Warming up — scoring starts after the first ${WARMUP_BARS} minutes of the session (${dayBars.length}/${WARMUP_BARS + 1} bars so far).`}
        </div>
      </section>
    );
  }

  const first = points[0], last = points[points.length - 1];

  return (
    <section style={{ marginBottom: isMobile ? '1.5rem' : '3rem' }}>
      {header}
      <div className="glass-card" style={{ padding: isMobile ? '1rem' : '1.5rem' }}>
        {/* Summary */}
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(5, 1fr)', gap: '1rem', marginBottom: '1.25rem' }}>
          <Stat
            label="Accuracy"
            value={summary.accuracy === null ? '—' : `${summary.accuracy.toFixed(1)}%`}
            sub={`${summary.hits} of ${summary.scored} calls/puts right`}
          />
          <Stat label="Buy call" value={pct(summary.calls.hits, summary.calls.scored)} sub={`${summary.calls.hits}/${summary.calls.scored} minutes`} />
          <Stat label="Buy put" value={pct(summary.puts.hits, summary.puts.scored)} sub={`${summary.puts.hits}/${summary.puts.scored} minutes`} />
          <Stat label="4/4 strong signal" value={pct(summary.unanimous.hits, summary.unanimous.scored)} sub={`${summary.unanimous.hits}/${summary.unanimous.scored} minutes`} />
          <Stat label="Not scored" value={String(summary.noTrade + summary.flat)} sub={`${summary.noTrade} no-trade · ${summary.flat} flat`} />
        </div>

        {/* Running accuracy */}
        <div className="text-secondary" style={{ fontSize: '0.7rem', marginBottom: '0.25rem' }}>
          Running accuracy since {etTime(first.decisionTime)} ET · dashed line = 50% (coin flip)
        </div>
        <div style={{ width: '100%', height: isMobile ? 170 : 220 }}>
          <ResponsiveContainer>
            <LineChart
              data={chartData}
              margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
              onMouseMove={(s) => {
                const idx = typeof s?.activeTooltipIndex === 'number' ? s.activeTooltipIndex : Number(s?.activeTooltipIndex);
                setHovered(Number.isFinite(idx) ? points[idx] ?? null : null);
              }}
              onMouseLeave={() => setHovered(null)}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
              <XAxis
                dataKey="i"
                type="number"
                domain={[0, Math.max(1, points.length - 1)]}
                ticks={points.map((_, i) => i).filter(i => i % tickEvery === 0)}
                tickFormatter={(i: number) => (points[i] ? etTime(points[i].decisionTime) : '')}
                stroke="rgba(255,255,255,0.3)"
                fontSize={10}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tickFormatter={(v: number) => `${v}%`}
                stroke="rgba(255,255,255,0.3)"
                fontSize={10}
                width={38}
                tickLine={false}
                axisLine={false}
              />
              <ReferenceLine y={50} stroke="rgba(255,255,255,0.35)" strokeDasharray="4 4" />
              <Tooltip
                cursor={{ stroke: 'rgba(255,255,255,0.25)', strokeWidth: 1 }}
                content={({ active, payload }) => {
                  const p = (payload?.[0]?.payload as { p?: VerdictPoint } | undefined)?.p;
                  return active && p ? <div style={tooltipBox}><PointDetail p={p} /></div> : null;
                }}
              />
              <Line
                type="monotone"
                dataKey="acc"
                stroke="var(--accent-primary)"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, stroke: 'var(--bg-color)', strokeWidth: 2 }}
                connectNulls
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Minute-by-minute strip, aligned under the chart's plot area */}
        <div className="text-secondary" style={{ fontSize: '0.7rem', margin: '0.75rem 0 0.3rem', display: 'flex', gap: '0.9rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span>Each minute:</span>
          {(['hit', 'miss', 'no-trade'] as MinuteResult[]).map(r => (
            <span key={r} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: RESULT_STYLE[r].color, display: 'inline-block' }} />
              {r === 'hit' ? 'Verdict matched the next minute' : r === 'miss' ? 'Verdict was wrong' : 'No trade / flat'}
            </span>
          ))}
        </div>
        <div
          role="img"
          aria-label={`Minute results: ${summary.hits} hits, ${summary.scored - summary.hits} misses, ${summary.noTrade + summary.flat} not scored`}
          style={{ display: 'flex', gap: points.length > 200 || isMobile ? 0 : 1, height: 22, marginLeft: 38, marginRight: 8 }}
          onMouseLeave={() => setHovered(null)}
        >
          {points.map(p => (
            <div
              key={p.decisionTime}
              onMouseEnter={() => setHovered(p)}
              style={{
                flex: 1,
                minWidth: 0,
                background: RESULT_STYLE[p.result].color,
                opacity: hovered && hovered !== p ? 0.55 : 1,
                borderRadius: 1,
                outline: hovered === p ? '2px solid var(--text-primary)' : undefined,
                outlineOffset: hovered === p ? 1 : undefined,
              }}
            />
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginLeft: 38, marginRight: 8, fontSize: '0.65rem' }} className="text-secondary">
          <span>{etTime(first.decisionTime)}</span>
          <span>{etTime(last.decisionTime)}</span>
        </div>
        <div style={{ minHeight: '4.5rem', marginTop: '0.5rem' }}>
          {hovered
            ? <PointDetail p={hovered} />
            : <span className="text-secondary" style={{ fontSize: '0.75rem' }}>Hover a minute for details.</span>}
        </div>

        {/* Latest minutes, as text (readable without colour) */}
        <div style={{ marginTop: '0.75rem', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '0.75rem' }}>
          <div className="text-secondary" style={{ fontSize: '0.65rem', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', marginBottom: '0.4rem' }}>
            Latest minutes
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: isMobile ? '0.7rem' : '0.78rem' }}>
            <thead>
              <tr className="text-secondary" style={{ textAlign: 'left' }}>
                <th style={{ fontWeight: 600, padding: '0.2rem 0' }}>Verdict at</th>
                <th style={{ fontWeight: 600 }}>Call</th>
                <th style={{ fontWeight: 600, textAlign: 'right' }}>Next-minute move</th>
                <th style={{ fontWeight: 600, textAlign: 'right' }}>Result</th>
              </tr>
            </thead>
            <tbody>
              {recent.map(p => (
                <tr key={p.decisionTime} style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}>
                  <td style={{ padding: '0.25rem 0' }}>{etTime(p.decisionTime)}</td>
                  <td>{verdictAction(p)} <span className="text-secondary">{p.agree}/4</span></td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtMove(p.move)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, justifyContent: 'flex-end' }}>
                      <ResultIcon result={p.result} size={12} />{RESULT_STYLE[p.result].label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-secondary" style={{ fontSize: '0.68rem', margin: '0.75rem 0 0' }}>
          Each verdict is recomputed from the 1-minute bars available at that moment (same engines as the live banner, no look-ahead)
          and scored against the S&P 500's move over the following minute. The first {WARMUP_BARS} minutes are warm-up and not scored.
        </p>
      </div>
    </section>
  );
};
