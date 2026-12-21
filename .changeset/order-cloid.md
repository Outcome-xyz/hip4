---
"@outcome.xyz/hip4": minor
---

Add an optional `cloid` (Hyperliquid client order id) to `PredictionOrderParams` (`placeOrder` and each `placeOrders` entry) and `PredictionModifyParams` (`modifyOrder`). It must be `0x` followed by exactly 32 hex characters; it is lowercased and sent as `c`, the last key of the order wire after `t`. An invalid `cloid` fails that order before anything is signed: `placeOrder` and `modifyOrder` return a failed result, and `placeOrders` reports it on that entry and still submits the others. When `cloid` is omitted, no `c` key is sent, so existing callers sign byte-identical actions.
