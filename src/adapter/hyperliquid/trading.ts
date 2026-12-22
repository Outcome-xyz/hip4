// ---------------------------------------------------------------------------
// HIP-4 Trading Adapter
//
// Places/cancels orders via the HL exchange endpoint. Orders target
// per-side coins (#<outcomeId><sideIndex>) using standard HL order format.
//
// Asset ID mapping: 100_000_000 + outcomeId * 10 + sideIndex
// ---------------------------------------------------------------------------

import { fixed } from "../../lib/precision/io";
import {
  clamp,
  lt,
  min,
  mul,
  sub,
  toDecimal,
} from "../../lib/precision/primitives";
import type {
  PredictionBatchOrderResult,
  PredictionCancelParams,
  PredictionModifyParams,
  PredictionOrderParams,
  PredictionOrderResult,
  SubBuilder,
} from "../../types/trading";
import type { PredictionTradingAdapter, WalletActionResult } from "../types";
import type { HIP4Auth } from "./auth";
import type { HIP4Client } from "./client";
import { sideAssetId } from "./client";
import { canonicalDecimal, NonCanonicalDecimalError } from "./decimal";
import { formatOutcomePrice, getMinShares, MIN_NOTIONAL } from "./pricing";
import {
  signL1Action,
  sortCancelAction,
  sortModifyAction,
  sortOrderAction,
  sortScheduleCancelAction,
  sortUserOutcomeAction,
} from "./signing";
import { toWireSubBuilders } from "./sub-builders";
import {
  type HLBuilderWire,
  type HLCancelAction,
  type HLCancelResponse,
  type HLModifyAction,
  type HLOrderAction,
  type HLOrderStatus,
  type HLOrderWire,
  type HLScheduleCancelAction,
  type HLSubBuilderWire,
  type HLUserOutcomeAction,
} from "./types";

// ---------------------------------------------------------------------------
// userOutcome action params
// ---------------------------------------------------------------------------

export interface SplitOutcomeParams {
  /** Outcome ID (numeric, matches HL's `outcomeMeta.outcomes[].outcome`). */
  outcome: number;
  /** Amount of quote tokens to split. Decimal string (e.g. "12.5"). */
  amount: string;
}

export interface MergeOutcomeParams {
  outcome: number;
  /** Amount of paired Yes+No shares to merge. `null` means max available. */
  amount: string | null;
}

export interface MergeQuestionParams {
  /** Question ID (numeric, matches HL's `outcomeMeta.questions[].question`). */
  question: number;
  /** Yes-share count to redeem from each member outcome. `null` = max. */
  amount: string | null;
}

