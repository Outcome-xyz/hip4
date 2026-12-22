// ---------------------------------------------------------------------------
// Client order id (cloid) on placeOrder, placeOrders and modifyOrder.
//
// Hyperliquid's order wire is { a, b, p, s, r, t, c? }: the optional `c`
// (a 128-bit hex string) comes last. Without a cloid the key must be absent,
// so existing callers keep signing byte-identical actions.
// Ref: https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#place-an-order
// ---------------------------------------------------------------------------

import { describe, expect, it, vi } from "vitest";
import { HIP4Auth } from "../../src/adapter/hyperliquid/auth";
import type { HIP4Client } from "../../src/adapter/hyperliquid/client";
import {
  createL1ActionHash,
  encodeMsgpack,
  sortBatchModifyAction,
  sortModifyAction,
  sortOrderAction,
} from "../../src/adapter/hyperliquid/signing";
import { HIP4TradingAdapter } from "../../src/adapter/hyperliquid/trading";
import type { HIP4Signer } from "../../src/adapter/hyperliquid/types";
import type {
  PredictionModifyParams,
  PredictionOrderParams,
} from "../../src/types/trading";

const CLOID = "0x0123456789abcdef0123456789abcdef";
const NONCE = 1700000000000;

function toHex(bytes: Uint8Array): string {
  return (
    "0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
  );
}

function hashOf(action: unknown): string {
  return toHex(
    createL1ActionHash({
      action: action as Record<string, unknown>,
      nonce: NONCE,
    }),
  );
}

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

async function setup() {
  const placeOrder = vi.fn().mockImplementation(async (action) => ({
    status: "ok",
    response: {
      type: "order",
      data: {
        statuses: (action as { orders: unknown[] }).orders.map((_, i) => ({
          resting: { oid: 100 + i },
        })),
      },
    },
  }));
  const modifyOrder = vi
    .fn()
    .mockResolvedValue({ status: "ok", response: { type: "default" } });
  const client = {
    testnet: true,
    placeOrder,
    modifyOrder,
    log: vi.fn(),
  } as unknown as HIP4Client;
  const auth = new HIP4Auth();
  await auth.initAuth("0xUSER", createMockSigner());
  const adapter = new HIP4TradingAdapter(client, auth);
  return { adapter, placeOrder, modifyOrder };
}

const ORDER: PredictionOrderParams = {
  marketId: "1758",
  outcome: "Yes",
  side: "buy",
  type: "limit",
  price: "0.5",
  amount: "20",
};

const MODIFY: PredictionModifyParams = {
  orderId: "7",
  marketId: "1758",
  outcome: "Yes",
  side: "buy",
  type: "limit",
  price: "0.5",
  amount: "20",
};

// Hashes of the actions the adapter sent for ORDER / MODIFY before cloid
// support existed (recorded at nonce 1700000000000). They must not move.
const PRE_CHANGE_ORDER_HASH =
  "0x09d055ea256924c53ea8cfb0f94b65935b5cf120787c3f6452c563f156450f8c";
const PRE_CHANGE_MODIFY_HASH =
  "0x7bc352d4b024366d4c36455ff3ad3b22413ab47f1e64bebf9ca65be1d068edc1";

const INVALID_CLOIDS: Array<[string, string]> = [
  ["missing 0x", "0123456789abcdef0123456789abcdef"],
  ["31 hex chars", "0x0123456789abcdef0123456789abcde"],
  ["33 hex chars", "0x0123456789abcdef0123456789abcdef0"],
  ["non-hex char", "0x0123456789abcdef0123456789abcdeg"],
  ["empty string", ""],
  ["uppercase 0X prefix", "0X0123456789abcdef0123456789abcdef"],
];

