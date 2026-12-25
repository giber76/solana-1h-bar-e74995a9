// Washout dip rider with a strict trend core — deterministic, long-only, paper only.
//
// Final window is 72 hourly bars with (as far as the kit shows) no warm-up, so the
// bot must act on short history and default to cash: beating buy-and-hold is the
// prize gate, and in a falling tape cash plus bounce trades beats holding.
//
// Sleeves:
//  1. Dip (main): buy a name down >=2.4% in 6h or >=5% in 12h, ranked by a
//     blended 3h/6h/12h washout score, up to 4 names at the 25% weight cap.
//     Exit at +2.2%, -5.5%, or after 36 bars. Hourly crypto mean-reverts after
//     washouts (dev window: 12h/24h trailing return vs forward return corr
//     about -0.26/-0.40); taking the bounce and re-arming beats holding.
//  2. Trend core (only in a clear uptrend): if >=6/7 names are up over 24h and
//     SOL is up >2% over 24h, hold the 3 strongest 24h names at 16% each,
//     exit +4% / -5.5% / 36 bars. This keeps the bot participating (vs the
//     buy-and-hold gate) when the tape rises instead of washing out. The
//     thresholds are strict because a loose core bought every bounce in the
//     dev downtrend and lost money.
//  3. Late probe (guardrail): if by bar 40 fewer than 6 orders have been sent
//     and the book is flat, buy the two weakest 6h names at 10% each with a
//     +1.2% target / 12-bar cap, so a quiet window still clears the 8-trade
//     minimum without risking much.
//
// All decisions use only bars already seen; orders fill at the next open.
// Parameters were chosen for stability across rolling 72h sub-windows of the
// dev set (median and worst window, beats vs buy-and-hold), not for the single
// best full-window score, to avoid fitting the dev schedule.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const DIP6 = -0.024;
const DIP12 = -0.05;
const DIP_TP = 0.022;
const STOP = -0.055;
const DIP_HOLD = 36;
const DIP_SIZE_BPS = 2500n; // 25% of equity (the weight cap)
const MAX_POS = 4;
const CORE_SIZE_BPS = 1600n;
const CORE_TP = 0.04;
const CORE_HOLD = 36;
const PROBE_TP = 0.012;
const PROBE_HOLD = 12;
const MAX_SLIPPAGE_BPS = 150;

const closes = new Map<string, number[]>();
const entrySeq = new Map<string, number>();
const sleeve = new Map<string, string>();
let ordersSent = 0;

function ret(symbol: string, lag: number): number | null {
  const c = closes.get(symbol);
  if (!c || c.length <= lag) return null;
  return c[c.length - 1] / c[c.length - 1 - lag] - 1;
}

await runBars({
  onBatch(state, batch) {
    for (const bar of batch.bars) {
      const c = closes.get(bar.symbol) ?? [];
      c.push(Number(bar.c));
      closes.set(bar.symbol, c);
    }
    if (state.warmingUp) return [];
    const symbols = state.hello.symbols.map((s) => s.symbol);
    const orders: OrderInput[] = [];
    const selling = new Set<string>();

    // Exits first.
    for (const [symbol, pos] of state.positions) {
      const value = state.value(symbol, pos.qty);
      const pnl = pos.cost > 0n ? Number(value) / Number(pos.cost) - 1 : 0;
      const age = state.seq - (entrySeq.get(symbol) ?? state.seq);
      const kind = sleeve.get(symbol) ?? 'dip';
      const tp = kind === 'core' ? CORE_TP : kind === 'probe' ? PROBE_TP : DIP_TP;
      const hold = kind === 'core' ? CORE_HOLD : kind === 'probe' ? PROBE_HOLD : DIP_HOLD;
      if (pnl >= tp || pnl <= STOP || age >= hold) {
        orders.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        selling.add(symbol);
      }
    }

    let cashLeft = state.cash;
    const buy = (symbol: string, sizeBps: bigint, kind: string) => {
      if (state.positions.has(symbol) || selling.has(symbol)) return;
      if (orders.some((o) => o.side === 'buy' && o.symbol === symbol)) return;
      let notional = (state.equity * sizeBps) / 10000n;
      const room = state.weightRoom(symbol);
      if (notional > room) notional = room;
      if (notional > cashLeft) notional = cashLeft;
      if (notional < BigInt(state.hello.fees.min_notional_quote_units)) return;
      orders.push({ side: 'buy', symbol, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS });
      cashLeft -= notional;
      entrySeq.set(symbol, state.seq + 1); // fills at next open
      sleeve.set(symbol, kind);
    };

    const held = state.positions.size;
    const buysPlanned = () => orders.filter((o) => o.side === 'buy').length;

    // 1. Dip sleeve, ranked by washout score.
    const cands: { symbol: string; score: number }[] = [];
    for (const symbol of symbols) {
      if (state.positions.has(symbol)) continue;
      const r6 = ret(symbol, 6);
      if (r6 === null) continue;
      const r12 = ret(symbol, 12);
      if (r6 < DIP6 || (r12 !== null && r12 < DIP12)) {
        const r3 = ret(symbol, 3) ?? 0;
        cands.push({ symbol, score: -(0.5 * r6 + 0.3 * (r12 ?? 0) + 0.2 * r3) });
      }
    }
    cands.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : 1));
    for (const c of cands) {
      if (held + buysPlanned() >= MAX_POS) break;
      buy(c.symbol, DIP_SIZE_BPS, 'dip');
    }

    // 2. Strict trend core.
    const r24 = symbols.map((s) => ret(s, 24));
    if (r24.every((r) => r !== null)) {
      const breadth = r24.filter((r) => (r as number) > 0).length;
      const sol = ret('SOL', 24) ?? -1;
      if (breadth >= 6 && sol > 0.02) {
        const ranked = [...symbols]
          .filter((s) => !state.positions.has(s))
          .sort((a, b) => (ret(b, 24) ?? -9) - (ret(a, 24) ?? -9) || (a < b ? -1 : 1));
        for (const s of ranked.slice(0, 3)) {
          if ((ret(s, 24) ?? -9) <= 0.01) continue;
          if (held + buysPlanned() >= MAX_POS) break;
          buy(s, CORE_SIZE_BPS, 'core');
        }
      }
    }

    // 3. Late probe for the minimum-trades guardrail.
    if (state.seq >= 40 && ordersSent + orders.length < 6 && held === 0 && buysPlanned() === 0) {
      const ranked = [...symbols]
        .filter((s) => ret(s, 6) !== null)
        .sort((a, b) => (ret(a, 6) ?? 9) - (ret(b, 6) ?? 9) || (a < b ? -1 : 1));
      for (const s of ranked.slice(0, 2)) buy(s, 1000n, 'probe');
    }

    ordersSent += orders.length;
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