export interface NegateOutcomeParams {
  question: number;
  /** Source outcome whose No shares are being converted. */
  outcome: number;
  /** No-share count to convert. */
  amount: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * @deprecated Use {@link formatPrice} from pricing.ts instead.
 */
export function formatPredictionPrice(price: number): string {
  if (price <= 0) return "0";
  let formatted: string;
  if (price >= 1000) {
    formatted = Math.round(price).toString();
  } else if (price >= 10) {
    formatted = price.toFixed(1);
  } else if (price >= 1) {
    formatted = price.toFixed(2);
  } else {
    formatted = price.toFixed(4);
  }
  // `stripZeros` guards on a decimal point being present. Applying the bare
  // /\.?0+$/ here ate the trailing zeros of the integers the >= 1000 branch
  // produces, so "1000" became "1".
  return stripZeros(formatted);
}

/**
 * Hyperliquid client order id: 128 bits as `0x` + 32 hex characters.
 * Ref: https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#place-an-order
 */
const CLOID_RE = /^0x[0-9a-fA-F]{32}$/;

/**
 * Parse an exchange order id. Only a plain non-negative decimal integer
 * string (or number) within the safe integer range is accepted; anything
 * else (a cloid, "123abc", "1e5", "-1", spaces) returns undefined rather
 * than being read as a different oid.
 */
function parseOid(orderId: unknown): number | undefined {
  if (typeof orderId === "number") {
    return Number.isSafeInteger(orderId) && orderId >= 0 ? orderId : undefined;
  }
  if (typeof orderId !== "string" || !/^\d+$/.test(orderId)) return undefined;
  const oid = Number(orderId);
  return Number.isSafeInteger(oid) ? oid : undefined;
}

function mapTif(
  type: PredictionOrderParams["type"],
  tif?: PredictionOrderParams["timeInForce"],
): HLOrderWire["t"] {
  if (type === "market") {
    return { limit: { tif: "FrontendMarket" } };
  }
  switch (tif) {
    case "FOK":
      throw new Error(
        "FOK (Fill-or-Kill) is not supported by Hyperliquid. Use FAK (Fill-and-Kill / IoC) for immediate partial fills, or GTC for resting orders.",
      );
    case "FAK":
      return { limit: { tif: "Ioc" } };
    case "ALO":
      return { limit: { tif: "Alo" } };
    case "GTD":
      throw new Error(
        "GTD (Good-til-Date) is not supported for prediction markets on Hyperliquid. Use GTC for resting orders.",
      );
    case "GTC":
    case undefined:
    default:
      return { limit: { tif: "Gtc" } };
  }
}

function resolveAssetId(marketId: string, outcome: string): number {
  const outcomeId = parseInt(marketId, 10);

  if (outcome.startsWith("#") || outcome.startsWith("+")) {
    const num = outcome.slice(1);
    const sideIndex = parseInt(num.slice(-1), 10);
    if (sideIndex !== 0 && sideIndex !== 1) {
      throw new Error(
        `Invalid sideIndex ${sideIndex} in outcome "${outcome}". Must be 0 or 1.`,
      );
    }
    return sideAssetId(outcomeId, sideIndex);
  }

  const sideMatch = /(\d)$/.exec(outcome);
  if (sideMatch?.[1]) {
    const sideIndex = parseInt(sideMatch[1], 10);
    if (sideIndex > 1) {
      return sideAssetId(outcomeId, 0);
    }
    return sideAssetId(outcomeId, sideIndex);
  }

  return sideAssetId(outcomeId, 0);
}

function interpretStatus(
  status: HLOrderStatus,
): Pick<
  PredictionOrderResult,
  "orderId" | "status" | "shares" | "avgPx" | "error"
> {
  if ("filled" in status) {
    return {
      orderId: String(status.filled.oid),
      status: "filled",
      shares: status.filled.totalSz,
      avgPx: status.filled.avgPx,
    };
  }
  if ("resting" in status) {
    return {
      orderId: String(status.resting.oid),
      status: "resting",
    };
  }
  if ("error" in status) {
    return {
      error: status.error,
      status: "error",
    };
  }
  return { status: "unknown" };
}

/**
 * A rejected request's result. On `status: "err"` Hyperliquid returns its
 * message as a plain string in `response`, kept in `raw`.
 */
function exchangeError(res: { response?: unknown }): PredictionOrderResult {
  return typeof res.response === "string" && res.response.length > 0
    ? {
        success: false,
        error: "Exchange returned non-ok status",
        raw: res.response,
      }
    : { success: false, error: "Exchange returned non-ok status" };
}

// ---------------------------------------------------------------------------
// HIP4TradingAdapter
// ---------------------------------------------------------------------------

const SUB_BUILDERS_REQUIRE_BUILDER = "subBuilders requires builderAddress";
const BATCH_NOT_SUBMITTED =
  "Batch not submitted because another order has invalid builder params";
const BATCH_BUILDER_MISMATCH =
  "A single order action cannot carry more than one builder";

function toBuilderWire(
  address: string,
  fee: number | undefined,
  subBuilders: HLSubBuilderWire[] | undefined,
): HLBuilderWire {
  const builder: HLBuilderWire = { b: address.toLowerCase(), f: fee ?? 0 };
  if (subBuilders) {
    builder.s = subBuilders;
  }
  return builder;
}

function sameBuilder(
  a: HLBuilderWire | undefined,
  b: HLBuilderWire | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.b !== b.b || a.f !== b.f) return false;
  const left = a.s ?? [];
  const right = b.s ?? [];
  if (left.length !== right.length) return false;
  return left.every((sub, i) => sub.b === right[i].b && sub.s === right[i].s);
}