describe("placeOrder cloid", () => {
  it("sends no c key and an unchanged hash when cloid is omitted", async () => {
    const { adapter, placeOrder } = await setup();
    const res = await adapter.placeOrder(ORDER);
    expect(res.success).toBe(true);
    const action = placeOrder.mock.calls[0][0];
    expect(Object.keys(action.orders[0])).toEqual(["a", "b", "p", "s", "r", "t"]);
    expect(hashOf(action)).toBe(PRE_CHANGE_ORDER_HASH);
  });

  it("puts c last on the order wire, after t", async () => {
    const { adapter, placeOrder } = await setup();
    const res = await adapter.placeOrder({ ...ORDER, cloid: CLOID });
    expect(res.success).toBe(true);
    const wire = placeOrder.mock.calls[0][0].orders[0];
    expect(Object.keys(wire)).toEqual(["a", "b", "p", "s", "r", "t", "c"]);
    expect(wire.c).toBe(CLOID);
  });

  it("changes the hash when a cloid is set", async () => {
    const { adapter, placeOrder } = await setup();
    await adapter.placeOrder({ ...ORDER, cloid: CLOID });
    expect(hashOf(placeOrder.mock.calls[0][0])).not.toBe(PRE_CHANGE_ORDER_HASH);
  });

  it("lowercases an uppercase cloid", async () => {
    const { adapter, placeOrder } = await setup();
    await adapter.placeOrder({ ...ORDER, cloid: CLOID.replace(/[a-f]/g, (c) => c.toUpperCase()) });
    expect(placeOrder.mock.calls[0][0].orders[0].c).toBe(CLOID);
  });

  it.each(INVALID_CLOIDS)(
    "returns a failed result and sends nothing for an invalid cloid (%s)",
    async (_label, cloid) => {
      const { adapter, placeOrder } = await setup();
      const res = await adapter.placeOrder({ ...ORDER, cloid });
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/cloid/i);
      expect(placeOrder).not.toHaveBeenCalled();
    },
  );
});

describe("placeOrders cloid", () => {
  it("reports an invalid cloid on its entry and still submits the others", async () => {
    const { adapter, placeOrder } = await setup();
    const other = "0xffffffffffffffffffffffffffffffff";
    const batch = await adapter.placeOrders([
      { ...ORDER, cloid: CLOID },
      { ...ORDER, cloid: "0x123" },
      { ...ORDER },
      { ...ORDER, cloid: other.toUpperCase().replace("0X", "0x") },
    ]);
    expect(batch.success).toBe(false);
    expect(batch.results[0].success).toBe(true);
    expect(batch.results[1].success).toBe(false);
    expect(batch.results[1].error).toMatch(/cloid/i);
    expect(batch.results[2].success).toBe(true);
    expect(batch.results[3].success).toBe(true);

    expect(placeOrder).toHaveBeenCalledTimes(1);
    const orders = placeOrder.mock.calls[0][0].orders;
    expect(orders).toHaveLength(3);
    expect(orders[0].c).toBe(CLOID);
    expect("c" in orders[1]).toBe(false);
    expect(Object.keys(orders[1])).toEqual(["a", "b", "p", "s", "r", "t"]);
    expect(orders[2].c).toBe(other);
  });
});

describe("modifyOrder cloid", () => {
  it("sends no c key and an unchanged hash when cloid is omitted", async () => {
    const { adapter, modifyOrder } = await setup();
    const res = await adapter.modifyOrder(MODIFY);
    expect(res.success).toBe(true);
    const action = modifyOrder.mock.calls[0][0];
    expect(Object.keys(action.order)).toEqual(["a", "b", "p", "s", "r", "t"]);
    expect(hashOf(action)).toBe(PRE_CHANGE_MODIFY_HASH);
  });

  it("puts c last on the order and a last on the action with alwaysPlace", async () => {
    const { adapter, modifyOrder } = await setup();
    const res = await adapter.modifyOrder({
      ...MODIFY,
      cloid: CLOID.toUpperCase().replace("0X", "0x"),
      alwaysPlace: true,
    });
    expect(res.success).toBe(true);
    const action = modifyOrder.mock.calls[0][0];
    expect(Object.keys(action)).toEqual(["type", "oid", "order", "a"]);
    expect(Object.keys(action.order)).toEqual(["a", "b", "p", "s", "r", "t", "c"]);
    expect(action.order.c).toBe(CLOID);
    expect(action.a).toBe(true);
  });

  it.each(INVALID_CLOIDS)(
    "returns a failed result and sends nothing for an invalid cloid (%s)",
    async (_label, cloid) => {
      const { adapter, modifyOrder } = await setup();
      const res = await adapter.modifyOrder({ ...MODIFY, cloid });
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/cloid/i);
      expect(modifyOrder).not.toHaveBeenCalled();
    },
  );
});

