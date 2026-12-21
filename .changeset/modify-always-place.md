---
"@outcome.xyz/hip4": minor
---

Add an optional `alwaysPlace` flag to `modifyOrder`. When set, the modify carries Hyperliquid's `always_place` flag (`a: true`), so the new order is placed even if cancelling the original failed, and a GTC order moved onto the market price can fill straight away.

Without the flag, Hyperliquid's docs say a GTC replacement's TIF is overridden to ALO (post-only): a GTC buy modified onto the best ask is refused with "Post only order would have immediately matched", and the original order is still cancelled.

The flag is left out entirely when `alwaysPlace` is `false`, `null` or omitted, as Hyperliquid requires. Any non-boolean value (for example `1` or `"true"`) fails the modify before anything is signed instead of being silently dropped. The low-level `HLModifyAction` and `HLBatchModifyAction` types gain the matching optional `a: true` field, kept last in the signed key order.

Docs add a "Before you retry an edit" section: a refused modify may still have cancelled the original, and with `alwaysPlace` a timed-out or stale-id modify can still place the replacement, so before resending, look for the edited order in open orders (by `cloid` when available, otherwise by price and size) and for fills on that outcome and side since the send, as fills carry no `cloid`. Docs also say that a modify gives the order a new order id, which the result does not carry: a successful modify returns only `{"status":"ok","response":{"type":"default"}}`, so the result still reports `status: "resting"` with the original id. Refetch open orders and fills to see the new order or a fill.