export interface TradingAdapterConfig {
  builderAddress?: string;
  builderFee?: number;
  /** Sub-builders sharing the builder fee. Requires builderAddress. None by default. */
  subBuilders?: SubBuilder[];
  /**
   * Client-side order-notional floor in USD, checked before submission.
   * Must be >= MIN_NOTIONAL (the real Hyperliquid protocol minimum); use
   * this to apply a stricter, business-chosen floor on top of it.
   * Default: MIN_NOTIONAL.
   */
  minOrderNotional?: number;
}

export class HIP4TradingAdapter implements PredictionTradingAdapter {
  private readonly builderAddress?: string;
  private readonly builderFee?: number;
  private readonly subBuilders?: HLSubBuilderWire[];
  private readonly _minOrderNotional: number;

  constructor(
    private readonly client: HIP4Client,
    private readonly auth: HIP4Auth,
    config?: TradingAdapterConfig,
  ) {
    this.builderAddress = config?.builderAddress;
    this.builderFee = config?.builderFee;
    this.subBuilders = toWireSubBuilders(config?.subBuilders);
    if (this.subBuilders && !this.builderAddress) {
      throw new Error(SUB_BUILDERS_REQUIRE_BUILDER);
    }
    this._minOrderNotional = config?.minOrderNotional ?? MIN_NOTIONAL;
    if (
      !Number.isFinite(this._minOrderNotional) ||
      this._minOrderNotional < MIN_NOTIONAL
    ) {
      throw new Error(
        `minOrderNotional (${this._minOrderNotional}) must be a finite number >= the protocol MIN_NOTIONAL (${MIN_NOTIONAL})`,
      );
    }
  }

  /** Effective client-side order-notional floor: MIN_NOTIONAL unless raised by config. */
  get minOrderNotional(): number {
    return this._minOrderNotional;
  }

  private buildOrderWire(
    params: PredictionOrderParams,
  ): { wire: HLOrderWire } | { error: string } {
    const assetId = resolveAssetId(params.marketId, params.outcome);
    const isBuy = params.side === "buy";
    // The caller's text goes on the wire, so it must already be in the
    // canonical form the exchange accepts. Refuse anything that is not a
    // decimal number here, so it fails on this order and is never signed.
    let amount: string;
    let limitPrice: string | undefined;
    try {
      amount = canonicalDecimal(params.amount, "size");
      if (params.type !== "market" && params.price !== undefined) {
        limitPrice = canonicalDecimal(params.price, "price");
      }
    } catch (err: unknown) {
      if (err instanceof NonCanonicalDecimalError) return { error: err.message };
      throw err;
    }
    if (amount === "0") {
      return { error: "Order size must be above zero" };
    }

    // null and undefined both mean "no cloid": no `c` key is sent.
    let cloid: string | undefined;
    if (params.cloid !== undefined && params.cloid !== null) {
      // Check the type first: RegExp.test stringifies its input, so an array
      // holding a valid id would pass and then throw on toLowerCase.
      if (typeof params.cloid !== "string" || !CLOID_RE.test(params.cloid)) {
        return {
          error: `Invalid cloid "${String(params.cloid)}": expected 0x followed by 32 hex characters`,
        };
      }
      cloid = params.cloid.toLowerCase();
    }

    let price: string;
    if (params.type === "market") {
      price = isBuy ? "0.99999" : "0.00001";

      this.client.log(
        "debug",
        `Market order: side=${isBuy ? "buy" : "sell"}, price=${price} (FrontendMarket best-execution)`,
      );
    } else {
      price = formatOutcomePrice(limitPrice ?? "0");
      this.client.log("debug", `Limit order: price=${price}`);

      const numericSize = toDecimal(amount);

      if (params.markPx !== undefined && !params.skipMinNotionalCheck) {
        const minShares = getMinShares(params.markPx, this._minOrderNotional);
        if (numericSize.lt(minShares)) {
          return {
            error: `Size ${numericSize} below minimum ${minShares} shares (markPx=${params.markPx})`,
          };
        }
      }

      const effectiveNotional =
        params.markPx !== undefined
          ? mul(
              amount,
              clamp(
                min(String(params.markPx), sub("1", String(params.markPx))),
                "0.01",
                "1",
              ),
            )
          : mul(price, amount);

      if (
        !params.skipMinNotionalCheck &&
        lt(effectiveNotional, String(this._minOrderNotional))
      ) {
        return {
          error: `Notional $${fixed(effectiveNotional, 2)} below minimum $${this._minOrderNotional}`,
        };
      }

      // The exchange refuses a zero price. Catch it here when the notional
      // check is skipped or the price rounds to zero on the 5-decimal grid.
      if (price === "0") {
        return { error: "Order price must be above zero" };
      }
    }

    return {
      wire: {
        a: assetId,
        b: isBuy,
        p: price,
        s: amount,
        r: false,
        t: mapTif(params.type, params.timeInForce),
        // `c` goes last and only when set, so orders without a cloid sign
        // exactly as before.
        ...(cloid !== undefined ? { c: cloid } : {}),
      },
    };
  }