describe("sorters keep c last", () => {
  const WIRE = {
    a: 1,
    b: true,
    p: "0.5",
    s: "10",
    r: false,
    t: { limit: { tif: "Gtc" as const } },
  };

  it("sortOrderAction encodes c as the last wire key", () => {
    // Keys given out of order on purpose.
    const sorted = sortOrderAction({
      type: "order",
      orders: [{ c: CLOID, ...WIRE }],
      grouping: "na",
    });
    expect(Object.keys(sorted.orders[0])).toEqual(["a", "b", "p", "s", "r", "t", "c"]);
    const withC = encodeMsgpack(sortOrderAction({ type: "order", orders: [{ ...WIRE, c: CLOID }], grouping: "na" }));
    const without = encodeMsgpack(sortOrderAction({ type: "order", orders: [WIRE], grouping: "na" }));
    expect(withC.length).toBeGreaterThan(without.length);
  });

  it("sortModifyAction orders the wire then a", () => {
    const sorted = sortModifyAction({ a: true, order: { c: CLOID, ...WIRE }, oid: 7, type: "modify" });
    expect(Object.keys(sorted)).toEqual(["type", "oid", "order", "a"]);
    expect(Object.keys(sorted.order)).toEqual(["a", "b", "p", "s", "r", "t", "c"]);
  });

  it("sortBatchModifyAction keeps c last on each order", () => {
    const sorted = sortBatchModifyAction({
      type: "batchModify",
      modifies: [{ oid: 7, order: { c: CLOID, ...WIRE } }, { oid: 8, order: WIRE }],
    });
    expect(Object.keys(sorted.modifies[0].order)).toEqual(["a", "b", "p", "s", "r", "t", "c"]);
    expect(Object.keys(sorted.modifies[1].order)).toEqual(["a", "b", "p", "s", "r", "t"]);
  });
});

describe("non-string cloid", () => {
  // An array of one valid string passes RegExp.test (it is stringified) but
  // has no toLowerCase; it must fail like any other invalid cloid.
  const bad = [[CLOID], 123] as unknown as string[];

  it.each(bad.map((v) => [JSON.stringify(v), v]))(
    "placeOrder, placeOrders and modifyOrder report %s as an invalid cloid without throwing",
    async (_label, cloid) => {
      const { adapter, placeOrder, modifyOrder } = await setup();
      const single = await adapter.placeOrder({ ...ORDER, cloid });
      expect(single.success).toBe(false);
      expect(single.error).toMatch(/cloid/i);
      const batch = await adapter.placeOrders([{ ...ORDER, cloid }, ORDER]);
      expect(batch.results[0].success).toBe(false);
      expect(batch.results[0].error).toMatch(/cloid/i);
      expect(batch.results[1].success).toBe(true);
      expect(placeOrder).toHaveBeenCalledTimes(1);
      const mod = await adapter.modifyOrder({ ...MODIFY, cloid });
      expect(mod.success).toBe(false);
      expect(mod.error).toMatch(/cloid/i);
      expect(modifyOrder).not.toHaveBeenCalled();
    },
  );
});

describe("null cloid means no cloid", () => {
  const NULL = null as unknown as string;

  it("placeOrder sends no c key and the pre-change hash", async () => {
    const { adapter, placeOrder } = await setup();
    const res = await adapter.placeOrder({ ...ORDER, cloid: NULL });
    expect(res.success).toBe(true);
    const action = placeOrder.mock.calls[0][0];
    expect(Object.keys(action.orders[0])).toEqual(["a", "b", "p", "s", "r", "t"]);
    expect(hashOf(action)).toBe(PRE_CHANGE_ORDER_HASH);
  });

  it("placeOrders sends no c key for a null entry", async () => {
    const { adapter, placeOrder } = await setup();
    const batch = await adapter.placeOrders([{ ...ORDER, cloid: NULL }, { ...ORDER, cloid: CLOID }]);
    expect(batch.success).toBe(true);
    const orders = placeOrder.mock.calls[0][0].orders;
    expect("c" in orders[0]).toBe(false);
    expect(orders[1].c).toBe(CLOID);
  });

  it("modifyOrder sends no c key and the pre-change hash", async () => {
    const { adapter, modifyOrder } = await setup();
    const res = await adapter.modifyOrder({ ...MODIFY, cloid: NULL });
    expect(res.success).toBe(true);
    expect(hashOf(modifyOrder.mock.calls[0][0])).toBe(PRE_CHANGE_MODIFY_HASH);
  });
});

