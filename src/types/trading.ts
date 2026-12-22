/**
 * A sub-builder receiving part of the top builder's fee.
 * Provide exactly one of share or sharePercent.
 */
export interface SubBuilder {
  /** Existing Hyperliquid user address. Lowercased on the wire. */
  address: string;
  /** Raw share in units of 0.001% of the builder fee (50000 = 50%). */
  share?: number;
  /** Share as a percent of the builder fee (25 = 25%). Max precision 0.001. */
  sharePercent?: number;
}

/** Parameters for placing a prediction market order. */
export interface PredictionOrderParams {
  marketId: string;
  outcome: string;
  side: "buy" | "sell";
  type: "market" | "limit";
  /** Required for limit orders. */
  price?: string;
  amount: string;
  timeInForce?: "GTC" | "GTD" | "FOK" | "FAK" | "ALO";
  expiration?: string;
  /**
   * Mark price of the coin (0-1), used for minimum notional validation.
   * When provided, the adapter's configured minOrderNotional floor (see
   * HIP4TradingAdapter's minOrderNotional option, defaulting to the
   * protocol MIN_NOTIONAL) is enforced before submission via getMinShares.
   */
  markPx?: number;
  /**
   * Builder address for referral fees.
   * Will be lowercased  - checksummed addresses are accepted.
   */
  builderAddress?: string;
  /**
   * Builder fee in tenths of a basis point.
   * 0 = no fee. 100 = 0.1%. 1000 = 1.0% (maximum).
   */
  builderFee?: number;
  /**
   * Sub-builders for this order's builder (`builder.s` on the order action).
   * Replaces the adapter list when set, including `[]`. When omitted, the
   * adapter list is used if this order's builder address matches the
   * adapter's, compared in lowercase. A different address sends no `s`.
   * Ref: https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#place-an-order
   */
  subBuilders?: SubBuilder[];
  /**
   * When true, skips the SDK's local minimum-notional and minimum-shares
   * pre-checks. Use for position-closing flows (close, close-all) where
   * the residual notional may be under the configured minimum but
   * Hyperliquid still accepts the order.
   */
  skipMinNotionalCheck?: boolean;
  /**
   * Hyperliquid client order id, sent as `c` on the order wire (last key,
   * after `t`). Must be `0x` followed by exactly 32 hex characters (128
   * bits); it is lowercased before signing. The layout of the id is up to
   * the caller. When omitted or `null`, no `c` key is sent and the signed
   * action is unchanged. An invalid value fails this order before anything is signed.
   */
  cloid?: string | null;
}

/** Result returned by placeOrder. Never throws. Check success/error fields. */
export interface PredictionOrderResult {
  success: boolean;
  orderId?: string;
  status?: string;
  shares?: string;
  /**
   * Average fill price of the filled part, as Hyperliquid returns it.
   * Present only when `status` is `"filled"`.
   */
  avgPx?: string;
  error?: string;
  /**
   * Hyperliquid's own message when the exchange rejects the whole request,
   * for example "User or API Wallet 0x... does not exist.".
   */
  raw?: string;
}

/** Result returned by placeOrders (batch). One entry per input order, index-matched. */
export interface PredictionBatchOrderResult {
  /** True when every individual order succeeded. */
  success: boolean;
  /** Per-order results, indexed to match the input params array. */
  results: PredictionOrderResult[];
}

/** Parameters for cancelling a resting order. */
export interface PredictionCancelParams {
  marketId: string;
  orderId: string;
  /** Optional outcome identifier (e.g. "#5160") to resolve the correct side asset ID. */
  outcome?: string;
}

/**
 * Parameters for modifying an existing resting order. Hyperliquid cancels the
 * original order and places the new one under a new order id. A successful
 * modify returns only `{"status":"ok","response":{"type":"default"}}`, so the
 * result does not carry the new id: it reports `status: "resting"` with the
 * original id. Refetch open orders and fills to see the new order or a fill.
 *
 * Note: HL's modify endpoint only accepts resting limit orders (market orders
 * never rest). `type` is locked to "limit" accordingly.
 */
export interface PredictionModifyParams {
  marketId: string;
  outcome: string;
  /**
   * Exchange order id (oid) of the resting order, as a decimal string. The
   * modify always targets this oid; a `cloid` cannot be used to target the
   * order. `cloid` below only sets the client order id on the new order.
   */
  orderId: string;
  side: "buy" | "sell";
  type: "limit";
  price: string;
  amount: string;
  timeInForce?: "GTC" | "GTD" | "FOK" | "FAK" | "ALO";
  markPx?: number;
  /**
   * Sends Hyperliquid's `always_place` flag with the modify. When true, the
   * new order is placed even if cancelling the original failed, and a GTC
   * order whose new price crosses the book can fill straight away.
   *
   * Without it, Hyperliquid's docs say a GTC replacement's TIF "is overridden
   * to ALO" (post-only). A GTC buy modified onto the best ask is then refused
   * with "Post only order would have immediately matched", and the original
   * order is still cancelled, so the user ends up with no order at all.
   *
   * The result does not show a fill: even when the new order filled, it
   * reports `status: "resting"` with the original id. Refetch open orders and
   * fills after the modify.
   *
   * Risk: the new order is placed even when the order named by `orderId` is
   * no longer open: it filled just before the modify arrived, an earlier edit
   * already replaced it (a stale id or a double tap), or an earlier attempt
   * timed out but landed. The user can then trade more than intended or hold
   * two orders. After any error or timeout, before resending: look for the
   * edited order in open orders (by `cloid` when available, otherwise by
   * price and size) and for fills on that outcome and side newer than the
   * send time (fills carry no `cloid`); if the order is not open, it may have
   * filled. Send a fresh `cloid` on every edit and keep one edit in flight
   * per order.
   *
   * `true` sends the flag; `false`, `null` or omitted sends no `a` key. Any other
   * value (for example `1` or `"true"` from an untyped caller) fails the
   * modify before anything is signed.
   */
  alwaysPlace?: boolean | null;
  /**
   * Hyperliquid client order id, sent as `c` on the order wire (last key,
   * after `t`). Must be `0x` followed by exactly 32 hex characters (128
   * bits); it is lowercased before signing. The layout of the id is up to
   * the caller. When omitted or `null`, no `c` key is sent and the signed
   * action is unchanged. An invalid value fails the modify before anything is signed.
   */
  cloid?: string | null;
}