  /**
   * Fill Hyperliquid's single action-level `builder`. Omitted fields use
   * the adapter config. An explicit `subBuilders` array, including `[]`,
   * is sent as given. The same builder address, ignoring case, still uses
   * the adapter `s`. A different address with no `subBuilders` omits `s`.
   * Throws on invalid sub-builders.
   * Ref: https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#place-an-order
   */
  private resolveOrderBuilder(
    params: PredictionOrderParams,
  ): HLBuilderWire | undefined {
    const address = params.builderAddress ?? this.builderAddress;
    const keepsAdapterBuilder =
      address !== undefined &&
      this.builderAddress !== undefined &&
      address.toLowerCase() === this.builderAddress.toLowerCase();
    let subBuilders: HLSubBuilderWire[] | undefined;
    if (params.subBuilders !== undefined) {
      subBuilders = toWireSubBuilders(params.subBuilders);
    } else if (keepsAdapterBuilder) {
      subBuilders = this.subBuilders;
    }

    if (!address) {
      if (subBuilders) throw new Error(SUB_BUILDERS_REQUIRE_BUILDER);
      return undefined;
    }
    return toBuilderWire(
      address,
      params.builderFee ?? this.builderFee,
      subBuilders,
    );
  }

  async placeOrder(
    params: PredictionOrderParams,
  ): Promise<PredictionOrderResult> {
    const signer = this.auth.getSigner();
    if (!signer) {
      return {
        success: false,
        error: "Not authenticated. Call auth.initAuth() first.",
      };
    }

    const wireResult = this.buildOrderWire(params);
    if ("error" in wireResult) {
      return { success: false, error: wireResult.error };
    }

    let builder: HLBuilderWire | undefined;
    try {
      builder = this.resolveOrderBuilder(params);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Invalid builder params";
      return { success: false, error: message };
    }

    const action: HLOrderAction & { builder?: HLBuilderWire } = {
      type: "order",
      orders: [wireResult.wire],
      grouping: "na",
    };
    if (builder) {
      action.builder = builder;
    }

    const sortedAction = sortOrderAction(action);

    this.client.log("debug", "Order wire", wireResult.wire);

    try {
      const nonce = Date.now();
      const signature = await signL1Action({
        signer,
        action: sortedAction,
        nonce,
        isTestnet: this.client.testnet,
      });

      const res = await this.client.placeOrder(
        sortedAction,
        nonce,
        signature,
        null,
      );

      if (res.status !== "ok" || !res.response) {
        return exchangeError(res);
      }

      const firstStatus = res.response.data.statuses[0];
      if (!firstStatus) {
        return { success: false, error: "No order status returned" };
      }

      const result = interpretStatus(firstStatus);
      return {
        success: !result.error,
        ...result,
      };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Unknown order error";
      return { success: false, error: message };
    }
  }