describe("alwaysPlace must be a boolean", () => {
  it.each([1, "true", "false", 0, {}] as unknown as boolean[])(
    "reports alwaysPlace=%j as invalid and signs nothing",
    async (alwaysPlace) => {
      const { adapter, modifyOrder } = await setup();
      const res = await adapter.modifyOrder({ ...MODIFY, alwaysPlace });
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/alwaysPlace/);
      expect(modifyOrder).not.toHaveBeenCalled();
    },
  );

  it("false, undefined and null omit a; true sends it", async () => {
    for (const [alwaysPlace, keys] of [
      [false, ["type", "oid", "order"]],
      [undefined, ["type", "oid", "order"]],
      [null as unknown as boolean, ["type", "oid", "order"]],
      [true, ["type", "oid", "order", "a"]],
    ] as const) {
      const { adapter, modifyOrder } = await setup();
      const res = await adapter.modifyOrder({ ...MODIFY, alwaysPlace });
      expect(res.success).toBe(true);
      expect(Object.keys(modifyOrder.mock.calls[0][0])).toEqual(keys);
    }
  });
});

// Absolute L1 action hashes (msgpack(action) + nonce 1700000000000 + no
// vault) for the new wire shapes. The same actions were hashed and signed
// independently with the Hyperliquid Python SDK 0.24.1
// (hyperliquid.utils.signing.action_hash / sign_l1_action) and with a
// separate Rust implementation; all three gave these hashes. With agent key
// 0x01 repeated 32 times, both reference implementations also gave the
// mainnet signatures noted beside each case.
describe("pinned hashes for cloid and always_place", () => {
  const WIRE = {
    a: 100017580,
    b: true,
    p: "0.5",
    s: "20",
    r: false,
    t: { limit: { tif: "Gtc" as const } },
  };
  const WIRE_C = { ...WIRE, c: CLOID };

  it("order with c", () => {
    // sig (mainnet): r=0xa0093e508343babff14a48bfa65c816c693cf32714d8954e8f51fa07535732e2
    //   s=0x1dbf2f82468c2024ec0f22260866755c963115e8d34ac8a283ba0b3235065219 v=28
    expect(hashOf(sortOrderAction({ type: "order", orders: [WIRE_C], grouping: "na" }))).toBe(
      "0xb86b4223140283e0076a54a0fa8ca82cb1eed87fb299e2250d5a2c913ea5f3e8",
    );
  });

  it("modify with c", () => {
    // sig (mainnet): r=0x201532af36f04d87fcc90b486f670397541cd1a75d7995e54da4908bd49e66e1
    //   s=0x58748b283e9a1ef4b03271034860a8dba0faf7cafd8caf2cd6aa1d6c4816e11b v=27
    expect(hashOf(sortModifyAction({ type: "modify", oid: 7, order: WIRE_C }))).toBe(
      "0xeb2649d7cb7c22bab019534daf0079401f0d486460973ddc7c5948e29952a842",
    );
  });

  it("modify with c and a: true", () => {
    // sig (mainnet): r=0xf539e1bcb19a11385d22f1029c7c155a687c1b7c3dd41f7fd03e3de5d8175806
    //   s=0x3dc49dc44316356e070287df97138b3c47f68c4b38b5683c55e48eac69c18b9c v=28
    expect(hashOf(sortModifyAction({ type: "modify", oid: 7, order: WIRE_C, a: true }))).toBe(
      "0x09df28b4e4362c89e81b8d8d4061d60ef305c6f33ca33f4de55b9d3c32c29e29",
    );
  });

  it("batchModify with a: true (one entry with c, one without)", () => {
    // sig (mainnet): r=0x1ad7fc8bda34cef6fea73c0fc13f4a16f3229661f0261104a06dc38514ae9874
    //   s=0x7690d9c41057cd24e4a28171f44fdc5d22e870c5a3005fb482822a17ba8c13d2 v=28
    expect(
      hashOf(
        sortBatchModifyAction({
          type: "batchModify",
          modifies: [
            { oid: 7, order: WIRE_C },
            { oid: 8, order: WIRE },
          ],
          a: true,
        }),
      ),
    ).toBe("0x617a93ba422cf99fb7fbeac3ed63f56c337719c23b0e74464fb2435b2c2cb9ae");
  });

  it("the adapter's modify with cloid and alwaysPlace signs the pinned action", async () => {
    const { adapter, modifyOrder } = await setup();
    await adapter.modifyOrder({ ...MODIFY, amount: "20", cloid: CLOID, alwaysPlace: true });
    const action = modifyOrder.mock.calls[0][0];
    expect(action.order.a).toBe(WIRE.a);
    expect(hashOf(action)).toBe(
      "0x09df28b4e4362c89e81b8d8d4061d60ef305c6f33ca33f4de55b9d3c32c29e29",
    );
  });
});

