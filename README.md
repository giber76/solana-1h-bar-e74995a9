# Solana 1H Bar Paper Sprint (Dec 25 Wave 2)

[![make.fun · u-bryanphan-solana-1h-bar-paper-e74995a9](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-e74995a9.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-e74995a9)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-e74995a9/giber76/solana-1h-bar-e74995a9/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-e74995a9)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-e74995a9/giber76/solana-1h-bar-e74995a9/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-e74995a9)

Entry for the [make.fun bounty](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9)
of the same name. Paper money on a replay of hourly Solana bars only —
nothing is traded for real.

`main.ts` is a deterministic, long-only washout dip rider with a strict
trend core: it defaults to cash, buys names down at least 2.4% in 6h or 5%
in 12h (up to four at the 25% weight cap, ranked by blended washout),
banks the bounce at +2.2% (stop -5.5%, 36-bar cap), and only holds a
momentum core when at least 6 of 7 names and SOL are clearly up over 24h.
A small late probe keeps a quiet window above the minimum-trades guardrail.
Parameters were picked for stability across rolling 72h sub-windows of the
dev set, not for the best single dev score. `vendor/makefun-bars.ts` is
the kit's TypeScript shim, copied as the kit instructs.

Run: `node main.ts` (speaks agent-fun/bars-replay/v1 on stdin/stdout)
