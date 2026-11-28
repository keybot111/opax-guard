// Trading signals: mean reversion vs TWAP, confirmed by an EMA trend filter.
// The EMA-10/30 logic is reused from the author's paper-trading bot
// (Binance daily bot, EMA 10/30, backtested on 365 days of BTC/ETH/BNB).

export type SignalAction = "BUY" | "SELL" | "HOLD";

export interface Signal {
  action: SignalAction;
  reason: string;
  spot: number;
  twap: number;
  deviationBps: number;
  emaFast: number | null;
  emaSlow: number | null;
}

export function ema(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

/**
 * Decide a trade.
 * - spot > TWAP by >threshold AND EMA fast < EMA slow (downtrend confirms the
 *   reversion down) -> SELL WHSK for oUSDT (WHSK is overpriced vs its mean).
 * - spot < TWAP by >threshold AND EMA fast > EMA slow (uptrend confirms the
 *   reversion up) -> BUY WHSK with oUSDT.
 * - Otherwise HOLD. The EMA filter exists so the agent never fights the trend.
 */
export function decideSignal(args: {
  spot: number;
  twap: number;
  closes: number[]; // hourly closes, oldest -> newest, for the EMA filter
  thresholdBps: number;
  emaFastPeriod?: number;
  emaSlowPeriod?: number;
}): Signal {
  const { spot, twap, closes, thresholdBps } = args;
  const emaFastPeriod = args.emaFastPeriod ?? 10;
  const emaSlowPeriod = args.emaSlowPeriod ?? 30;
  const deviationBps = ((spot - twap) / twap) * 10_000;

  // EMA trend filter needs at least emaSlowPeriod hourly closes. On a fresh
  // pool there is no history yet: the filter is SKIPPED (not faked with
  // padded data) and the reason says so explicitly.
  const hasHistory = closes.length >= emaSlowPeriod;
  const fastSeries = hasHistory ? ema(closes, emaFastPeriod) : [];
  const slowSeries = hasHistory ? ema(closes, emaSlowPeriod) : [];
  const emaFast = fastSeries.length ? fastSeries[fastSeries.length - 1] : null;
  const emaSlow = slowSeries.length ? slowSeries[slowSeries.length - 1] : null;
  const trendUp = !hasHistory || (emaFast !== null && emaSlow !== null && emaFast > emaSlow);
  const trendDown = !hasHistory || (emaFast !== null && emaSlow !== null && emaFast < emaSlow);
  const filterNote = hasHistory ? "" : " (EMA filter skipped: not enough hourly history yet)";

  if (deviationBps > thresholdBps && trendDown) {
    return {
      action: "SELL",
      reason: `Spot ${spot.toFixed(4)} is ${deviationBps.toFixed(0)} bps above TWAP ${twap.toFixed(4)}${hasHistory ? ` and EMA-${emaFastPeriod} < EMA-${emaSlowPeriod} (downtrend)` : ""} — mean reversion down expected.${filterNote}`,
      spot, twap, deviationBps, emaFast, emaSlow,
    };
  }
  if (deviationBps < -thresholdBps && trendUp) {
    return {
      action: "BUY",
      reason: `Spot ${spot.toFixed(4)} is ${Math.abs(deviationBps).toFixed(0)} bps below TWAP ${twap.toFixed(4)}${hasHistory ? ` and EMA-${emaFastPeriod} > EMA-${emaSlowPeriod} (uptrend)` : ""} — mean reversion up expected.${filterNote}`,
      spot, twap, deviationBps, emaFast, emaSlow,
    };
  }
  const why =
    Math.abs(deviationBps) <= thresholdBps
      ? `deviation ${deviationBps.toFixed(0)} bps is inside the ±${thresholdBps} bps band`
      : trendUp
        ? "EMA filter rejects it (trend is up, would fight a SELL)"
        : "EMA filter rejects it (trend is down, would fight a BUY)";
  return {
    action: "HOLD",
    reason: `No trade: ${why}.${filterNote}`,
    spot, twap, deviationBps, emaFast, emaSlow,
  };
}