// ---------------------------------------------------------------------------
// orderId must be a plain exchange oid. parseInt used to read a cloid as 0
// and "123abc" as 123, so a mistyped id was signed and sent; with
// alwaysPlace that could place a new order while the real one stayed open.
// ---------------------------------------------------------------------------

const BAD_ORDER_IDS = [
  CLOID,
  "123abc",
  "",
  " 123",
  "123 ",
  "-1",
  "1e5",
  "12.9",
  "+5",
  "9007199254740993", // above 2^53
];

describe("modifyOrder orderId validation", () => {
  it.each(BAD_ORDER_IDS)("rejects orderId %j before signing", async (orderId) => {
    const { adapter, modifyOrder } = await setup();
    const res = await adapter.modifyOrder({ ...MODIFY, orderId, alwaysPlace: true });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Invalid orderId/);
    expect(modifyOrder).not.toHaveBeenCalled();
  });

  it("accepts a real oid and signs it as that number", async () => {
    const { adapter, modifyOrder } = await setup();
    const res = await adapter.modifyOrder({ ...MODIFY, orderId: "640154087376" });
    expect(res.success).toBe(true);
    expect(modifyOrder.mock.calls[0][0].oid).toBe(640154087376);
  });

  it("accepts 9007199254740991 (2^53 - 1)", async () => {
    const { adapter, modifyOrder } = await setup();
    const res = await adapter.modifyOrder({ ...MODIFY, orderId: "9007199254740991" });
    expect(res.success).toBe(true);
    expect(modifyOrder.mock.calls[0][0].oid).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe("cancelOrder orderId validation", () => {
  async function cancelSetup() {
    const cancelOrder = vi.fn().mockResolvedValue({ status: "ok" });
    const client = { testnet: true, cancelOrder, log: vi.fn() } as unknown as HIP4Client;
    const auth = new HIP4Auth();
    await auth.initAuth("0xUSER", createMockSigner());
    return { adapter: new HIP4TradingAdapter(client, auth), cancelOrder };
  }

  it.each(BAD_ORDER_IDS)("throws on orderId %j and sends nothing", async (orderId) => {
    const { adapter, cancelOrder } = await cancelSetup();
    await expect(
      adapter.cancelOrder([
        { marketId: "1758", orderId: "5", outcome: "Yes" },
        { marketId: "1758", orderId, outcome: "Yes" },
      ]),
    ).rejects.toThrow(/Invalid orderId/);
    expect(cancelOrder).not.toHaveBeenCalled();
  });

  it("sends a real oid unchanged", async () => {
    const { adapter, cancelOrder } = await cancelSetup();
    await adapter.cancelOrder([{ marketId: "1758", orderId: "640154087376", outcome: "Yes" }]);
    expect(cancelOrder.mock.calls[0][0].cancels[0].o).toBe(640154087376);
  });
});
