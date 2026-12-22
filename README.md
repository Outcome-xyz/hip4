<p align="center">
  <img src="./assets/outcome-icon-light.svg" alt="@outcome.xyz/hip4" />
</p>

<h1 align="center">@outcome.xyz/hip4</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/@outcome.xyz/hip4"><img src="https://img.shields.io/npm/v/@outcome.xyz/hip4.svg" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="zero dependencies" />
  <img src="https://img.shields.io/npm/l/@outcome.xyz/hip4" alt="license" />
</p>

<p align="center">
  <a href="https://docs.outcome.xyz/sdk/introduction">Documentation</a> ·
  <a href="https://docs.outcome.xyz/sdk/quickstart">Quickstart</a> ·
  <a href="https://docs.outcome.xyz/sdk/changelog">Changelog</a>
</p>

---

TypeScript SDK for Hyperliquid HIP-4 prediction markets. Zero runtime dependencies.

## Built for developers

The SDK is structured around a single adapter with typed sub-modules for each domain - events, market data, account state, trading, wallet, and auth. Everything returns typed responses, WebSocket subscriptions return unsubscribe functions, and all signing (L1 agent + EIP-712) is handled internally with no external crypto dependencies.

```bash
pnpm add @outcome.xyz/hip4
```

```typescript
import { createHIP4Adapter } from "@outcome.xyz/hip4";

const hip4 = createHIP4Adapter({ testnet: true });
await hip4.initialize();
```

## Examples

- [`auth-eoa.ts`](examples/auth-eoa.ts) - Agent key approval and auth setup
- [`get-all-markets.ts`](examples/get-all-markets.ts) - Fetch all markets grouped by type
- [`get-multi-outcome.ts`](examples/get-multi-outcome.ts) - Multi-outcome markets with live prices
- [`get-recurring-markets.ts`](examples/get-recurring-markets.ts) - Recurring markets with expiry countdowns
- [`outcome-rewards-get-programme.ts`](examples/outcome-rewards-get-programme.ts) - Programme totals, a wallet's earnings, reward periods, and the leaderboard
- [`place-limit-order.ts`](examples/place-limit-order.ts) - Limit order with price validation
- [`place-market-order.ts`](examples/place-market-order.ts) - Market order with FrontendMarket TIF
- [`stream-prices.ts`](examples/stream-prices.ts) - Stream live prices via WebSocket
- [`usdh-ramp.ts`](examples/usdh-ramp.ts) - End-to-end USDH on/off-ramp via Coinbase + Across
- [`deployer-status.ts`](examples/deployer-status.ts) - Read a deployer's chain state and onboarding checklist (experimental)
- [`deploy-and-settle.ts`](examples/deploy-and-settle.ts) - Register and settle a market as an approved agent (experimental)
- [`multisig-approve-agent.ts`](examples/multisig-approve-agent.ts) - Approve an agent through a 2-of-3 multi-sig master (experimental)
- [`web-showcase/`](examples/web-showcase) - Web page that lists Outcome markets by category and links to outcome.xyz
- [`web-trading/`](examples/web-trading) - Web page with order book, wallet approvals and trading

## API

### `hip4.events`

| Method                           | Description                                                              |
| -------------------------------- | ------------------------------------------------------------------------ |
| `fetchEvents(params?)`           | List events. Filters: `category`, `active`, `limit`, `offset`, `query`   |
| `fetchEvent(eventId)`            | Single event by ID                                                       |
| `fetchCategories()`              | Available categories                                                     |
| `fetchMarkets(params?)`          | Typed HIP-4 markets with optional grouping by type or question           |
| `fetchSettledOutcome(outcomeId)` | Settlement details for a resolved outcome. Returns `null` if not settled |

### `hip4.marketData`

| Method                                            | Description                                   |
| ------------------------------------------------- | --------------------------------------------- |
| `fetchOrderBook(marketId, sideIndex?)`            | L2 snapshot                                   |
| `fetchPrice(marketId)`                            | Both sides, 5s cache                          |
| `fetchTrades(marketId, limit?)`                   | Recent trades                                 |
| `fetchCandles(marketId, interval?, start?, end?)` | OHLCV candles                                 |
| `subscribeOrderBook(marketId, cb)`                | Real-time L2 book                             |
| `subscribePrice(marketId, cb)`                    | Real-time prices                              |
| `subscribeTrades(marketId, cb)`                   | Real-time trades                              |
| `subscribeAllMids(cb)`                            | All mid-prices across every market            |
| `subscribeActiveAssetCtx(coin, cb)`               | Per-spot-coin context (vol, OI, mark)         |
| `subscribeSpotAssetCtxs(cb)`                      | Bulk spot-asset context updates               |
| `subscribePerpAssetCtx(coin, cb)`                 | Per-perp-coin context (mark, oracle, funding) |

