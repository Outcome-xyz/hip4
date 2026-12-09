---
"@outcome.xyz/hip4": minor
---

Send only canonical decimal strings in orders. Hyperliquid now refuses an order whose price `p`, size `s` or trigger price `triggerPx` is not a canonical decimal (no leading or trailing zeros, no trailing `.`, no sign, no exponent, no whitespace). Every order, batch order, modify, batch modify, spot order and `userOutcome` amount is now rewritten into that form before signing: `"0011.50"` becomes `"11.5"`, `".5"` becomes `"0.5"`, `"+5"` becomes `"5"`, `"-0"` becomes `"0"` and `"1e21"` becomes plain digits, with no float conversion.

Text that is not a non-negative decimal number at all (empty, whitespace, a comma, more than one `.`, `NaN`, `Infinity`, a negative value other than zero) is refused before anything is signed:

- `HIP4TradingAdapter` (`placeOrder`, `placeOrders`, `modifyOrder`, `splitOutcome`, `mergeOutcome`, `mergeQuestion`, `negateOutcome`) and `HIP4WalletAdapter` (`buyUsdh`, `sellUsdh`, `buyHype`, `sellHype`) return a failed result (`success: false`) whose `error` names the field. In a batch the failure stays on that order.
- The same adapters also refuse a zero size, a zero limit price (including a limit order with no price), and a zero `userOutcome` amount. A `null` (max) merge amount is still sent.
- **Behaviour change:** a limit order or modify with a garbage price or size used to reject the returned promise (the value was parsed outside the adapter's error handling). It now resolves with `success: false`. Callers that relied on `catch` must check the result. Spot orders and `userOutcome` actions with such input used to be signed and sent for the exchange to reject; they now fail locally too.

New exports: `canonicalDecimal(value, field)`, for callers who build their own actions for `createL1ActionHash`, and the `NonCanonicalDecimalError` it throws (`field`, `value`). This is a minor release because inputs that used to be sent now fail locally.

Also: `formatOutcomePrice` no longer returns exponent notation for very large prices, and `stripZeros("1.")` now returns `"1"`.
