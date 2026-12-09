// ---------------------------------------------------------------------------
// Canonical decimal strings on the order wire.
//
// Hyperliquid refuses orders whose price `p`, size `s` or trigger price
// `triggerPx` is not a canonical decimal: digits with no leading zero (a
// single "0" is fine), an optional fraction with no trailing zero, no trailing
// ".", no sign, no exponent, no whitespace. These tests pin every path that
// puts such a string into a signed action.
// ---------------------------------------------------------------------------

import DecimalJS from "decimal.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HIP4Auth } from "../../src/adapter/hyperliquid/auth";
import type { HIP4Client } from "../../src/adapter/hyperliquid/client";
import {
  canonicalDecimal,
  NonCanonicalDecimalError,
} from "../../src/adapter/hyperliquid/decimal";
import {
  formatOutcomePrice,
  stripZeros,
} from "../../src/adapter/hyperliquid/pricing";
import {
  bytesToHex,
  createL1ActionHash,
  sortBatchModifyAction,
  sortModifyAction,
  sortOrderAction,
  sortUserOutcomeAction,
} from "../../src/adapter/hyperliquid/signing";
import { HIP4TradingAdapter } from "../../src/adapter/hyperliquid/trading";
import { HIP4WalletAdapter } from "../../src/adapter/hyperliquid/wallet";
import type {
  HIP4Signer,
  HLOrderWire,
} from "../../src/adapter/hyperliquid/types";
import { NonCanonicalDecimalError as PublicError } from "../../src/index";

/** Pinned hash of an order with p "0.5" and s "11.5"; changes only if the wire changes. */
const GOLDEN_ORDER_HASH = "0xb375c77a245133b6115a9c2d0ddb43b054585733549cbf2abc560c14874c6fd0";

const CANONICAL = /^(0|[1-9]\d*)(\.\d*[1-9])?$/;

/** Inputs that are numbers in an unambiguous non-canonical spelling. */
const NORMALISED: ReadonlyArray<readonly [string, string]> = [
  ["0011.11", "11.11"],
  ["00", "0"],
  ["000.5", "0.5"],
  [".5", "0.5"],
  ["+5", "5"],
  ["+0.25", "0.25"],
  ["-0", "0"],
  ["-0.0", "0"],
  ["-.0", "0"],
  ["1.", "1"],
  ["1.0", "1"],
  ["12.3400", "12.34"],
  ["0.000", "0"],
  ["0", "0"],
  ["5", "5"],
  ["0.65", "0.65"],
  ["1e21", "1000000000000000000000"],
  ["1E+21", "1000000000000000000000"],
  ["1.5e3", "1500"],
  ["1.5E-3", "0.0015"],
  ["1e-7", "0.0000001"],
  ["123.456e-2", "1.23456"],
  ["0.00012e4", "1.2"],
  ["5e0", "5"],
  ["1e-05", "0.00001"],
  ["2.5e100", "25" + "0".repeat(99)],
];

/** Inputs that are not a non-negative decimal number at all. */
const REJECTED: readonly string[] = [
  "",
  " ",
  " 1.5",
  "1.5 ",
  "\t1",
  "1\n",
  "1,5",
  "1,000.5",
  "1.2.3",
  "..5",
  ".",
  "+",
  "-",
  "+-1",
  "e5",
  "1e",
  "1e+",
  "1e2.5",
  "NaN",
  "Infinity",
  "-Infinity",
  "abc",
  "0x10",
  "1_000",
  "-5",
  "-0.1",
  "-1e-7",
  "1e5000",
];

