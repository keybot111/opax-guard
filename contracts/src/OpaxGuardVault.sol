// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface ISwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

interface IQuoterV2 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint24 fee;
        uint160 sqrtPriceLimitX96;
    }

    function quoteExactInputSingle(ExactInputSingleParams calldata params)
        external
        returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate);
}

/// @title OPAX Guard Vault
/// @notice On-chain risk vault for the OPAX Guard AI trading agent on HSKSwap.
/// @dev Every trade executed by the agent must pass ALL on-chain checks:
///      per-trade cap, daily cap, drawdown stop-loss vs high-water mark,
///      router/pool allowlist and on-chain slippage bound. A stolen agent key
///      or a malicious prompt cannot drain more than the caps allow.
///      Testnet-only deployment (HSK Chain testnet, chain 133).
contract OpaxGuardVault is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice HSKSwap SwapRouter02 (allowlisted, owner-settable).
    address public router;
    /// @notice HSKSwap QuoterV2, used for pricing and the slippage bound.
    address public quoter;
    /// @notice Base token of the traded pair (WHSK on testnet).
    address public baseToken;
    /// @notice Quote token of the traded pair (oUSDT mock on testnet).
    address public quoteToken;
    /// @notice Fee tier of the allowlisted pool (3000 = 0.30%).
    uint24 public poolFee;
    /// @notice Address allowed to call trade(). Holds no funds itself.
    address public agent;

    /// @notice Max input per single trade, per token.
    mapping(address => uint256) public maxTradeSize;
    /// @notice Max total input per UTC day, per token.
    mapping(address => uint256) public dailyCap;
    /// @notice Input already spent today, per token, per day number.
    mapping(address => mapping(uint256 => uint256)) public spentPerDay;

    /// @notice Max drawdown vs high-water mark, in basis points (500 = 5%).
    uint256 public maxDrawdownBps = 500;
    /// @notice Highest vault value ever seen, in quote-token units.
    uint256 public highWaterMark;
    /// @notice Max slippage the vault tolerates vs the quoter price, in bps.
    uint256 public maxSlippageBps = 100; // 1%

    bool public paused;

    event TradeExecuted(
        address indexed agent,
        address indexed tokenIn,
        address indexed tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint256 day
    );
    event Deposit(address indexed token, uint256 amount, address indexed from);
    event Withdraw(address indexed token, uint256 amount, address indexed to);
    event AgentUpdated(address indexed oldAgent, address indexed newAgent);
    event RouterUpdated(address indexed oldRouter, address indexed newRouter);
    event CapsUpdated(address indexed token, uint256 maxTradeSize, uint256 dailyCap);
    event RiskParamsUpdated(uint256 maxDrawdownBps, uint256 maxSlippageBps, uint24 poolFee);
    event Paused(address indexed by);
    event Unpaused(address indexed by);
    event HighWaterMarkUpdated(uint256 oldValue, uint256 newValue);

    error NotAgent();
    error PausedVault();
    error TokenNotAllowed();
    error ZeroAmount();
    error TradeTooLarge();
    error DailyCapExceeded();
    error DrawdownBreached();
    error SlippageTooHigh();
    error QuoterFailed();

    modifier onlyAgent() {
        if (msg.sender != agent) revert NotAgent();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert PausedVault();
        _;
    }

    constructor(
        address _router,
        address _quoter,
        address _baseToken,
        address _quoteToken,
        uint24 _poolFee,
        address _agent,
        address _owner
    ) Ownable(_owner) {
        router = _router;
        quoter = _quoter;
        baseToken = _baseToken;
        quoteToken = _quoteToken;
        poolFee = _poolFee;
        agent = _agent;
    }

    // ---- owner configuration ----

    function setAgent(address _agent) external onlyOwner {
        address old = agent;
        agent = _agent;
        emit AgentUpdated(old, _agent);
    }

    function setRouter(address _router) external onlyOwner {
        address old = router;
        router = _router;
        emit RouterUpdated(old, _router);
    }

    function setQuoter(address _quoter) external onlyOwner {
        quoter = _quoter;
    }

    function setCaps(address token, uint256 _maxTradeSize, uint256 _dailyCap) external onlyOwner {
        require(token == baseToken || token == quoteToken, "token");
        maxTradeSize[token] = _maxTradeSize;
        dailyCap[token] = _dailyCap;
        emit CapsUpdated(token, _maxTradeSize, _dailyCap);
    }

    function setRiskParams(uint256 _maxDrawdownBps, uint256 _maxSlippageBps, uint24 _poolFee) external onlyOwner {
        require(_maxDrawdownBps <= 9000, "drawdown");
        require(_maxSlippageBps <= 5000, "slippage");
        maxDrawdownBps = _maxDrawdownBps;
        maxSlippageBps = _maxSlippageBps;
        poolFee = _poolFee;
        emit RiskParamsUpdated(_maxDrawdownBps, _maxSlippageBps, _poolFee);
    }

    function pause() external {
        require(msg.sender == owner() || msg.sender == agent, "not owner/agent");
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    // ---- funds ----

    /// @notice Owner funds the vault. Anyone may also send tokens directly.
    function deposit(address token, uint256 amount) external onlyOwner {
        require(token == baseToken || token == quoteToken, "token");
        if (amount == 0) revert ZeroAmount();
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        _ratchetHighWaterMark(vaultValue());
        emit Deposit(token, amount, msg.sender);
    }

    function withdraw(address token, uint256 amount, address to) external onlyOwner nonReentrant {
        require(token == baseToken || token == quoteToken, "token");
        if (amount == 0) revert ZeroAmount();
        IERC20(token).safeTransfer(to, amount);
        emit Withdraw(token, amount, to);
    }

    // ---- valuation ----

    /// @notice Vault value in quote-token units, priced via the quoter.
    /// @dev QuoterV2 is called as a normal (non-view) call; it returns data
    ///      instead of reverting. A failing quote returns 0 for the base leg.
    ///      This function is deliberately NOT view: QuoterV2 itself is not
    ///      callable via staticcall, so off-chain callers must use eth_call
    ///      (which works) rather than a static view call.
    function vaultValue() public returns (uint256) {
        uint256 quoteBal = IERC20(quoteToken).balanceOf(address(this));
        uint256 baseBal = IERC20(baseToken).balanceOf(address(this));
        if (baseBal == 0) return quoteBal;
        IQuoterV2.ExactInputSingleParams memory params = IQuoterV2.ExactInputSingleParams({
            tokenIn: baseToken,
            tokenOut: quoteToken,
            amountIn: baseBal,
            fee: poolFee,
            sqrtPriceLimitX96: 0
        });
        (bool ok, bytes memory data) = quoter.call(
            abi.encodeWithSelector(IQuoterV2.quoteExactInputSingle.selector, params)
        );
        if (!ok) return quoteBal;
        (uint256 quotedOut,,,) = abi.decode(data, (uint256, uint160, uint32, uint256));
        return quoteBal + quotedOut;
    }

    function currentDay() public view returns (uint256) {
        return block.timestamp / 1 days;
    }

    function spentToday(address token) external view returns (uint256) {
        return spentPerDay[token][currentDay()];
    }

    // ---- trading ----

    /// @notice Execute one swap through the allowlisted HSKSwap router.
    /// @dev All risk checks run BEFORE the swap. A reverted check means the
    ///      trade never happens and no funds move.
    function trade(address tokenIn, uint256 amountIn, uint256 minAmountOut)
        external
        onlyAgent
        whenNotPaused
        nonReentrant
        returns (uint256 amountOut)
    {
        address tokenOut = tokenIn == baseToken ? quoteToken : tokenIn == quoteToken ? baseToken : address(0);
        if (tokenOut == address(0)) revert TokenNotAllowed();
        if (amountIn == 0) revert ZeroAmount();
        if (amountIn > maxTradeSize[tokenIn]) revert TradeTooLarge();

        uint256 day = currentDay();
        if (spentPerDay[tokenIn][day] + amountIn > dailyCap[tokenIn]) revert DailyCapExceeded();

        // Stop-loss: refuse to trade once the vault sits below the drawdown line.
        uint256 valueBefore = vaultValue();
        if (highWaterMark > 0) {
            uint256 floor_ = (highWaterMark * (10000 - maxDrawdownBps)) / 10000;
            if (valueBefore < floor_) revert DrawdownBreached();
        }

        // On-chain slippage bound: the agent's minAmountOut must sit within
        // maxSlippageBps of the quoter price, so a compromised agent cannot
        // accept an arbitrary bad fill.
        (uint256 quotedOut,,,) = _quote(tokenIn, tokenOut, amountIn);
        if (quotedOut == 0) revert QuoterFailed();
        uint256 minAllowed = (quotedOut * (10000 - maxSlippageBps)) / 10000;
        if (minAmountOut < minAllowed) revert SlippageTooHigh();

        spentPerDay[tokenIn][day] += amountIn;

        IERC20(tokenIn).safeIncreaseAllowance(router, amountIn);
        amountOut = ISwapRouter02(router).exactInputSingle(
            ISwapRouter02.ExactInputSingleParams({
                tokenIn: tokenIn,
                tokenOut: tokenOut,
                fee: poolFee,
                recipient: address(this),
                amountIn: amountIn,
                amountOutMinimum: minAmountOut,
                sqrtPriceLimitX96: 0
            })
        );

        _ratchetHighWaterMark(vaultValue());
        emit TradeExecuted(msg.sender, tokenIn, tokenOut, amountIn, amountOut, day);
    }

    // ---- internals ----

    function _quote(address tokenIn, address tokenOut, uint256 amountIn)
        internal
        returns (uint256 quotedOut, uint160 sqrtPriceX96After, uint32 ticksCrossed, uint256 gasEstimate)
    {
        IQuoterV2.ExactInputSingleParams memory params = IQuoterV2.ExactInputSingleParams({
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            amountIn: amountIn,
            fee: poolFee,
            sqrtPriceLimitX96: 0
        });
        (bool ok, bytes memory data) = quoter.call(
            abi.encodeWithSelector(IQuoterV2.quoteExactInputSingle.selector, params)
        );
        if (!ok) return (0, 0, 0, 0);
        (quotedOut, sqrtPriceX96After, ticksCrossed, gasEstimate) = abi.decode(
            data, (uint256, uint160, uint32, uint256)
        );
    }

    /// @dev Ratchets the high-water mark up to `value` (already computed by
    ///      the caller, so no extra quoter call is spent here).
    function _ratchetHighWaterMark(uint256 value) internal {
        if (value > highWaterMark) {
            uint256 old = highWaterMark;
            highWaterMark = value;
            emit HighWaterMarkUpdated(old, value);
        }
    }
}
