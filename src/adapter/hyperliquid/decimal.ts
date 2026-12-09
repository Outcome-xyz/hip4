// ---------------------------------------------------------------------------
// Canonical decimal strings for signed actions.
//
// Hyperliquid refuses orders whose price `p`, size `s` or trigger price
// `triggerPx` is not written as a canonical decimal, and it hashes the
// canonical form when it recovers the signer. Canonical means: digits with no
// leading zero (a single "0" is fine), then optionally "." and digits that do
// not end in "0". No sign, no exponent, no whitespace, no trailing ".".
// Zero is "0".
//
// Everything here works on the text alone, by string slicing. No value ever
// passes through a float, so no precision is lost.
// ---------------------------------------------------------------------------

/**
 * The largest exponent accepted in exponent notation ("1e21"). No price, size
 * or amount comes close; the bound only stops a typo such as "1e999999999"
 * from expanding into a gigabyte of zeros.
 */
const MAX_EXPONENT = 1000;

const MAX_ECHO = 40;

// Sign, integer digits, optional fraction, optional exponent. Each part is a
// plain run of one character class, so matching is linear in the input.
const DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

/**
 * Thrown by `canonicalDecimal` when a price, size, trigger price or amount is
 * not a non-negative decimal number: empty text, whitespace, a comma, more
 * than one ".", `NaN`, `Infinity`, a negative value other than zero, or an
 * exponent beyond ±1000.
 *
 * Unambiguous spellings of a number (`"0011.5"`, `".5"`, `"+5"`, `"1.50"`,
 * `"1e21"`, `"-0"`) are not errors; they are rewritten to the canonical form.
 * The SDK's adapters catch it and return a failed result instead of throwing.
 */
export class NonCanonicalDecimalError extends Error {
  constructor(
    /** The wire field the value was meant for, such as `"price"` or `"size"`. */
    public readonly field: string,
    /** The text that was refused, exactly as given. */
    public readonly value: string,
  ) {
    const shown =
      value.length > MAX_ECHO ? `${value.slice(0, MAX_ECHO)}...` : value;
    super(
      `Invalid ${field} ${JSON.stringify(shown)}: expected a non-negative decimal number such as "12.5"`,
    );
    this.name = "NonCanonicalDecimalError";
  }
}

function trimLeadingZeros(s: string): string {
  let start = 0;
  while (start < s.length && s[start] === "0") start++;
  return s.slice(start);
}

function trimTrailingZeros(s: string): string {
  let end = s.length;
  while (end > 0 && s[end - 1] === "0") end--;
  return s.slice(0, end);
}

/**
 * Rewrite a decimal string into the canonical form the exchange expects.
 *
 * Leading zeros, a missing leading digit, a `+` sign, trailing zeros, a
 * trailing "." and exponent notation are normalised (`"0011.50"` -> `"11.5"`,
 * `".5"` -> `"0.5"`, `"1e21"` -> `"1000000000000000000000"`). Negative zero
 * becomes `"0"`. Use it on any decimal you put into an action you build
 * yourself for `createL1ActionHash`.
 *
 * @param field Names the value in the error, such as `"price"` or `"size"`.
 * @throws {NonCanonicalDecimalError} if `value` is not a decimal number, is
 *   negative and not zero, or has an exponent beyond ±1000.
 */
export function canonicalDecimal(value: string, field: string): string {
  const match = typeof value === "string" ? DECIMAL.exec(value) : null;
  if (!match) throw new NonCanonicalDecimalError(field, String(value));
  const [, sign, intText, fracText = "", expText] = match;
  if (intText === "" && fracText === "") {
    throw new NonCanonicalDecimalError(field, value);
  }

  // Bound the exponent before anything else looks at the value, so a zero
  // mantissa ("0e999999999") cannot slip a huge exponent past the check, and
  // the bound is ±MAX_EXPONENT inclusive whatever the digits are.
  let exponent = 0;
  if (expText !== undefined) {
    const negative = expText[0] === "-";
    const digits = trimLeadingZeros(expText.replace(/^[+-]/, ""));
    if (digits.length > String(MAX_EXPONENT).length) {
      throw new NonCanonicalDecimalError(field, value);
    }
    exponent = digits === "" ? 0 : Number.parseInt(digits, 10);
    if (exponent > MAX_EXPONENT) {
      throw new NonCanonicalDecimalError(field, value);
    }
    if (negative) exponent = -exponent;
  }

  // Move the point by the exponent: all digits, and where the point sits.
  const digits = intText + fracText;
  const point = intText.length + exponent;
  let whole: string;
  let fraction: string;
  if (point <= 0) {
    whole = "";
    fraction = "0".repeat(-point) + digits;
  } else if (point >= digits.length) {
    whole = digits + "0".repeat(point - digits.length);
    fraction = "";
  } else {
    whole = digits.slice(0, point);
    fraction = digits.slice(point);
  }

  whole = trimLeadingZeros(whole) || "0";
  fraction = trimTrailingZeros(fraction);
  const canonical = fraction ? `${whole}.${fraction}` : whole;

  if (sign === "-" && canonical !== "0") {
    throw new NonCanonicalDecimalError(field, value);
  }
  return canonical;
}
