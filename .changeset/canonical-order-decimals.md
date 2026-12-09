---
"@outcome.xyz/hip4": minor
---

Send only canonical decimal strings in orders. Hyperliquid now refuses an order whose price `p`, size `s` or trigger price `triggerPx` is not a canonical decimal (no leading or trailing zeros, no trailing `.`, no sign, no exponent, no whitespace). Every order, batch order, modify, batch modify and `userOutcome` amount is now rewritten into that form before signing: `"0011.50"` becomes `"11.5"`, `".5"` becomes `"0.5"`, `"+5"` becomes `"5"` and `"1e21"` becomes plain digits, with no float conversion.

Text that is not a non-negative decimal number at all (empty, whitespace, a comma, more than one `.`, `NaN`, `Infinity`, a negative value) now throws the new exported `NonCanonicalDecimalError` from the signing helpers. `HIP4TradingAdapter` returns it as a failed order result before anything is signed, and also refuses a zero size or zero price. These inputs used to be signed and sent, and the exchange rejected them; this is a minor release because they now fail locally instead.

Also: `formatOutcomePrice` no longer returns exponent notation for very large prices, and `stripZeros("1.")` now returns `"1"`.