### `hip4.account`

| Method                            | Description                                |
| --------------------------------- | ------------------------------------------ |
| `fetchPositions(address)`         | Outcome positions with resolved side names |
| `fetchActivity(address)`          | Fills, last 30 days                        |
| `fetchBalance(address)`           | Spot balances                              |
| `fetchOpenOrders(address)`        | Resting orders                             |
| `subscribePositions(address, cb)` | Polling at 10s                             |

### `hip4.trading`

| Method                  | Description                                                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `placeOrder(params)`    | Place market or limit order. Returns `{ success, orderId?, error? }`                                                        |
| `placeOrders(params[])` | Batch place orders in a single signed request                                                                               |
| `modifyOrder(params)`   | Modify a resting order (price and/or size); new id not in result, refetch orders. `alwaysPlace` sends `always_place`        |
| `cancelOrder(params[])` | Cancel one or more resting orders. Returns `HLCancelResponse`                                                               |
| `scheduleCancel(time)`  | Dead-man's switch - registers a future timestamp at which HL cancels every open order from this agent. Pass `null` to clear |
| `splitOutcome(params)`  | Split X quote tokens into X Yes + X No shares of one outcome                                                                |
| `mergeOutcome(params)`  | Merge X paired Yes+No shares back into X quote tokens                                                                       |
| `mergeQuestion(params)` | Merge X Yes shares from every outcome of a question into X quote tokens                                                     |
| `negateOutcome(params)` | Convert X No shares of one outcome into X Yes shares of every other outcome in the question                                 |

### `hip4.wallet`

| Method                              | Signing  | Description                     |
| ----------------------------------- | -------- | ------------------------------- |
| `setSigner(signer)`                 | -        | Set user wallet for EIP-712 ops |
| `buyUsdh(amount)`                   | L1 agent | Buy USDH on spot                |
| `sellUsdh(amount)`                  | L1 agent | Sell USDH on spot               |
| `transferToSpot(amount)`            | EIP-712  | Perp -> Spot                    |
| `transferToPerps(amount)`           | EIP-712  | Spot -> Perp                    |
| `withdraw({ destination, amount })` | EIP-712  | Withdraw to external address    |
| `usdSend({ destination, amount })`  | EIP-712  | Send to another HL address      |

### `hip4.auth`

| Method                            | Description                                         |
| --------------------------------- | --------------------------------------------------- |
| `initAuth(walletAddress, signer)` | Accepts viem `PrivateKeyAccount` or ethers `Signer` |
| `getAuthStatus()`                 | `"disconnected" \| "pending_approval" \| "ready"`   |
| `clearAuth()`                     | Reset auth state                                    |

### `hip4.deployer` (experimental)

| Method                                       | Signing  | Description                              |
| -------------------------------------------- | -------- | ---------------------------------------- |
| `setSigner(signer)`                          | -        | Agent key, or a leader for multi-sig      |
| `fetchTemplates()`                           | -        | Live `outcomeTemplates` registry          |
| `fetchSnapshot(master)`                      | -        | Venue, stake, agents, multi-sig, limits   |
| `registerStandaloneOutcome({ venue, ... })`  | L1 agent | Deploy a two-sided market from a template |
| `registerQuestion({ venue, ... })`           | L1 agent | Deploy a question and its named outcomes  |
| `registerAndAssociateNamedOutcome({ venue, question, namedOutcome })` | L1 agent | Add a named outcome to a live question |
| `settleOutcome({ outcomeId, settleFraction })` | L1 agent | Settle one outcome (venue read from meta) |
| `settleQuestion({ questionId, winner })`     | L1 agent | Settle every unsettled named outcome      |
| `setSubDeployers({ venue, entries })`        | L1 agent | Grant or revoke sub-deployer variants     |
| `activate(venueName)` / `deactivate()`       | L1 agent | Claim a venue (one-way door)              |
| `approveAgent({ agentAddress, agentName })`  | EIP-712  | Approve an API wallet                     |
| `convertToMultiSigUser(params)`              | EIP-712  | Convert the master to native multi-sig    |
| `setAbstraction({ user, abstraction })`      | EIP-712  | Set the account mode a deployer requires  |
| `stakeDeposit(amount)` / `stakeWithdraw(amount)` | EIP-712 | Move HYPE in and out of staking       |
| `submitMultiSig(params)`                     | EIP-712  | Submit a quorum-signed action as leader   |
| `fetchDeployedOutcomes(venue)`               | -        | Live outcomes of a venue, decoded         |
| `fetchSettlementQueue(master, window)`       | -        | What still owes settlement, worst first   |

