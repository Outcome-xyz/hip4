---
"@outcome.xyz/hip4": patch
---

`modifyOrder` and `cancelOrder` now accept only a plain non-negative decimal order id within the safe integer range. Previously the id was read with `parseInt`, so a client order id (`0x...`) became oid `0` and `"123abc"` became `123`, and the action was signed and sent. Now `modifyOrder` returns a failed result and `cancelOrder` throws before anything is signed. Valid order ids sign exactly as before.
