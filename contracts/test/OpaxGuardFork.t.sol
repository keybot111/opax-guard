// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {OpaxGuardVault} from "../src/OpaxGuardVault.sol";
import {MockUSDT} from "../src/MockUSDT.sol";
import {IUniswapV3Factory, IUniswapV3Pool, INonfungiblePositionManager, IWHSK} from "../src/interfaces/IHSKSwap.sol";

/// @notice Fork test against HSK Chain testnet (chain 133).
/// @dev Run with: forge test --fork-url https://testnet.hsk.xyz --match-contract OpaxGuardForkTest
///      Uses the REAL HSKSwap factory / router / quoter / NPM and the real WHSK.
///      The pool is created by this test (WHSK/oUSDT, fee 3000) and seeded
///      with test-only liquidity, exactly as the live deploy script does.
contract OpaxGuardForkTest is Test {
    address constant FACTORY = 0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0;
    address constant ROUTER = 0xa6914E66690c6794244B5f66a09eAEbf66254237;
    address constant QUOTER = 0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC;
    address constant NPM = 0x73dEc6bfa6751509b08480bd97f54b874E3b20e8;
    address constant WHSK = 0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6;

    OpaxGuardVault vault;
    MockUSDT ousdt;

    address owner = address(0xA11CE);
    address agent = address(0xA6E17);

    function setUp() public {
        vm.startPrank(owner);
        ousdt = new MockUSDT(owner);
        vault = new OpaxGuardVault(ROUTER, QUOTER, WHSK, address(ousdt), 3000, agent, owner);
        vault.setCaps(WHSK, 2 ether, 5 ether);
        vault.setCaps(address(ousdt), 500_000, 1_000_000); // 0.5 / 1.0 oUSDT
        vm.stopPrank();
    }

    /// @notice Integer sqrt (Babylonian), for sqrtPriceX96 math.
    function _sqrt(uint256 x) internal pure returns (uint256) {
        if (x == 0) return 0;
        uint256 z = (x + 1) / 2;
        uint256 y = x;
        while (z < y) {
            y = z;
            z = (x / z + z) / 2;
        }
        return y;
    }

    /// @notice sqrtPriceX96 for a raw price num/den (token1 per token0).
    function _sqrtPriceX96(uint256 num, uint256 den) internal pure returns (uint160) {
        uint256 ratioX192 = (num * (uint256(1) << 192)) / den;
        return uint160(_sqrt(ratioX192));
    }

    function test_fork_realTradeThroughHSKSwap() public {
        // 1. Wrap 30 tHSK -> WHSK for the owner, mint oUSDT.
        vm.deal(owner, 100 ether);
        vm.startPrank(owner);
        IWHSK(WHSK).deposit{value: 30 ether}();
        ousdt.mint(owner, 10_000_000); // 10 oUSDT

        // 2. Create WHSK/oUSDT pool at 1 WHSK = 0.08 oUSDT (mirrors real HSK ~$0.08).
        address pool = IUniswapV3Factory(FACTORY).createPool(WHSK, address(ousdt), 3000);
        address token0 = IUniswapV3Pool(pool).token0();
        uint160 sqrtPrice;
        if (token0 == WHSK) {
            // price = token1/token0 = 0.08 oUSDT per WHSK, raw: 80000 / 1e18
            sqrtPrice = _sqrtPriceX96(80000, 1e18);
        } else {
            // price = token1/token0 = 12.5 WHSK per oUSDT, raw: 12.5e18 / 1e6
            sqrtPrice = _sqrtPriceX96(125 * 1e11, 1);
        }
        IUniswapV3Pool(pool).initialize(sqrtPrice);

        // 3. Seed full-range liquidity: 10 WHSK + 1000 oUSDT desired.
        IERC20_(WHSK).approve(NPM, 10 ether);
        ousdt.approve(NPM, 1_000_000_000);
        (uint256 tokenId, uint128 liquidity,,) = INonfungiblePositionManager(NPM).mint(
            INonfungiblePositionManager.MintParams({
                token0: token0,
                token1: token0 == WHSK ? address(ousdt) : WHSK,
                fee: 3000,
                tickLower: -887220,
                tickUpper: 887220,
                amount0Desired: token0 == WHSK ? 10 ether : 1_000_000_000,
                amount1Desired: token0 == WHSK ? 1_000_000_000 : 10 ether,
                amount0Min: 0,
                amount1Min: 0,
                recipient: owner,
                deadline: block.timestamp + 1 hours
            })
        );
        assertGt(tokenId, 0);
        assertGt(liquidity, 0);
        assertGt(IUniswapV3Pool(pool).liquidity(), 0);

        // 4. Fund the vault: 5 WHSK + 5 oUSDT, then trade 1 WHSK -> oUSDT.
        IERC20_(WHSK).approve(address(vault), 5 ether);
        vault.deposit(WHSK, 5 ether);
        ousdt.approve(address(vault), 5_000_000);
        vault.deposit(address(ousdt), 5_000_000);
        vm.stopPrank();

        uint256 ousdtBefore = ousdt.balanceOf(address(vault));
        // Ask the quoter first so minOut sits inside the vault's 1% bound.
        (uint256 quoted,,,) = IQuoterV2_(QUOTER).quoteExactInputSingle(
            IQuoterV2_.ExactInputSingleParams({tokenIn: WHSK, tokenOut: address(ousdt), amountIn: 1 ether, fee: 3000, sqrtPriceLimitX96: 0})
        );
        uint256 minOut = (quoted * 99) / 100;
        vm.prank(agent);
        uint256 out = vault.trade(WHSK, 1 ether, minOut);
        assertGt(out, 0);
        assertGt(ousdt.balanceOf(address(vault)), ousdtBefore);
        // ~0.08 oUSDT per WHSK, minus 0.3% fee and price impact: expect 0.07-0.08 oUSDT.
        assertGe(out, 70_000);
        assertLe(out, 80_000);

        // 5. A trade above the per-trade cap reverts and moves no funds.
        uint256 whskBefore = IERC20_(WHSK).balanceOf(address(vault));
        vm.prank(agent);
        vm.expectRevert(OpaxGuardVault.TradeTooLarge.selector);
        vault.trade(WHSK, 3 ether, minOut);
        assertEq(IERC20_(WHSK).balanceOf(address(vault)), whskBefore);
    }
}

interface IERC20_ {
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

interface IQuoterV2_ {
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