See [docs/DEPLOYER.md](docs/DEPLOYER.md) for the architecture, the multi-sig
flow, and the one-way doors.

## Market Types

`fetchMarkets()` classifies every HIP-4 outcome into one of four types:

| Type             | Description                                                | Parsed Fields                                                                                  |
| ---------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `defaultBinary`  | Recurring price markets (BTC > $67250 1d)                  | `underlying`, `targetPrice`, `expiry`, `period`                                                |
| `labelledBinary` | Standalone binary with custom sides (Hypurr vs Usain Bolt) | Custom side labels                                                                             |
| `multiOutcome`   | Grouped under a question, with fallback                    | `questionId`, `questionName`, `isFallback`                                                     |
| `priceBucket`    | Recurring multi-bucket price markets (per-bucket Yes/No)   | `underlying`, `expiry`, `priceThresholds`, `period`, `bucketIndex`, `lowerBound`, `upperBound` |

```typescript
// Filter by type
const binaries = await hip4.events.fetchMarkets({ type: "defaultBinary" });

// Group by type
const grouped = await hip4.events.fetchMarkets({ groupBy: "type" });

// Group multi-outcome by question
const byQuestion = await hip4.events.fetchMarkets({ groupBy: "question" });
```

## Configuration

```typescript
const hip4 = createHIP4Adapter({
  testnet: true,
  // Builder fee - collected on every order placed by this adapter
  builderAddress: "0xYourBuilderAddress",
  builderFee: 100, // 0.1% (tenths of a basis point, 0-1000)
  // Optional: split the builder fee with up to 5 sub-builders. Each takes
  // exactly one of share (0.001% units, 25000 = 25%) or sharePercent.
  subBuilders: [{ address: "0xSubBuilderAddress", sharePercent: 25 }],
  // Client-side order-notional floor in USD, checked before submission. Must
  // be >= the protocol MIN_NOTIONAL; defaults to MIN_NOTIONAL if omitted.
  minOrderNotional: 10,
  logger: (level, msg, data) => console.log(level, msg, data),
  // Optional: hear about WebSocket failures the feed would otherwise hide.
  // `closed` = dropped under live subscriptions (with `code`); `max_reconnect`
  // = gave up after 10 retries (it follows the last `closed`, so count one).
  // `attempts` is 0 on the first drop of an outage. Sync; errors are swallowed.
  onConnectionEvent: ({ reason, code, attempts }) =>
    console.warn("hip4 ws", reason, code, attempts),
});
```

Per-order builder address, fee, and sub-builders can be passed on `placeOrder` and `placeOrders`. Omitted fields use the adapter config. Repeating the adapter builder address, in any case, still uses its sub-builders. A different address with no `subBuilders` sends no `s`. An explicit `subBuilders` list, including `[]`, is sent as given.
`placeOrders` signs one builder for the whole action. An invalid builder, or orders that resolve to different builders, submits nothing.

An optional `cloid` (Hyperliquid client order id) can be passed on `placeOrder`, each `placeOrders` entry, and `modifyOrder`. It must be `0x` followed by 32 hex characters and is lowercased; it is sent as `c`, the last key of the order wire. An invalid `cloid` fails that order (or that batch entry) before signing. Without it, or with `null`, no `c` key is sent. `alwaysPlace` on `modifyOrder` must be a boolean: `true` sends `a: true`, `false`, `null` or omitted sends nothing, any other value fails the modify before signing.

### Before you retry an edit

- A successful `modifyOrder` gets back only a bare ok from Hyperliquid: no new order id and no fill details.
- Every modify gives the order a new order id, so the id you held before is no longer the order's id.
- A refused modify may still have cancelled the original order.
- With `alwaysPlace`, the replacement can be placed even when the request timed out or got no reply, or when it named an order that had already changed (a stale id after an earlier edit, a fill, or a double tap).

