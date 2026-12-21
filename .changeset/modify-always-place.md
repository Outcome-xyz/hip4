---
"@outcome.xyz/hip4": minor
---

Add an optional `alwaysPlace` flag to `modifyOrder`. When set, the modify carries Hyperliquid's `always_place` flag (`a: true`), so the new order is placed even if cancelling the original failed, and a GTC order moved onto the market price can fill straight away instead of being refused as post-only (which also left the original cancelled). The flag is left out entirely when not set, as Hyperliquid requires. The low-level `HLModifyAction` and `HLBatchModifyAction` types gain the matching optional `a: true` field, kept last in the signed key order. Docs now say that a modify gives the order a new order id.
