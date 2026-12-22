# Changelog

## 1.7.0

### Minor Changes

- [#36](https://github.com/Outcome-xyz/hip4/pull/36) [`a31525d`](https://github.com/Outcome-xyz/hip4/commit/a31525d5d46184f12e1f59def4b3f9341bde50b7) Thanks [@kolima](https://github.com/kolima)! - Add an optional `alwaysPlace` flag to `modifyOrder`. When set, the modify carries Hyperliquid's `always_place` flag (`a: true`), so the new order is placed even if cancelling the original failed, and a GTC order moved onto the market price can fill straight away.
  
  Without the flag, Hyperliquid's docs say a GTC replacement's TIF is overridden to ALO (post-only): a GTC buy modified onto the best ask is refused with "Post only order would have immediately matched", and the original order is still cancelled.
  
  The flag is left out entirely when `alwaysPlace` is `false`, `null` or omitted, as Hyperliquid requires. Any non-boolean value (for example `1` or `"true"`) fails the modify before anything is signed instead of being silently dropped. The low-level `HLModifyAction` and `HLBatchModifyAction` types gain the matching optional `a: true` field, kept last in the signed key order.
  
  Docs add a "Before you retry an edit" section: a refused modify may still have cancelled the original, and with `alwaysPlace` a timed-out or stale-id modify can still place the replacement, so before resending, look for the edited order in open orders (by `cloid` when available, otherwise by price and size) and for fills on that outcome and side since the send, as fills carry no `cloid`. Docs also say that a modify gives the order a new order id, which the result does not carry: a successful modify returns only `{"status":"ok","response":{"type":"default"}}`, so the result still reports `status: "resting"` with the original id. Refetch open orders and fills to see the new order or a fill.

- [#36](https://github.com/Outcome-xyz/hip4/pull/36) [`a31525d`](https://github.com/Outcome-xyz/hip4/commit/a31525d5d46184f12e1f59def4b3f9341bde50b7) Thanks [@kolima](https://github.com/kolima)! - Add an optional `cloid` (Hyperliquid client order id) to `PredictionOrderParams` (`placeOrder` and each `placeOrders` entry) and `PredictionModifyParams` (`modifyOrder`). It must be `0x` followed by exactly 32 hex characters; it is lowercased and sent as `c`, the last key of the order wire after `t`. An invalid `cloid` fails that order before anything is signed: `placeOrder` and `modifyOrder` return a failed result, and `placeOrders` reports it on that entry and still submits the others. When `cloid` is omitted or `null`, no `c` key is sent, so existing callers sign byte-identical actions. The resulting action hashes are pinned in tests and match the Hyperliquid Python SDK.

### Patch Changes

- [#36](https://github.com/Outcome-xyz/hip4/pull/36) [`a31525d`](https://github.com/Outcome-xyz/hip4/commit/a31525d5d46184f12e1f59def4b3f9341bde50b7) Thanks [@kolima](https://github.com/kolima)! - `modifyOrder` and `cancelOrder` now accept only a plain non-negative decimal order id within the safe integer range. Previously the id was read with `parseInt`, so a client order id (`0x...`) became oid `0` and `"123abc"` became `123`, and the action was signed and sent. Now `modifyOrder` returns a failed result and `cancelOrder` throws before anything is signed. Valid order ids sign exactly as before.

## 1.6.0

### Minor Changes

- [#34](https://github.com/Outcome-xyz/hip4/pull/34) [`0b42df5`](https://github.com/Outcome-xyz/hip4/commit/0b42df5b4ffc28068668cd71561552138521cd4d) Thanks [@kolima](https://github.com/kolima)! - Order results from `placeOrder`, `placeOrders` and `modifyOrder` now include `avgPx`, Hyperliquid's average fill price, when the order filled.

## 1.5.0

### Minor Changes

- [#32](https://github.com/Outcome-xyz/hip4/pull/32) [`6801b53`](https://github.com/Outcome-xyz/hip4/commit/6801b531d13469fa83ac84de07e1a04ada8d59fc) Thanks [@kolima](https://github.com/kolima)! - Send only canonical decimal strings in orders. Hyperliquid now refuses an order whose price `p`, size `s` or trigger price `triggerPx` is not a canonical decimal (no leading or trailing zeros, no trailing `.`, no sign, no exponent, no whitespace). Every order, batch order, modify, batch modify, spot order and `userOutcome` amount is now rewritten into that form before signing: `"0011.50"` becomes `"11.5"`, `".5"` becomes `"0.5"`, `"+5"` becomes `"5"`, `"-0"` becomes `"0"` and `"1e21"` becomes plain digits, with no float conversion.
  
  Text that is not a non-negative decimal number at all (empty, whitespace, a comma, more than one `.`, `NaN`, `Infinity`, a negative value other than zero) is refused before anything is signed:
  
  - `HIP4TradingAdapter` (`placeOrder`, `placeOrders`, `modifyOrder`, `splitOutcome`, `mergeOutcome`, `mergeQuestion`, `negateOutcome`) and `HIP4WalletAdapter` (`buyUsdh`, `sellUsdh`, `buyHype`, `sellHype`) return a failed result (`success: false`) whose `error` names the field. In a batch the failure stays on that order.
  - The same adapters also refuse a zero size, a zero limit price (including a limit order with no price), and a zero `userOutcome` amount. A `null` (max) merge amount is still sent.
  - **Behaviour change:** a limit order or modify with a garbage price or size used to reject the returned promise (the value was parsed outside the adapter's error handling). It now resolves with `success: false`. Callers that relied on `catch` must check the result. Spot orders and `userOutcome` actions with such input used to be signed and sent for the exchange to reject; they now fail locally too.
  
  New exports: `canonicalDecimal(value, field)`, for callers who build their own actions for `createL1ActionHash`, and the `NonCanonicalDecimalError` it throws (`field`, `value`). This is a minor release because inputs that used to be sent now fail locally.
  
  Also: `formatOutcomePrice` no longer returns exponent notation for very large prices, and `stripZeros("1.")` now returns `"1"`.

## 1.4.0

### Minor Changes

- [#30](https://github.com/Outcome-xyz/hip4/pull/30) [`8216222`](https://github.com/Outcome-xyz/hip4/commit/8216222ba48ace0243f3a59e35cac2e1763f5520) Thanks [@outcome-eng](https://github.com/outcome-eng)! - Add an `onConnectionEvent` callback to `HIP4ClientConfig` / `CreateHIP4AdapterConfig`.
  
  A dropped WebSocket used to be invisible to consumers: the feed just went
  quiet, and giving up after the reconnect budget was a single warn log. The
  callback now receives a `HIP4ConnectionEvent`: `closed` (with the close `code`)
  when the socket drops under live subscriptions — never for a consumer
  `closeWs()` / last-unsubscribe teardown — and `max_reconnect` when the client
  stops retrying (right after that last `closed`, so count one per give-up).
  `attempts` resets to 0 on every successful open. The callback runs after the
  next retry is armed, so calling `closeWs()` from it leaves nothing behind. Backward
  compatible: the default is a no-op, and a throwing callback or rejected
  promise is swallowed.
  
  Also fixes teardown ordering: `closeWs()` and the last-unsubscribe path now
  detach the socket before calling `close()`. Runtimes that fire `onclose`
  synchronously inside `close()` (e.g. Node's WebSocket) previously saw a
  teardown as a drop and armed a stray reconnect timer.
  
  A `subscribe()` that has to open a socket while no reconnect is pending (after
  giving up, or after every subscriber left mid-backoff) now starts with a fresh
  reconnect budget instead of the stale count, so it retries with full backoff
  again and reports its first drop as `attempts: 0` rather than repeating
  `max_reconnect`.
  
  The last unsubscribe now also cancels a pending retry and resets the count. A
  `subscribe()` during a backoff wait takes over that retry (restoring the live
  subscriptions once) instead of racing the timer, so nothing is subscribed twice.

- [#26](https://github.com/Outcome-xyz/hip4/pull/26) [`94dd6f0`](https://github.com/Outcome-xyz/hip4/commit/94dd6f0a8afa7d84325be458e3ed33b83784290e) Thanks [@anubhavitis](https://github.com/anubhavitis)! - Orders can now split the builder fee with sub-builders. Pass `subBuilders` (up to 5) on the adapter config or per
  order on `placeOrder` and `placeOrders`; each entry takes exactly one of `share` (raw units of 0.001% of the
  builder fee) or `sharePercent`. Entries are validated before signing and require a builder address. A batch
  signs one builder, so every order must resolve to the same one. Repeating the adapter builder address keeps
  its sub-builders. A different address with no sub-builders does not. Without `subBuilders` the order action is
  unchanged.

### Patch Changes

- [#28](https://github.com/Outcome-xyz/hip4/pull/28) [`a1ec8c2`](https://github.com/Outcome-xyz/hip4/commit/a1ec8c2209f46e848781bfd35bf587c74f21bba6) Thanks [@kolima](https://github.com/kolima)! - Pre-releases are published again, to the npm `beta` dist-tag: `npm install @outcome.xyz/hip4@beta`. `latest` keeps
  the newest stable version, so a plain `npm install @outcome.xyz/hip4` is unchanged.

## 1.4.0-beta.0

### Minor Changes

- [#26](https://github.com/Outcome-xyz/hip4/pull/26) [`94dd6f0`](https://github.com/Outcome-xyz/hip4/commit/94dd6f0a8afa7d84325be458e3ed33b83784290e) Thanks [@anubhavitis](https://github.com/anubhavitis)! - Orders can now split the builder fee with sub-builders. Pass `subBuilders` (up to 5) on the adapter config or per
  order on `placeOrder` and `placeOrders`; each entry takes exactly one of `share` (raw units of 0.001% of the
  builder fee) or `sharePercent`. Entries are validated before signing and require a builder address. A batch
  signs one builder, so every order must resolve to the same one. Repeating the adapter builder address keeps
  its sub-builders. A different address with no sub-builders does not. Without `subBuilders` the order action is
  unchanged.

### Patch Changes

- [#28](https://github.com/Outcome-xyz/hip4/pull/28) [`a1ec8c2`](https://github.com/Outcome-xyz/hip4/commit/a1ec8c2209f46e848781bfd35bf587c74f21bba6) Thanks [@kolima](https://github.com/kolima)! - Pre-releases are published again, to the npm `beta` dist-tag: `npm install @outcome.xyz/hip4@beta`. `latest` keeps
  the newest stable version, so a plain `npm install @outcome.xyz/hip4` is unchanged.

## 1.3.0

### Minor Changes

- [#16](https://github.com/Outcome-xyz/hip4/pull/16) [`2156984`](https://github.com/Outcome-xyz/hip4/commit/2156984ce427b6c75d1844775ae127fe0fb59525) Thanks [@kolima](https://github.com/kolima)! - `createHIP4Adapter` accepts an optional `minOrderNotional` to raise the client-side order-notional
  floor above the protocol `MIN_NOTIONAL` ($1). `getMinShares` gains an optional second parameter for
  the same purpose. `MIN_NOTIONAL` itself is unchanged — this is an additive, backward-compatible
  config option, not a change to the protocol floor.

- [#20](https://github.com/Outcome-xyz/hip4/pull/20) [`62daf36`](https://github.com/Outcome-xyz/hip4/commit/62daf36d57282477dc3fa2953589595ca7e410d1) Thanks [@dennisfurrer](https://github.com/dennisfurrer)! - `fetchPositions` now reports `currentPrice` and `unrealizedPnl` for outcome positions. Spot balances name
  side coins `+<coin>` while mids use `#<coin>`, so the price lookup found nothing and returned "0".
  
  Limit order prices are rounded to 5 decimals, the outcome price tick, in `placeOrder` and `placeOrders`. Before,
  prices below 0.1 could be sent with 6 or more decimals (0.012345 stayed 0.012345). `formatOutcomePrice` is
  exported for the same rounding in your own code.
  
  `fetchMarkets` now applies `sortBy`. It was ignored before. `"newest"` puts the highest outcome id first,
  `"expiry"` the soonest event time, and `"volume"` the highest 24h volume (one extra `spotMetaAndAssetCtxs`
  request). Without `sortBy` the order is unchanged.
  
  Names from `fetchMarkets`, `fetchEvents`, `fetchEvent`, `fetchPrice`, `subscribePrice`, `fetchPositions` and
  `outcomeCreated` updates stay the names sent on chain, as before (for example "template:priceTouch"). The names
  rendered from the `outcomeTemplates` registry, for example "BTC touches 90000 by Nov 1, 00:00 UTC", are in new
  optional fields: `parsedName`, `sides[].parsedName`, `parsedQuestionName`, `parsedTitle`, `parsedQuestion`,
  `parsedEventTitle`, `parsedMarketQuestion`, `parsedOutcomeName` and the `parsedName` of each price outcome. The
  fallback outcome of a template question is rendered as "Other". If the registry cannot be fetched, the `template:`
  prefix is still removed from plain names such as "template:Yes" in the parsed fields.
  `HIP4EventAdapter.getParsedSideNameResolver()` returns the rendered side names, while `getSideNameResolver()`
  keeps returning the wire names. Refreshing the market or event cache now makes one extra `outcomeTemplates`
  request (cached for 30 seconds and shared by both). `classifyOutcome` and `classifyAllOutcomes` take the
  registry as an optional last argument. New `HIP4Client.fetchSpotAssetCtxs()`.
  
  When Hyperliquid rejects a whole `placeOrder` or `placeOrders` request, `error` stays "Exchange returned non-ok
  status". Hyperliquid's own message, for example "User or API Wallet 0x... does not exist.", is in the new
  optional `raw` field of the result.
  
  `parseInstanceDescription`, `readDeployedOutcome` and `readDeployedOutcomes` cut the `metadata=` routing tag
  deployers glue onto a value, so `threshold:65000 metadata=category:economics` reads as `65000`. They take an
  optional set of declared keyword names (`declared`) to also drop the tag body's segments.

### Patch Changes

- [#23](https://github.com/Outcome-xyz/hip4/pull/23) [`fd09927`](https://github.com/Outcome-xyz/hip4/commit/fd099278ee41e5da0576f7fa369c6331aea5d70e) Thanks [@dennisfurrer](https://github.com/dennisfurrer)! - Rendered names and Hyperliquid's rejection message are available in new optional fields, and the existing fields
  keep what they returned in 1.2.0-beta.2.
  
  If you installed 1.3.0-beta.0 (it was published to npm under `latest`):
  
  - Read rendered template names from `parsedName`, `sides[].parsedName`, `parsedQuestionName`, `parsedTitle`,
    `parsedQuestion`, `parsedEventTitle`, `parsedMarketQuestion` and `parsedOutcomeName`, and the `parsedName` of
    price outcomes. `name`, `sides[].name`, `questionName`, `title`, `question`, `eventTitle`, `marketQuestion`
    and `outcomeName` are the names sent on chain again, as in 1.2.0-beta.2. Use
    `HIP4EventAdapter.getParsedSideNameResolver()` for rendered side names.
  - When Hyperliquid rejects a whole `placeOrder` or `placeOrders` request, `error` is "Exchange returned non-ok
    status" again. Hyperliquid's message is in the new `raw` field.
  
  Still fixed from 1.3.0-beta.0: limit prices are rounded to 5 decimals, `fetchPositions` prices outcome
  positions, the `metadata=` tag is cut from deployed outcome descriptions, and `fetchMarkets` honours `sortBy`.

- [#25](https://github.com/Outcome-xyz/hip4/pull/25) [`9c6c158`](https://github.com/Outcome-xyz/hip4/commit/9c6c1587ee98fd5796ffef45f31990568e1cc62f) Thanks [@kolima](https://github.com/kolima)! - `readDeployedOutcomes` now accepts the same optional `declared` keyword set as `readDeployedOutcome` and
  `parseInstanceDescription`, and `settlementStatus` accepts it for raw outcomes. Without it the behaviour is
  unchanged: a glued `metadata=` tag is cut from values. The 1.3.0 notes said `readDeployedOutcomes` took this set
  before it did.
  
  `fetchMarkets` with `sortBy: "expiry"` now handles metadata tags the same way as the rendered market names, using
  the template's declared keywords, so the sort order and the displayed event time agree. A fallback outcome whose
  plain name merely starts with `template` is no longer renamed "Other"; only `template:` names are.

- [#22](https://github.com/Outcome-xyz/hip4/pull/22) [`14130a4`](https://github.com/Outcome-xyz/hip4/commit/14130a4caba43c4ed838a2c6466fd31d8b3c5545) Thanks [@kolima](https://github.com/kolima)! - hip4 now ships stable versions. Releases are plain `X.Y.Z` (no `-beta` suffix) and are published to the npm
  `latest` dist-tag, so `npm install @outcome.xyz/hip4` resolves to the newest release without a tag. The
  `beta` dist-tag is no longer updated; it keeps pointing at `1.3.0-beta.0`.
  
  Releases are still staged through npm trusted publishing and go live only after a maintainer approves them with
  2FA. Once a release is live, its git tag (`vX.Y.Z`) and GitHub Release (with these notes) are created
  automatically.

- [#12](https://github.com/Outcome-xyz/hip4/pull/12) [`ae1dcbc`](https://github.com/Outcome-xyz/hip4/commit/ae1dcbc0a8b8863dbc90a029017f997da9b34f99) Thanks [@kolima](https://github.com/kolima)! - CI gate added. `.github/workflows/ci.yml` now runs typecheck, build, and the test suite (Node 20 and 24) on every
  pull request and on push to `main`. No change to published behavior. Node pinned to `24` via `.nvmrc`/`packageManager`;
  the test matrix omits Node 18 because `vitest@4` requires Node `^20.0.0 || ^22.0.0 || >=24.0.0`.

- [#18](https://github.com/Outcome-xyz/hip4/pull/18) [`3d668f1`](https://github.com/Outcome-xyz/hip4/commit/3d668f13fc913b642d852786211fddd65fc95c37) Thanks [@kolima](https://github.com/kolima)! - `HIP4Client.subscribe`: unsubscribing before the WebSocket has opened now removes the queued
  subscribe message instead of leaving it in the queue. Previously the cancelled subscription was
  still sent when the socket opened, with no unsubscribe to follow, so its frames kept arriving on the
  shared response channel (for example a coarse `l2Book` with `nSigFigs` overwriting a full-precision
  book subscribed right after it). Identical subscribe messages are also no longer queued twice, so a
  socket that drops before opening and reconnects sends each subscription once.

## 1.3.0-beta.0

### Minor Changes

- [#20](https://github.com/Outcome-xyz/hip4/pull/20) [`62daf36`](https://github.com/Outcome-xyz/hip4/commit/62daf36d57282477dc3fa2953589595ca7e410d1) Thanks [@dennisfurrer](https://github.com/dennisfurrer)! - `placeOrder` and `placeOrders` return Hyperliquid's message when the exchange rejects the whole request,
  for example "User or API Wallet 0x... does not exist.", instead of "Exchange returned non-ok status".
  
  Limit order prices are rounded to 5 decimals, the outcome price tick. Before, prices below 0.1 could be
  sent with 6 or more decimals (0.012345 stayed 0.012345). `formatOutcomePrice` is exported for the same
  rounding in your own code.
  
  `fetchMarkets` now applies `sortBy`. It was ignored before. `"newest"` puts the highest outcome id first,
  `"expiry"` the soonest event time, and `"volume"` the highest 24h volume (one extra `spotMetaAndAssetCtxs`
  request). Without `sortBy` the order is unchanged.
  
  Template markets are named from the `outcomeTemplates` registry, for example "BTC touches 90000 by Nov 1,
  00:00 UTC" instead of "template:priceTouch". This applies consistently to `fetchMarkets`, `fetchEvents`,
  `fetchEvent`, `fetchPositions` side names and `outcomeCreated` updates. The fallback outcome of a template
  question is named "Other". If the registry cannot be fetched, the `template:` prefix is still removed from
  plain names such as "template:Yes". Refreshing the market or event cache now makes one extra
  `outcomeTemplates` request (cached for 30 seconds and shared by both). `classifyOutcome` and
  `classifyAllOutcomes` take the registry as an optional last argument. New `HIP4Client.fetchSpotAssetCtxs()`.
  
  `fetchPositions` now reports `currentPrice` and `unrealizedPnl` for outcome positions. Spot balances name
  side coins `+<coin>` while mids use `#<coin>`, so the price lookup found nothing and returned "0".
  
  `parseInstanceDescription` cuts the `metadata=` routing tag deployers glue onto a value and takes an optional
  set of declared keyword names to drop tag-body segments.

## 1.2.0-beta.2

### Patch Changes

- [#18](https://github.com/Outcome-xyz/hip4/pull/18) [`3d668f1`](https://github.com/Outcome-xyz/hip4/commit/3d668f13fc913b642d852786211fddd65fc95c37) Thanks [@kolima](https://github.com/kolima)! - `HIP4Client.subscribe`: unsubscribing before the WebSocket has opened now removes the queued
  subscribe message instead of leaving it in the queue. Previously the cancelled subscription was
  still sent when the socket opened, with no unsubscribe to follow, so its frames kept arriving on the
  shared response channel (for example a coarse `l2Book` with `nSigFigs` overwriting a full-precision
  book subscribed right after it). Identical subscribe messages are also no longer queued twice, so a
  socket that drops before opening and reconnects sends each subscription once.

## 1.2.0-beta.1

### Minor Changes

- [#16](https://github.com/Outcome-xyz/hip4/pull/16) [`2156984`](https://github.com/Outcome-xyz/hip4/commit/2156984ce427b6c75d1844775ae127fe0fb59525) Thanks [@kolima](https://github.com/kolima)! - `createHIP4Adapter` accepts an optional `minOrderNotional` to raise the client-side order-notional
  floor above the protocol `MIN_NOTIONAL` ($1). `getMinShares` gains an optional second parameter for
  the same purpose. `MIN_NOTIONAL` itself is unchanged — this is an additive, backward-compatible
  config option, not a change to the protocol floor.

## 1.2.0-beta.0

### Patch Changes

- [#12](https://github.com/Outcome-xyz/hip4/pull/12) [`ae1dcbc`](https://github.com/Outcome-xyz/hip4/commit/ae1dcbc0a8b8863dbc90a029017f997da9b34f99) Thanks [@kolima](https://github.com/kolima)! - Releases are now automated with Changesets. Every PR that should ship a release adds a `.changeset/*.md` file
  (`pnpm changeset`); merging to `main` opens or updates a "Version Packages" PR, and merging that PR bumps the
  version and regenerates this changelog. This replaces hand-editing `CHANGELOG.md`. hip4 stays on the `beta`
  prerelease channel (versions are `X.Y.Z-beta.N`, one dot-number higher than the previous bare `X.Y.Z-beta`
  tags — still valid semver, just a visible format change) — no change to which npm dist-tag consumers install
  from.
  
  Publishing itself is no longer automatic end to end, and that's deliberate. It uses npm's OIDC **trusted
  publishing** in **staged** mode: no npm token is stored anywhere, CI stages the release non-interactively, and
  it only goes live once a maintainer approves it with 2FA (via `npm stage approve` or npmjs.com) — even a fully
  compromised CI run can stage a package but never publish it unattended. A **git tag** for the release is
  created only after that approval, on the next push to `main` that finds the version already live (or
  immediately, if the approving maintainer runs `pnpm changeset git-tag && git push --tags` themselves right
  after approving) — not automatically the moment the Version Packages PR is merged. Each approved publish
  additionally carries a signed provenance attestation — `npm view @outcome.xyz/hip4 --json` shows a
  `dist.attestations` entry, and the npmjs.com package page's Provenance panel shows the publish identity as
  `GitHub Actions`, not a personal account.

- [#12](https://github.com/Outcome-xyz/hip4/pull/12) [`ae1dcbc`](https://github.com/Outcome-xyz/hip4/commit/ae1dcbc0a8b8863dbc90a029017f997da9b34f99) Thanks [@kolima](https://github.com/kolima)! - CI gate added. `.github/workflows/ci.yml` now runs typecheck, build, and the test suite (Node 20 and 24) on every
  pull request and on push to `main`. No change to published behavior. Node pinned to `24` via `.nvmrc`/`packageManager`;
  the test matrix omits Node 18 because `vitest@4` requires Node `^20.0.0 || ^22.0.0 || >=24.0.0`.

All notable changes to `@outcome.xyz/hip4` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

As of the release that follows `1.2.0-beta`, new entries are generated by `changeset version` from
`.changeset/*.md` files (added per PR via `pnpm changeset`) instead of hand-edited — see `.changeset/README.md`.
There is no longer an `## [Unreleased]` heading: Changesets prepends a concrete version section here directly.

## [1.2.0-beta] - 2026-09-05

### Changed

- **`MIN_NOTIONAL` reduced from `10` to `1`.** The Hyperliquid network upgrade
  lowers the minimum order notional for HIP-4 outcome orders to $1. This
  changes the client-side rejection in `buildOrderWire` and, through it, every
  floor a consumer derives from the constant.
  - `getMinShares(markPx)` now returns roughly a tenth of its previous value at
    any given mark, since it is `ceil(MIN_NOTIONAL / cheaper-side price)`.
  - **Consume this version only once the network upgrade is live.** Bumping
    ahead of the chain lets the SDK build order wires the exchange still
    rejects, turning a clean client-side error into an exchange rejection.

## [1.1.0-beta] - 2026-09-02

### Added

- **Deployer surface (experimental).** Registering and settling HIP-4 markets,
  deployer activation, agent approval, and Hyperliquid native multi-sig.
  Everything under `hip4.deployer` and the new top-level exports is marked
  `@experimental` and may change without a major version. See
  [docs/DEPLOYER.md](docs/DEPLOYER.md).
  - `hip4.deployer` on the adapter, plus a standalone `HIP4DeployerAdapter`.
  - Action builders: `buildRegisterStandaloneOutcomeAction`,
    `buildRegisterQuestionAction`,
    `buildRegisterAndAssociateNamedOutcomeAction`, `buildSettleOutcomeAction`,
    `buildSettleQuestionAction`, `buildActivateDeployerAction`,
    `buildSetSubDeployersAction`, `buildApproveAgentAction`,
    `buildConvertToMultiSigUserAction`, `buildUserSetAbstractionAction`,
    `buildTokenDelegateAction`, `buildCDepositAction`, `buildCWithdrawAction`.
    All pure, all producing the exact key order the exchange hashes, all
    covered by parity vectors. Their adapter counterparts include
    `deployer.registerAndAssociateNamedOutcome` and `deployer.setSubDeployers`.
  - Multi-sig: `signMultiSigInnerL1Action`,
    `signMultiSigInnerUserSignedAction`, `buildMultiSigAction`,
    `signMultiSigEnvelope`, `multiSigActionHash`, `withMultiSigTypes`. Envelope
    hashing is pinned against the Hyperliquid Python SDK in the test suite.
  - Templates: `requireTemplate`, `validateTemplateInstance`,
    `assertTemplateInstance`, `renderTemplateText`, `instanceDescription`,
    `parseInstanceDescription`, `unfillablePlaceholders`, and the
    `parseSeriesId` / `splitBySeries` versioning helpers.
  - Chain state: `readDeployerSnapshot`, `deployerSteps`, `canDeploy`,
    `deployBlockedReason`, `isDeployerAbstraction`, `DEPLOYER_LIMITS`.
  - Agents: `agentStatus`, `activeAgents`, `expiringAgents`, `findAgent`.
  - Fees: `feeSplit`, `feeAmounts`.
  - Reading a deployed market back: `readDeployedOutcome`,
    `canonicalKeywords`, `eventAtFrom`, `resolutionDeadlineFrom`, `perpFrom`,
    `thresholdFrom`, `scalarBandFrom`. Resolves the keyword aliases that
    differ between template generations (`underlying`/`perp`,
    `targetPrice`/`threshold`, `expiry`/`time`, `target`/`threshold`) and
    keeps a template's event time separate from its resolution deadline.
    Covers the `template:*` markets that `parseDescription` does not, which
    on live testnet is 237 outcomes against 5.
  - `readDeployedOutcomes` and `questionByOutcome`. A question's outcomes carry
    no times of their own, so they inherit the parent question's; without this
    every named outcome read as having no deadline.
  - Settlement tracking: `settlementQueue`, `settlementStatus`,
    `deployer.fetchSettlementQueue(master, window)`. A template's own
    `resolutionDeadline` is used where it publishes one; otherwise the caller
    supplies the window, which is required and has no default.
  - `suggestPriceSettlement` applies a price template's published rule to a
    mark, using decimal math rather than floats. A suggestion only.
  - `minimalSignatureHex`, and `buildMultiSigAction` applies it. The exchange
    renders `r` and `s` as minimal-length hex when it recomputes the multi-sig
    envelope hash; a standard signer zero-pads, and the forms disagree whenever
    a component's top nibble is zero. That is roughly one submission in four
    with two inner signers, and it fails as `Invalid multi-sig outer signer`.
    Measured on testnet 19 Aug 2026: 0 of 2 accepted zero-padded, 6 of 6
    minimal, 24 of 24 after the fix.
  - Types and constants: `MAX_QUESTION_OUTCOMES`, `HLOutcomeDeployAction`,
    `HLSubDeployerVariant`, `HLSubDeployerEntry`.

- **`outcomeRewards` module.** Programme-wide totals, one wallet's
  earnings, finalized reward periods, and a leaderboard, from the public
  Outcome liquidity-rewards payouts API (a separate service from Monarch -
  see [docs/OUTCOME-REWARDS.md](docs/OUTCOME-REWARDS.md)):
  - `outcomeRewards.programme()` - paid/pending/awarded USDC totals, plus
    `last24h` (rolling trailing-24-hour `paidUsdc` / `payments`) and `today`
    (the same since the current UTC day began, with a distinct-wallet count).
  - `outcomeRewards.wallet(address)` - one wallet's totals and reward rows.
  - `outcomeRewards.periods({ limit })` - every finalized reward period.
  - `outcomeRewards.leaderboard({ limit })` - wallets ranked by USDC paid.
  - `OUTCOME_REWARDS_CONFIG`, `OutcomeRewardsError`, and typed results
    (including `OutcomeRewardsWindowTotals` and `OutcomeRewardsTodayTotals`)
    exported from the root entry point.
  - Example: `examples/outcome-rewards-get-programme.ts`.

- `client.fetchOutcomeTemplates()` - the live template registry.
- `client.fetchMultiSigSigners(user)` - authorized users and threshold, or
  `null` for an account that has not been converted.
- `client.fetchDelegatorSummary(user)` - staking balances, which is what a
  deployer's stake requirement is measured against.
- `client.submitAction(action, nonce, signature, vaultAddress?)` - submit any
  already-signed action, including a `multiSig` wrapper.
- `outcomeMeta` now types `deployers` and `feeScale`, and an outcome its
  `venue` and `deployerFeeScale`. `userRole` types the `data.user` field an
  agent role carries.

### Changed

- **Deployer actions follow the published HIP-4 reference (breaking within
  the experimental surface).** Deploy and settle actions are now
  `{ type: "outcomeDeploy", venue, operation }` instead of
  `{ type: "spotDeploy", outcome }`; testnet rejects the old shape. Every
  register builder and `RegisterStandaloneOutcomeParams` /
  `RegisterQuestionParams` / `SettleQuestionParams` take a required `venue`;
  `buildSettleOutcomeAction(venue, outcome, fraction)`. The adapter's
  `settleOutcome` / `settleQuestion` read the venue from `outcomeMeta`.
  `buildDeactivateDeployerAction` emits `{ deactivate: null }`. The `details`
  parameter on settlements is gone (the exchange requires it empty).
  `venueNameError` refuses `spot`; questions are capped at 100 named
  outcomes. `buildConvertToMultiSigUserAction` accepts an empty signer set
  for converting back to a normal user; the threshold sent with it (`0`) is
  not published and has not been measured live.

### Removed

- **`liquidityRewards` module (breaking).** Monarch has permanently retired
  the World Cup 2026 campaign API it depended on
  (`/marina/campaigns/world-cup-2026/*` now returns
  `410 Gone` / `WORLD_CUP_2026_API_RETIRED` on every route, for any date, not
  just the current one) - season `s1` was the only registered season, so the
  whole feature is non-functional. Removed: `liquidityRewards`,
  `LIQUIDITY_REWARDS_CONFIG`, `LiquidityRewardsError`, and every
  `LiquidityRewards*` type. `docs/LIQUIDITY-REWARDS.md` and
  `examples/wc-liq-rewards-s1-get-markets.ts` are gone with it. The
  `outcomeRewards` module above is its replacement, against a different API.

### Fixed

- `./types` now points at the declaration files tsup emits. The old paths named
  a directory that was never built. TypeScript fell through to the `default`
  condition and resolved types anyway, so no consumer was broken; the config
  was stale rather than wrong.
- `publishConfig.tag` is `beta`, so a plain `npm publish` cannot move the
  `latest` dist-tag by default.

## [1.0.3-beta] - 2026-07-06

### Fixed

- Shared WebSocket subscriptions are now reference-counted so a single
  `unsubscribe()` no longer tears down the underlying stream for the remaining
  subscribers.

## [1.0.2-beta] - 2026-06-25

### Added

- `wallet.sellHype(amount)` - sell HYPE on the HYPE/USDC spot market. Size is
  floored to HYPE's 2 decimals (`ROUND_DOWN`) so a sell never exceeds the
  caller's balance.
- `wallet.agentSetAbstraction("u" | "p" | "i")` - switch the master account's
  abstraction mode (`"u"` unifiedAccount, `"p"` portfolioMargin, `"i"`
  disabled) via the approved agent key.
- `client.fetchUserNonFundingLedgerUpdates(user)` - REST counterpart of the
  `userNonFundingLedgerUpdates` channel (deposits, withdrawals, transfers),
  returned newest-first.
- `participantsCount` on liquidity-reward `checkRewards` results - total
  distinct participants for the epoch, independent of the `wallet` filter.
- Exported `HYPE_USDC_SPOT_INDEX_MAINNET` / `HYPE_USDC_SPOT_INDEX_TESTNET`
  constants and `HLLedgerUpdate`, `HLLedgerDelta`, `HLWebData3`,
  `HLClearinghouseState`, `HLFrontendOrder` types from the root entry point.

## [1.0.1-beta] - 2026-06-11

### Added

- `liquidityRewards` module - season-scoped liquidity-reward checks
  (`liquidityRewards.season("s1")` for the World Cup 2026 campaign):
  - `checkEligibility({ subject })` - eligible team/match markets.
  - `checkRewards({ wallet, date })` - per-wallet reward scores.
  - `LIQUIDITY_REWARDS_CONFIG` - in-code endpoint and season mappings.
  - `LiquidityRewardsError` and typed results exported from the root
    entry point.
- Example: `examples/wc-liq-rewards-s1-get-markets.ts`.
- Docs: `docs/LIQUIDITY-REWARDS.md` and a README section on liquidity
  rewards.

## [1.0.0-beta] - 2026-05-20

Initial public beta release.

### Added

- `createHIP4Adapter()` - single entry point for HIP-4 prediction market access
  on Hyperliquid (events, market data, account state, trading, wallet, auth).
- Typed sub-modules: `events`, `marketData`, `account`, `trading`, `wallet`,
  `auth`, `ramp`.
- WebSocket subscriptions for prices, order books, fills, and positions
  (return an unsubscribe function).
- Internal L1 agent + EIP-712 signing - no external crypto dependencies.
- Decimal-precision math helpers under `lib/precision` for safe price/size
  arithmetic.
- Stream helpers: `createPriceFeed`, `createPerpPriceFeed`.
- Type-only entry point: `import type { ... } from "@outcome.xyz/hip4/types"`.

### Notes

- Zero runtime dependencies.
- Node 18+ required.
- React bindings live in a separate package (`@outcome.xyz/hip4-react`).

[1.1.0-beta]: https://github.com/Outcome-xyz/hip4/releases/tag/v1.1.0-beta
[1.0.3-beta]: https://github.com/Outcome-xyz/hip4/releases/tag/v1.0.3-beta
[1.0.2-beta]: https://github.com/Outcome-xyz/hip4/releases/tag/v1.0.2-beta
[1.0.1-beta]: https://github.com/Outcome-xyz/hip4/releases/tag/v1.0.1-beta
[1.0.0-beta]: https://github.com/Outcome-xyz/hip4/releases/tag/v1.0.0-beta