So after any error or timeout, check before sending again. Look for the edited order in open orders: by `cloid` if you sent one (`HIP4Client.fetchFrontendOpenOrders` returns it; the adapter's `fetchOpenOrders` does not), otherwise by price and size. Fills carry no `cloid`, so also look for fills on that outcome and side newer than when you sent the edit. If the order is not open, it may have filled: check fills before retrying. Send a fresh `cloid` on every edit, and do not send a second edit for the same order while one is in flight.

`minOrderNotional` can only raise the effective floor above the protocol minimum, never lower it - the
constructor throws if you pass a value below `MIN_NOTIONAL`. Pass `skipMinNotionalCheck: true` on an
individual `placeOrder` call to bypass this floor (and the protocol one) entirely.

## Streams

Drop-in price feeds backed by HL's WebSocket. Each takes a callback and returns an unsubscribe function. The snapshot includes the rolling candle history plus the current mid.

```typescript
import { createPriceFeed, createPerpPriceFeed } from "@outcome.xyz/hip4";

// HIP-4 outcome side (uses sideIndex 0 by default)
const unsub = createPriceFeed(
  hip4.marketData,
  "1758",
  (snapshot) => console.log(snapshot.currentMid, snapshot.candles),
  { interval: "1h" },
);
unsub();
```

| Helper                                                     | Use                                                                |
| ---------------------------------------------------------- | ------------------------------------------------------------------ |
| `createPriceFeed(marketData, marketId, onSnapshot, opts?)` | Live mid + tick-aggregated candle history for a HIP-4 outcome side |
| `createPerpPriceFeed(client, coin, onSnapshot, opts?)`     | Same shape for an HL perp coin                                     |
| `processTick`, `candleBoundaryMs`, `intervalToMs`          | Lower-level candle utilities                                       |

## Outcome rewards

What the Outcome Markets liquidity-rewards programme has paid: programme
totals, one wallet's earnings, reward periods, and a leaderboard. Public,
no auth. Endpoint is configured in code (`OUTCOME_REWARDS_CONFIG`).

```typescript
import { outcomeRewards } from "@outcome.xyz/hip4";

const totals = await outcomeRewards.programme();
const mine = await outcomeRewards.wallet("0x...");
const periods = await outcomeRewards.periods({ limit: 50 });
const board = await outcomeRewards.leaderboard({ limit: 10 });
```

See [docs/OUTCOME-REWARDS.md](docs/OUTCOME-REWARDS.md) for the paid /
pending / awarded distinction and full field reference.

## Deployer (experimental)

Register markets, settle them, approve agents, and run a deployer whose stake
sits behind a Hyperliquid native multi-sig.

```typescript
import { createHIP4Adapter, requireTemplate, assertTemplateInstance } from "@outcome.xyz/hip4";

const adapter = createHIP4Adapter({ testnet: true });

// Read-only: what the chain says about a candidate deployer
const snapshot = await adapter.deployer.fetchSnapshot(master);

// Deploy and settle, signed by an approved agent that holds no funds
adapter.deployer.setSigner(agentSigner);
await adapter.deployer.registerStandaloneOutcome({ venue: "zzz", templateId: "binaryPrice4", values });
await adapter.deployer.settleOutcome({ outcomeId, settleFraction: "1" });
```

Deploy and settle sign on chain 1337, which no browser wallet will produce, so
they are delegated to an agent. `approveAgent` is ordinary typed data on a real
chain, so the founders can approve that agent from their own wallets and the
staked master stays out of the hot path.

Everything under `hip4.deployer` and the exports listed in
[docs/DEPLOYER.md](docs/DEPLOYER.md) is experimental and may change without a
major version.

## USDH on/off-ramp (mainnet)

Built-in fiat ↔ USDH ramp via Coinbase + Across. Buy: fiat → Coinbase onramp → USDC (Arbitrum) → Across counterfactual → USDH (HyperCore). Sell: USDH (HyperEVM) → Across swap → USDC (Arbitrum) → Coinbase offramp → fiat. See [`examples/usdh-ramp.ts`](examples/usdh-ramp.ts) for the full flow.

## Orderbook utilities

```typescript
import {
  computeTradeCost,
  computeEstimatedCost,
  computePotentialReturn,
} from "@outcome.xyz/hip4";

const cost = computeTradeCost({
  tokenAmount: 100,
  orderType: "limit",
  limitPriceCents: 55, // 0.55 in cents
});
// → { estimatedCost, potentialReturn, displayShares }
```

## Signing

Both Hyperliquid signing flows are implemented from scratch.

**L1 agent signing** (orders, cancels, USDH spot):

1. Sort action keys in canonical order
2. MessagePack encode
3. Append nonce as BE u64
4. Append vault marker byte
5. Keccak-256 hash -> `connectionId`
6. EIP-712 sign with `Agent` type on chainId `1337`

**User-signed EIP-712** (transfers, withdrawals, sends):

- Domain: `HyperliquidSignTransaction`, `signatureChainId: 0x66eee`
- Message filtered to EIP-712 type keys only
- Requires user wallet, agent keys rejected

## Acknowledgements

Signing implementation inspired by [@nktkas/hyperliquid](https://github.com/nktkas/hyperliquid).

## License

BUSL-1.1

## Builders

Dennis Furrer