describe("canonicalDecimal", () => {
  it.each(NORMALISED)("normalises %j to %j", (input, expected) => {
    expect(canonicalDecimal(input, "size")).toBe(expected);
  });

  it.each(REJECTED.map((v) => [v]))("rejects %j", (input) => {
    expect(() => canonicalDecimal(input, "size")).toThrow(
      NonCanonicalDecimalError,
    );
  });

  it("names the field and the value in the error", () => {
    let caught: unknown;
    try {
      canonicalDecimal("1,5", "price");
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NonCanonicalDecimalError);
    const err = caught as NonCanonicalDecimalError;
    expect(err.name).toBe("NonCanonicalDecimalError");
    expect(err.field).toBe("price");
    expect(err.value).toBe("1,5");
    expect(err.message).toContain("price");
    expect(err.message).toContain("1,5");
  });

  it("is exported from the package entry point", () => {
    expect(PublicError).toBe(NonCanonicalDecimalError);
  });

  it("handles long runs of zeros in linear time", () => {
    const zeros = "0".repeat(100_000);
    expect(canonicalDecimal(zeros + "1." + "5" + zeros, "size")).toBe("1.5");
    expect(() => canonicalDecimal(zeros + "x", "size")).toThrow(
      NonCanonicalDecimalError,
    );
  });

  it("never emits a non-canonical string for numbers JavaScript prints", () => {
    // Mulberry32, seeded, so a failure is reproducible.
    let s = 0x5eed;
    const rand = (): number => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < 5_000; i++) {
      const magnitude = Math.floor(rand() * 60) - 30;
      const n = rand() * 10 ** magnitude;
      const spellings = [
        String(n),
        n.toFixed(Math.floor(rand() * 21)),
        n.toPrecision(1 + Math.floor(rand() * 21)),
        n.toExponential(Math.floor(rand() * 21)),
      ];
      for (const text of spellings) {
        const out = canonicalDecimal(text, "size");
        expect(out, text).toMatch(CANONICAL);
        expect(new DecimalJS(out).eq(new DecimalJS(text)), text).toBe(true);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Signing paths
// ---------------------------------------------------------------------------

function wire(overrides: Partial<HLOrderWire> = {}): HLOrderWire {
  return {
    a: 100_010,
    b: true,
    p: "0.5",
    s: "10",
    r: false,
    t: { limit: { tif: "Gtc" } },
    ...overrides,
  };
}

function triggerWire(triggerPx: string): HLOrderWire {
  return wire({ t: { trigger: { isMarket: true, triggerPx, tpsl: "tp" } } });
}

function triggerPxOf(w: HLOrderWire): string {
  if (!("trigger" in w.t)) throw new Error("not a trigger order");
  return w.t.trigger.triggerPx;
}

function orderAction(orders: HLOrderWire[]) {
  return { type: "order" as const, orders, grouping: "na" as const };
}

describe("order signing canonicalises p, s and triggerPx", () => {
  describe.each(NORMALISED)("%j", (input, expected) => {
    it("order p / s / triggerPx", () => {
      const sorted = sortOrderAction(
        orderAction([wire({ p: input }), wire({ s: input }), triggerWire(input)]),
      );
      expect(sorted.orders[0].p).toBe(expected);
      expect(sorted.orders[1].s).toBe(expected);
      expect(triggerPxOf(sorted.orders[2])).toBe(expected);
    });

    it("modify p / s / triggerPx", () => {
      expect(
        sortModifyAction({ type: "modify", oid: 1, order: wire({ p: input }) })
          .order.p,
      ).toBe(expected);
      expect(
        sortModifyAction({ type: "modify", oid: 1, order: wire({ s: input }) })
          .order.s,
      ).toBe(expected);
      expect(
        triggerPxOf(
          sortModifyAction({ type: "modify", oid: 1, order: triggerWire(input) })
            .order,
        ),
      ).toBe(expected);
    });

    it("batchModify p / s / triggerPx", () => {
      const sorted = sortBatchModifyAction({
        type: "batchModify",
        modifies: [
          { oid: 1, order: wire({ p: input }) },
          { oid: 2, order: wire({ s: input }) },
          { oid: 3, order: triggerWire(input) },
        ],
      });
      expect(sorted.modifies[0].order.p).toBe(expected);
      expect(sorted.modifies[1].order.s).toBe(expected);
      expect(triggerPxOf(sorted.modifies[2].order)).toBe(expected);
    });

    it("userOutcome amounts", () => {
      const split = sortUserOutcomeAction({
        type: "userOutcome",
        splitOutcome: { outcome: 1, amount: input },
      });
      const merge = sortUserOutcomeAction({
        type: "userOutcome",
        mergeOutcome: { outcome: 1, amount: input },
      });
      const mergeQ = sortUserOutcomeAction({
        type: "userOutcome",
        mergeQuestion: { question: 1, amount: input },
      });
      const negate = sortUserOutcomeAction({
        type: "userOutcome",
        negateOutcome: { question: 1, outcome: 1, amount: input },
      });
      expect("splitOutcome" in split && split.splitOutcome.amount).toBe(expected);
      expect("mergeOutcome" in merge && merge.mergeOutcome.amount).toBe(expected);
      expect("mergeQuestion" in mergeQ && mergeQ.mergeQuestion.amount).toBe(
        expected,
      );
      expect("negateOutcome" in negate && negate.negateOutcome.amount).toBe(
        expected,
      );
    });
  });

  describe.each(REJECTED.map((v) => [v]))("%j", (input) => {
    it("order p / s / triggerPx throw", () => {
      expect(() => sortOrderAction(orderAction([wire({ p: input })]))).toThrow(
        NonCanonicalDecimalError,
      );
      expect(() => sortOrderAction(orderAction([wire({ s: input })]))).toThrow(
        NonCanonicalDecimalError,
      );
      expect(() => sortOrderAction(orderAction([triggerWire(input)]))).toThrow(
        NonCanonicalDecimalError,
      );
    });

    it("modify and batchModify throw", () => {
      expect(() =>
        sortModifyAction({ type: "modify", oid: 1, order: wire({ s: input }) }),
      ).toThrow(NonCanonicalDecimalError);
      expect(() =>
        sortBatchModifyAction({
          type: "batchModify",
          modifies: [{ oid: 1, order: triggerWire(input) }],
        }),
      ).toThrow(NonCanonicalDecimalError);
    });

    it("userOutcome amounts throw", () => {
      expect(() =>
        sortUserOutcomeAction({
          type: "userOutcome",
          splitOutcome: { outcome: 1, amount: input },
        }),
      ).toThrow(NonCanonicalDecimalError);
      expect(() =>
        sortUserOutcomeAction({
          type: "userOutcome",
          negateOutcome: { question: 1, outcome: 1, amount: input },
        }),
      ).toThrow(NonCanonicalDecimalError);
    });
  });

  it("keeps a null userOutcome amount (max amount)", () => {
    const sorted = sortUserOutcomeAction({
      type: "userOutcome",
      mergeOutcome: { outcome: 1, amount: null },
    });
    expect("mergeOutcome" in sorted && sorted.mergeOutcome.amount).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Pricing helpers
// ---------------------------------------------------------------------------

describe("formatOutcomePrice never uses exponent notation", () => {
  it("expands huge prices", () => {
    expect(formatOutcomePrice("1e21")).toBe("1000000000000000000000");
    expect(formatOutcomePrice(1e21)).toBe("1000000000000000000000");
    expect(formatOutcomePrice("123456e30")).toBe("12346" + "0".repeat(31));
  });
});

describe("stripZeros", () => {
  it("drops a bare trailing point", () => {
    expect(stripZeros("1.")).toBe("1");
    expect(stripZeros("10.")).toBe("10");
  });
});

// ---------------------------------------------------------------------------
// Trading adapter: the caller's size string reaches the wire canonical
// ---------------------------------------------------------------------------

function createMockSigner(): HIP4Signer {
  return {
    getAddress: vi.fn().mockResolvedValue("0xMOCK_ADDRESS"),
    signTypedData: vi.fn().mockResolvedValue({
      r: "0x" + "ab".repeat(32),
      s: "0x" + "cd".repeat(32),
      v: 27,
    }),
  };
}

function createMockClient(): HIP4Client {
  const ok = {
    status: "ok",
    response: {
      type: "order",
      data: { statuses: [{ resting: { oid: 1 } }] },
    },
  };
  return {
    testnet: true,
    placeOrder: vi.fn().mockResolvedValue(ok),
    modifyOrder: vi.fn().mockResolvedValue(ok),
    log: vi.fn(),
  } as unknown as HIP4Client;
}

describe("HIP4TradingAdapter size and price strings", () => {
  let client: HIP4Client;
  let adapter: HIP4TradingAdapter;

  beforeEach(async () => {
    client = createMockClient();
    const auth = new HIP4Auth();
    adapter = new HIP4TradingAdapter(client, auth);
    await auth.initAuth("0xUSER", createMockSigner());
  });

  const base = {
    marketId: "1758",
    outcome: "Yes" as const,
    side: "buy" as const,
    type: "limit" as const,
    price: "0.5",
  };

  function sentOrder(): HLOrderWire {
    const call = (client.placeOrder as ReturnType<typeof vi.fn>).mock.calls.at(
      -1,
    );
    return call![0].orders[0];
  }

  it.each([
    ["0011.11", "11.11"],
    ["+20", "20"],
    ["20.", "20"],
    ["2e1", "20"],
    ["020.50", "20.5"],
  ])("size %j goes on the wire as %j", async (amount, expected) => {
    const res = await adapter.placeOrder({ ...base, amount });
    expect(res.success).toBe(true);
    expect(sentOrder().s).toBe(expected);
  });

  it.each([
    ["00.5", "0.5"],
    [".5", "0.5"],
    ["+0.5", "0.5"],
  ])("price %j goes on the wire as %j", async (price, expected) => {
    const res = await adapter.placeOrder({ ...base, price, amount: "20" });
    expect(res.success).toBe(true);
    expect(sentOrder().p).toBe(expected);
  });

  it.each(["", " 20", "2,5", "20..", "-20", "NaN"])(
    "refuses size %j without signing",
    async (amount) => {
      const res = await adapter.placeOrder({ ...base, amount });
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/size/);
      expect(client.placeOrder).not.toHaveBeenCalled();
    },
  );

  it.each(["0", "-0", "0.000"])(
    "refuses a zero size %j without signing",
    async (amount) => {
      const res = await adapter.placeOrder({
        ...base,
        amount,
        skipMinNotionalCheck: true,
      });
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/size/);
      expect(client.placeOrder).not.toHaveBeenCalled();
    },
  );

  it.each(["", "0,5", "-0.5", "abc"])(
    "refuses price %j without signing",
    async (price) => {
      const res = await adapter.placeOrder({ ...base, price, amount: "20" });
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/price/);
      expect(client.placeOrder).not.toHaveBeenCalled();
    },
  );

  it("refuses a zero price even when the notional check is skipped", async () => {
    const res = await adapter.placeOrder({
      ...base,
      price: "0",
      amount: "20",
      skipMinNotionalCheck: true,
    });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/price/);
    expect(client.placeOrder).not.toHaveBeenCalled();
  });

  it("keeps a bad entry in a batch on that entry only", async () => {
    const res = await adapter.placeOrders([
      { ...base, amount: "1,5" },
      { ...base, amount: "020" },
    ]);
    expect(res.results[0].success).toBe(false);
    expect(res.results[0].error).toMatch(/size/);
    expect(res.results[1].success).toBe(true);
    expect(sentOrder().s).toBe("20");
  });

  it("canonicalises the size of a modify", async () => {
    const res = await adapter.modifyOrder({
      ...base,
      orderId: "7",
      amount: "0020.0",
    });
    expect(res.success).toBe(true);
    const call = (client.modifyOrder as ReturnType<typeof vi.fn>).mock.calls.at(
      -1,
    );
    expect(call![0].order.s).toBe("20");
  });
});

// ---------------------------------------------------------------------------
// Review follow-up
// ---------------------------------------------------------------------------

describe("canonicalDecimal exponent guard", () => {
  it("accepts an exponent of 1000 and refuses 1001", () => {
    expect(canonicalDecimal("1e1000", "size")).toBe("1" + "0".repeat(1000));
    expect(canonicalDecimal("1e-1000", "size")).toBe(
      "0." + "0".repeat(999) + "1",
    );
    expect(() => canonicalDecimal("1e1001", "size")).toThrow(
      NonCanonicalDecimalError,
    );
    expect(() => canonicalDecimal("1e-1001", "size")).toThrow(
      NonCanonicalDecimalError,
    );
  });

  it("checks the exponent bound before the value, so a zero mantissa does not bypass it", () => {
    expect(() => canonicalDecimal("0e999999999", "size")).toThrow(
      NonCanonicalDecimalError,
    );
    expect(canonicalDecimal("-0e5", "size")).toBe("0");
    expect(canonicalDecimal("0e1000", "size")).toBe("0");
  });

  it("is exported from the package entry point", async () => {
    const root = await import("../../src/index");
    expect(root.canonicalDecimal).toBe(canonicalDecimal);
  });
});

describe("a normalised input signs identically to its canonical form", () => {
  it("size '0011.50' hashes the same as '11.5'", () => {
    const hash = (s: string) =>
      bytesToHex(
        createL1ActionHash({
          action: sortOrderAction(orderAction([wire({ s, p: ".5" })])),
          nonce: 1_700_000_000_000,
        }),
      );
    const canonical = hash("11.5");
    expect(hash("0011.50")).toBe(canonical);
    expect(hash("+1.15e1")).toBe(canonical);
    expect(canonical).toBe(GOLDEN_ORDER_HASH);
  });
});

describe("HIP4TradingAdapter edge cases", () => {
  let client: HIP4Client;
  let adapter: HIP4TradingAdapter;

  beforeEach(async () => {
    client = createMockClient();
    const auth = new HIP4Auth();
    adapter = new HIP4TradingAdapter(client, auth);
    await auth.initAuth("0xUSER", createMockSigner());
  });

  it("refuses a limit order with no price", async () => {
    const res = await adapter.placeOrder({
      marketId: "1758",
      outcome: "Yes",
      side: "buy",
      type: "limit",
      amount: "20",
      skipMinNotionalCheck: true,
    });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/price must be above zero/);
    expect(client.placeOrder).not.toHaveBeenCalled();
  });

  it("ignores a garbage price on a market order", async () => {
    const res = await adapter.placeOrder({
      marketId: "1758",
      outcome: "Yes",
      side: "buy",
      type: "market",
      price: "not a price",
      amount: "20",
    });
    expect(res.success).toBe(true);
    const call = (client.placeOrder as ReturnType<typeof vi.fn>).mock.calls.at(
      -1,
    );
    expect(call![0].orders[0].p).toBe("0.99999");
  });

  it("resolves (does not reject) with a failed result for a garbage size", async () => {
    await expect(
      adapter.placeOrder({
        marketId: "1758",
        outcome: "Yes",
        side: "buy",
        type: "limit",
        price: "0.5",
        amount: "1,5",
      }),
    ).resolves.toMatchObject({ success: false });
  });
});

describe("userOutcome methods", () => {
  let client: HIP4Client;
  let adapter: HIP4TradingAdapter;

  beforeEach(async () => {
    client = {
      testnet: true,
      submitUserSignedAction: vi.fn().mockResolvedValue({ status: "ok" }),
      log: vi.fn(),
    } as unknown as HIP4Client;
    const auth = new HIP4Auth();
    adapter = new HIP4TradingAdapter(client, auth);
    await auth.initAuth("0xUSER", createMockSigner());
  });

  it("refuses a bad amount with a failed result", async () => {
    const res = await adapter.splitOutcome({ outcome: 1, amount: "1,5" });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/amount/);
    expect(client.submitUserSignedAction).not.toHaveBeenCalled();
  });

  it.each(["0", "-0", "0.00"])("refuses a zero amount %j", async (amount) => {
    const res = await adapter.splitOutcome({ outcome: 1, amount });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/amount must be above zero/);
    expect(client.submitUserSignedAction).not.toHaveBeenCalled();
  });

  it("sends a normalised amount", async () => {
    const res = await adapter.splitOutcome({ outcome: 1, amount: "005.50" });
    expect(res.success).toBe(true);
    const call = (
      client.submitUserSignedAction as ReturnType<typeof vi.fn>
    ).mock.calls.at(-1);
    expect(call![0].splitOutcome.amount).toBe("5.5");
  });

  it("still sends a null (max) merge amount", async () => {
    const res = await adapter.mergeOutcome({ outcome: 1, amount: null });
    expect(res.success).toBe(true);
  });
});

describe("HIP4WalletAdapter spot orders", () => {
  function walletWith() {
    const client = {
      testnet: true,
      fetchSpotAssetCtx: vi
        .fn()
        .mockResolvedValue({ markPx: "1.0", midPx: "1.0" }),
      placeOrder: vi.fn().mockResolvedValue({
        status: "ok",
        response: {
          type: "order",
          data: { statuses: [{ filled: { totalSz: "10", avgPx: "1", oid: 1 } }] },
        },
      }),
    } as unknown as HIP4Client;
    const signer = createMockSigner();
    const auth = { getSigner: () => signer } as unknown as HIP4Auth;
    return { client, wallet: new HIP4WalletAdapter(client, auth) };
  }

  const methods = ["buyUsdh", "sellUsdh", "buyHype", "sellHype"] as const;

  describe.each(methods.map((m) => [m]))("%s", (method) => {
    it.each(["", " 10", "1,5", "abc", "-10"])(
      "refuses amount %j with a failed result",
      async (amount) => {
        const { client, wallet } = walletWith();
        const res = await wallet[method](amount);
        expect(res.success).toBe(false);
        expect(res.error).toMatch(/size/);
        expect(client.placeOrder).not.toHaveBeenCalled();
      },
    );

    it.each(["0", "-0", "0.000"])(
      "refuses a zero amount %j",
      async (amount) => {
        const { client, wallet } = walletWith();
        const res = await wallet[method](amount);
        expect(res.success).toBe(false);
        expect(res.error).toMatch(/size must be above zero/);
        expect(client.placeOrder).not.toHaveBeenCalled();
      },
    );

    it("sends a normalised amount", async () => {
      const { client, wallet } = walletWith();
      const res = await wallet[method]("0010.50");
      expect(res.success).toBe(true);
      const call = (client.placeOrder as ReturnType<typeof vi.fn>).mock.calls.at(
        -1,
      );
      expect(call![0].orders[0].s).toBe("10.5");
    });
  });
});
