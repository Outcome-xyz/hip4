---
"@outcome.xyz/hip4": minor
---

Add an optional `alwaysPlace` flag to `modifyOrder`. When set, the modify carries Hyperliquid's `always_place` flag (`a: true`), so the new order is placed even if cancelling the original failed, and a GTC order moved onto the market price can fill straight away.

Without the flag, Hyperliquid's docs say a GTC replacement's TIF is overridden to ALO (post-only): a GTC buy modified onto the best ask is refused with "Post only order would have immediately matched", and the original order is still cancelled.

The flag is left out entirely when `alwaysPlace` is `false`, `null` or omitted, as Hyperliquid requires. Any non-boolean value (for example `1` or `"true"`) fails the modify before anything is signed instead of being silently dropped. The low-level `HLModifyAction` and `HLBatchModifyAction` types gain the matching optional `a: true` field, kept last in the signed key order.

Docs now say that a modify gives the order a new order id, which the result does not carry: a successful modify returns only `{"status":"ok","response":{"type":"default"}}`, so the result still reports `status: "resting"` with the original id. Refetch open orders and fills to see the new order or a fill.
