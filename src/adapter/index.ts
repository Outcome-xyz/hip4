export type { CreateHIP4AdapterConfig } from "./factory";
export { createHIP4Adapter } from "./factory";
export { HyperliquidHip4Adapter } from "./hyperliquid";
export {
  getAgentApprovalTypedData,
  getBuilderFeeApprovalTypedData,
  submitAgentApproval,
  submitBuilderFeeApproval,
} from "./hyperliquid/agent-wallet";
export type {
  HIP4ClientConfig,
  HIP4ConnectionEvent,
} from "./hyperliquid/client";
export {
  ALL_DEXS,
  HIP4Client,
  HLApiError,
  isUsdClassTransferRequired,
  outcomeCoin,
  parseOutcomeCoin,
  parseSideCoin,
  sideAssetId,
  sideCoin,
} from "./hyperliquid/client";
export {
  canonicalDecimal,
  NonCanonicalDecimalError,
} from "./hyperliquid/decimal";
export { HIP4EventAdapter } from "./hyperliquid/events";
export type { QuestionIndex } from "./hyperliquid/market-classification";
export {
  buildQuestionIndex,
  classifyAllOutcomes,
  classifyOutcome,
  getPriceBucketBounds,
} from "./hyperliquid/market-classification";
export type {
  ParsedDescription,
  ParsedPriceBucketDescription,
  PriceBinaryMarket,
} from "./hyperliquid/market-discovery";
export {
  discoverPriceBinaryMarkets,
  formatMarketLabel,
  parseDescription,
  parsePriceBucketDescription,
  periodMinutes,
  timeToExpiry,
} from "./hyperliquid/market-discovery";
export {
  computeTickSize,
  formatOutcomePrice,
  formatPrice,
  getMinShares,
  MIN_NOTIONAL,
  roundToTick,
  stripZeros,
} from "./hyperliquid/pricing";
export {
  MAX_SUB_BUILDERS,
  SUB_BUILDER_SHARE_TOTAL,
} from "./hyperliquid/sub-builders";
export type {
  MergeOutcomeParams,
  MergeQuestionParams,
  NegateOutcomeParams,
  SplitOutcomeParams,
  TradingAdapterConfig,
} from "./hyperliquid/trading";
export {
  formatPredictionPrice,
  HIP4TradingAdapter,
} from "./hyperliquid/trading";
/* The wallet adapter needs one to sign orders, so anything constructing a
   wallet adapter outside this package needs to be able to construct one. */
export { HIP4Auth } from "./hyperliquid/auth";
/* The pieces a caller needs to hand an L1 action to a wallet it does not own:
   the envelope hash to sign, and the domain and types to sign it under. */
export {
  AGENT_DOMAIN,
  AGENT_TYPES,
  bytesToHex,
  createL1ActionHash,
} from "./hyperliquid/signing";
export type {
  HIP4Signer,
  HLCancelResponse,
  HLCancelStatus,
  HLCandle,
  HLClearinghouseState,
  HLDelegatorSummary,
  HLDeployerEntry,
  HLExtraAgent,
  HLFill,
  HLFrontendOrder,
  HLKeywordHint,
  HLLedgerDelta,
  HLLedgerUpdate,
  HLMergeOutcomeAction,
  HLMergeQuestionAction,
  HLMultiSigSigners,
  HLNegateOutcomeAction,
  HLOutcome,
  HLOutcomeMeta,
  HLOutcomeTemplate,
  HLQuestion,
  HLReferralState,
  HLScheduleCancelAction,
  HLSettledOutcome,
  HLSignature,
  HLSpotClearinghouseState,
  HLSplitOutcomeAction,
  HLTemplateRole,
  HLTemplateRoleKind,
  HLUserAbstraction,
  HLUserFees,
  HLUserOutcomeAction,
  HLUserRoleResponse,
  HLWebData3,
  HLWsActivePerpAssetCtxData,
  HLWsActiveSpotAssetCtxData,
  HLWsAllMidsData,
  HLWsBboData,
  HLWsClearinghouseStateEvent,
  HLWsL2BookData,
  HLWsOpenOrdersEvent,
  HLWsOutcomeMetaSideSpec,
  HLWsOutcomeMetaUpdate,
  HLWsOutcomeMetaUpdates,
  HLWsOutcomeSpec,
  HLWsQuestionSpec,
  HLWsSpotAssetCtxItem,
  HLWsSpotAssetCtxsData,
  HLWsSpotStateEvent,
  HLWsTradesEvent,
  HLWsUserFillsEvent,
} from "./hyperliquid/types";
export { normalizeSignature, splitHexSignature } from "./hyperliquid/types";
export type {
  SendToEvmWithDataParams,
  SpotSendParams,
  UsdClassTransferParams,
  UsdSendParams,
  WithdrawParams,
} from "./hyperliquid/wallet";
export {
  HIP4WalletAdapter,
  USDC_HL_TOKEN_MAINNET,
  USDC_HL_TOKEN_TESTNET,
  USDH_ASSET_ID,
  USDH_ASSET_ID_MAINNET,
  USDH_ASSET_ID_TESTNET,
  USDH_CORE_DECIMALS,
  USDH_EVM_ADDRESS_MAINNET,
  USDH_EVM_ADDRESS_TESTNET,
  USDH_EVM_DECIMALS,
  USDH_HL_TOKEN_MAINNET,
  USDH_HL_TOKEN_TESTNET,
  USDH_SPOT_INDEX_MAINNET,
  USDH_SPOT_INDEX_TESTNET,
  USDH_SPOT_PAIR,
  USDH_SPOT_PAIR_MAINNET,
  USDH_SPOT_PAIR_TESTNET,
  USDH_TOKEN_HASH_MAINNET,
  USDH_TOKEN_HASH_TESTNET,
  USDH_TOKEN_INDEX_MAINNET,
  USDH_TOKEN_INDEX_TESTNET,
} from "./hyperliquid/wallet";
export {
  deriveCoreEvmSystemAddress,
  HYPE_CORE_EVM_SYSTEM_ADDRESS,
  MAX_CORE_EVM_TOKEN_INDEX,
} from "./hyperliquid/core-evm-system-address";
export type {
  CoreToEvmFeeBreakdown,
  CoreToEvmFeeInputs,
} from "./hyperliquid/core-to-evm-fees";
export {
  CORE_TO_EVM_GAS_LIMIT,
  estimateCoreToEvmFee,
  medianBaseFeeWei,
} from "./hyperliquid/core-to-evm-fees";
export type {
  SelectHypeSpotMarkPxOptions,
  SpotMetaShape,
} from "./hyperliquid/hype-spot-mark-px";
export {
  findHypeUsdcSpotPairCoin,
  HYPE_USDC_SPOT_INDEX_MAINNET,
  HYPE_USDC_SPOT_INDEX_TESTNET,
  HYPE_USDC_SPOT_PAIR_MAINNET,
  HYPE_USDC_SPOT_PAIR_TESTNET,
  selectHypeSpotMarkPx,
} from "./hyperliquid/hype-spot-mark-px";
export type {
  PredictionAccountAdapter,
  PredictionAuthAdapter,
  PredictionEventAdapter,
  PredictionMarketDataAdapter,
  PredictionsAdapter,
  PredictionTradingAdapter,
  PredictionWalletAdapter,
  Unsubscribe,
  WalletActionResult,
} from "./types";