  async placeOrders(
    params: PredictionOrderParams[],
  ): Promise<PredictionBatchOrderResult> {
    if (params.length === 0) {
      return { success: true, results: [] };
    }

    const signer = this.auth.getSigner();
    if (!signer) {
      return {
        success: false,
        results: params.map(() => ({
          success: false,
          error: "Not authenticated. Call auth.initAuth() first.",
        })),
      };
    }

    // Hyperliquid puts one `builder` on the order action, not on each order.
    // A wire failure stays on that entry. An invalid builder, or orders that
    // do not resolve to the same builder, is not signed.
    // Ref: https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#place-an-order
    const results: PredictionOrderResult[] = new Array(params.length);
    const validWires: HLOrderWire[] = [];
    const wireToInputIndex: number[] = [];
    const resolvedBuilders: (HLBuilderWire | undefined)[] = [];
    let builderError = false;

    for (let i = 0; i < params.length; i++) {
      const wireResult = this.buildOrderWire(params[i]);
      if ("error" in wireResult) {
        results[i] = { success: false, error: wireResult.error };
        continue;
      }

      let builder: HLBuilderWire | undefined;
      try {
        builder = this.resolveOrderBuilder(params[i]);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Invalid builder params";
        results[i] = { success: false, error: message };
        builderError = true;
        continue;
      }

      wireToInputIndex.push(i);
      validWires.push(wireResult.wire);
      resolvedBuilders.push(builder);
    }

    if (builderError || validWires.length === 0) {
      if (builderError) {
        for (const idx of wireToInputIndex) {
          results[idx] = { success: false, error: BATCH_NOT_SUBMITTED };
        }
      }
      return { success: false, results };
    }

    const builder = resolvedBuilders[0];
    if (
      resolvedBuilders.some((candidate) => !sameBuilder(candidate, builder))
    ) {
      for (const idx of wireToInputIndex) {
        results[idx] = { success: false, error: BATCH_BUILDER_MISMATCH };
      }
      return { success: false, results };
    }

    const action: HLOrderAction & { builder?: HLBuilderWire } = {
      type: "order",
      orders: validWires,
      grouping: "na",
    };

    if (builder) {
      action.builder = builder;
    }

    const sortedAction = sortOrderAction(action);

    this.client.log("debug", `Batch order: ${validWires.length} wires`);

    try {
      const nonce = Date.now();
      const signature = await signL1Action({
        signer,
        action: sortedAction,
        nonce,
        isTestnet: this.client.testnet,
      });

      const res = await this.client.placeOrder(
        sortedAction,
        nonce,
        signature,
        null,
      );

      if (res.status !== "ok" || !res.response) {
        const rejected = exchangeError(res);
        for (const idx of wireToInputIndex) {
          results[idx] = { ...rejected };
        }
        return { success: false, results };
      }

      const statuses = res.response.data.statuses;
      for (let j = 0; j < wireToInputIndex.length; j++) {
        const inputIdx = wireToInputIndex[j];
        const status = statuses[j];
        if (!status) {
          results[inputIdx] = {
            success: false,
            error: "No order status returned",
          };
        } else {
          const interpreted = interpretStatus(status);
          results[inputIdx] = { success: !interpreted.error, ...interpreted };
        }
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Unknown order error";
      for (const idx of wireToInputIndex) {
        results[idx] = { success: false, error: message };
      }
    }

    const allSuccess = results.every((r) => r.success);
    return { success: allSuccess, results };
  }

  async cancelOrder(
    params: PredictionCancelParams[],
  ): Promise<HLCancelResponse> {
    const signer = this.auth.getSigner();
    if (!signer) {
      throw new Error("Not authenticated. Call auth.initAuth() first.");
    }

    if (params.length === 0) {
      throw new Error("cancelOrder requires at least one order to cancel.");
    }

    const cancels = params.map((p) => {
      const assetId = p.outcome
        ? resolveAssetId(p.marketId, p.outcome)
        : sideAssetId(parseInt(p.marketId, 10), 0);
      const oid = parseOid(p.orderId);
      if (oid === undefined) {
        throw new Error(`Invalid orderId "${String(p.orderId)}"`);
      }
      return { a: assetId, o: oid };
    });

    const action: HLCancelAction = {
      type: "cancel",
      cancels,
    };

    const sortedAction = sortCancelAction(action);

    const nonce = Date.now();
    const signature = await signL1Action({
      signer,
      action: sortedAction,
      nonce,
      isTestnet: this.client.testnet,
    });

    return this.client.cancelOrder(sortedAction, nonce, signature, null);
  }

  async modifyOrder(
    params: PredictionModifyParams,
  ): Promise<PredictionOrderResult> {
    const signer = this.auth.getSigner();
    if (!signer) {
      return {
        success: false,
        error: "Not authenticated. Call auth.initAuth() first.",
      };
    }

    // Only a real boolean is accepted: a truthy non-boolean from an untyped
    // caller would otherwise be dropped and the modify sent without the flag.
    // null is treated like undefined (no `a`), as for cloid.
    if (
      params.alwaysPlace !== undefined &&
      params.alwaysPlace !== null &&
      typeof params.alwaysPlace !== "boolean"
    ) {
      return {
        success: false,
        error: `Invalid alwaysPlace "${String(params.alwaysPlace)}": expected true or false`,
      };
    }

    // Reuse buildOrderWire so modify shares the same price/size/notional
    // validation as placeOrder - the wire format is identical.
    const wireResult = this.buildOrderWire({
      marketId: params.marketId,
      outcome: params.outcome,
      side: params.side,
      type: params.type,
      price: params.price,
      amount: params.amount,
      timeInForce: params.timeInForce,
      markPx: params.markPx,
      cloid: params.cloid,
    });
    if ("error" in wireResult) {
      return { success: false, error: wireResult.error };
    }

    const oid = parseOid(params.orderId);
    if (oid === undefined) {
      return {
        success: false,
        error: `Invalid orderId "${String(params.orderId)}": expected the exchange oid as a decimal integer`,
      };
    }

    // `a` (always_place) is set only when true: HL rejects actions hashed
    // with `a: false`, so the key must be absent otherwise.
    const action: HLModifyAction = {
      type: "modify",
      oid,
      order: wireResult.wire,
      ...(params.alwaysPlace === true ? { a: true as const } : {}),
    };
    const sortedAction = sortModifyAction(action);

    this.client.log("debug", "Modify wire", {
      oid,
      order: wireResult.wire,
      alwaysPlace: sortedAction.a === true,
    });

    try {
      const nonce = Date.now();
      const signature = await signL1Action({
        signer,
        action: sortedAction,
        nonce,
        isTestnet: this.client.testnet,
      });

      const res = await this.client.modifyOrder(
        sortedAction,
        nonce,
        signature,
        null,
      );

      if (res.status !== "ok") {
        // HL returns the rejection reason as a plain string in `response`
        // on top-level errors (e.g. "Price would cross book"). Surface it
        // so users see something actionable instead of a generic string.
        const errorMsg =
          typeof res.response === "string"
            ? res.response
            : "Exchange returned non-ok status";
        return { success: false, error: errorMsg };
      }

      // Modify's success response shape is looser than placeOrder: HL
      // usually returns just `{status: "ok", response: {type: "default"}}`
      // with no statuses. The exchange still gives the modified order a NEW
      // oid, which this response does not carry; the original oid returned
      // below is only a placeholder, so read the new oid from open orders.
      // Structured responses only - string responses on success are not a
      // thing HL sends.
      const structured =
        res.response && typeof res.response !== "string" ? res.response : null;
      const firstStatus = structured?.data?.statuses?.[0];
      if (!firstStatus) {
        return {
          success: true,
          orderId: String(oid),
          status: "resting",
        };
      }

      const result = interpretStatus(firstStatus);
      return {
        success: !result.error,
        ...result,
      };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Unknown modify error";
      return { success: false, error: message };
    }
  }

  // -------------------------------------------------------------------------
  // userOutcome share-conversion actions
  //
  // All four variants share the same envelope (`type: "userOutcome"`) and use
  // L1 agent signing - same authority as orders, so an active agent is
  // required. They affect the user's spot balances directly (no order book).
  // -------------------------------------------------------------------------

  /** Split X quote tokens into X Yes + X No shares of one outcome. */
  async splitOutcome(params: SplitOutcomeParams): Promise<WalletActionResult> {
    return this.submitUserOutcomeAction({
      type: "userOutcome",
      splitOutcome: { outcome: params.outcome, amount: params.amount },
    });
  }

  /** Merge X Yes + X No shares of one outcome back into X quote tokens. */
  async mergeOutcome(params: MergeOutcomeParams): Promise<WalletActionResult> {
    return this.submitUserOutcomeAction({
      type: "userOutcome",
      mergeOutcome: { outcome: params.outcome, amount: params.amount },
    });
  }

  /** Merge X Yes shares from every outcome of a question into X quote tokens. */
  async mergeQuestion(
    params: MergeQuestionParams,
  ): Promise<WalletActionResult> {
    return this.submitUserOutcomeAction({
      type: "userOutcome",
      mergeQuestion: { question: params.question, amount: params.amount },
    });
  }

  /**
   * Convert X No shares of one outcome into X Yes shares of every *other*
   * outcome belonging to the same question (including the fallback). The
   * wire sub-key is `negateOutcome` - confirmed against HL's own testnet
   * "Convert Outcomes" UI; their docs body's `negateQuestion` is a typo.
   */
  async negateOutcome(
    params: NegateOutcomeParams,
  ): Promise<WalletActionResult> {
    return this.submitUserOutcomeAction({
      type: "userOutcome",
      negateOutcome: {
        question: params.question,
        outcome: params.outcome,
        amount: params.amount,
      },
    });
  }

  private async submitUserOutcomeAction(
    action: HLUserOutcomeAction,
  ): Promise<WalletActionResult> {
    const signer = this.auth.getSigner();
    if (!signer) {
      return {
        success: false,
        error: "Not authenticated. Call auth.initAuth() first.",
      };
    }

    try {
      const sorted = sortUserOutcomeAction(action);
      if (userOutcomeAmount(sorted) === "0") {
        return { success: false, error: "Outcome amount must be above zero" };
      }
      const nonce = Date.now();
      this.client.log("debug", "userOutcome action wire", sorted);
      const signature = await signL1Action({
        signer,
        action: sorted,
        nonce,
        isTestnet: this.client.testnet,
      });

      const res = await this.client.submitUserSignedAction(
        sorted as unknown as Record<string, unknown>,
        nonce,
        signature,
      );

      if (res.status === "ok") return { success: true };

      let errorMsg = "User outcome action failed";
      if (typeof res.response === "string") {
        errorMsg = res.response;
      } else if (
        res.response &&
        typeof res.response === "object" &&
        !Array.isArray(res.response)
      ) {
        const obj = res.response as Record<string, unknown>;
        if (typeof obj.error === "string") errorMsg = obj.error;
      }
      return { success: false, error: errorMsg };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Unknown user outcome error";
      return { success: false, error: message };
    }
  }

  // -------------------------------------------------------------------------
  // scheduleCancel - HL "dead-man's switch"
  //
  // Registers a future timestamp at which HL cancels every open order from
  // this agent. Per-agent, not per-order: a new schedule replaces the
  // previous one. Pass `null` to clear an existing schedule.
  //
  // Use case: arm 1h before a HIP-4 market's settlement so resting limits
  // never sit through the auction unprotected.
  // -------------------------------------------------------------------------

  async scheduleCancel(time: number | null): Promise<WalletActionResult> {
    const signer = this.auth.getSigner();
    if (!signer) {
      return {
        success: false,
        error: "Not authenticated. Call auth.initAuth() first.",
      };
    }

    try {
      const action: HLScheduleCancelAction = {
        type: "scheduleCancel",
        time,
      };
      const sorted = sortScheduleCancelAction(action);
      const nonce = Date.now();
      this.client.log("debug", "scheduleCancel action wire", sorted);
      const signature = await signL1Action({
        signer,
        action: sorted,
        nonce,
        isTestnet: this.client.testnet,
      });

      const res = await this.client.submitUserSignedAction(
        sorted as unknown as Record<string, unknown>,
        nonce,
        signature,
      );

      if (res.status === "ok") return { success: true };

      let errorMsg = "scheduleCancel failed";
      if (typeof res.response === "string") {
        errorMsg = res.response;
      } else if (
        res.response &&
        typeof res.response === "object" &&
        !Array.isArray(res.response)
      ) {
        const obj = res.response as Record<string, unknown>;
        if (typeof obj.error === "string") errorMsg = obj.error;
      }
      return { success: false, error: errorMsg };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Unknown scheduleCancel error";
      return { success: false, error: message };
    }
  }
}

/** The canonical amount of a sorted userOutcome action; null means "max". */
function userOutcomeAmount(action: HLUserOutcomeAction): string | null {
  if ("splitOutcome" in action) return action.splitOutcome.amount;
  if ("mergeOutcome" in action) return action.mergeOutcome.amount;
  if ("mergeQuestion" in action) return action.mergeQuestion.amount;
  return action.negateOutcome.amount;
}
