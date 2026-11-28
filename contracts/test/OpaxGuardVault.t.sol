// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {OpaxGuardVault} from "../src/OpaxGuardVault.sol";
import {MockUSDT} from "../src/MockUSDT.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice 18-decimal mock WHSK for unit tests (real WHSK is used on fork).
contract MockWHSK is ERC20 {
    constructor() ERC20("Mock WHSK", "mWHSK") {}
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @notice Minimal router stand-in: swaps 1:1 in raw units, pays from its own balance.
contract MockRouter {
    function exactInputSingle(OpaxGuardVaultRouterParams calldata p) external returns (uint256) {
        ERC20(p.tokenIn).transferFrom(msg.sender, address(this), p.amountIn);
        require(p.amountOutMinimum <= p.amountIn, "minOut");
        ERC20(p.tokenOut).transfer(p.recipient, p.amountIn);
        return p.amountIn;
    }
}

struct OpaxGuardVaultRouterParams {
    address tokenIn;
    address tokenOut;
    uint24 fee;
    address recipient;
    uint256 amountIn;
    uint256 amountOutMinimum;
    uint160 sqrtPriceLimitX96;
}

/// @notice Quoter stand-in: 1:1 quote in raw units (same struct ABI as QuoterV2).
contract MockQuoter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint24 fee;
        uint160 sqrtPriceLimitX96;
    }

    function quoteExactInputSingle(ExactInputSingleParams calldata params)
        external
        pure
        returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)
    {
        return (params.amountIn, 0, 0, 0);
    }
}

contract OpaxGuardVaultTest is Test {
    OpaxGuardVault vault;
    MockUSDT ousdt;
    MockWHSK whsk;
    MockRouter router;
    MockQuoter quoter;

    address owner = address(0xA11CE);
    address agent = address(0xA6E17);

    uint256 constant WHSK_CAP = 10 ether; // 10 WHSK per trade
    uint256 constant WHSK_DAILY = 25 ether; // 25 WHSK per day
    uint256 constant USDT_CAP = 1_000_000; // 1 oUSDT (6 dec) per trade
    uint256 constant USDT_DAILY = 2_500_000; // 2.5 oUSDT per day

    function setUp() public {
        vm.startPrank(owner);
        ousdt = new MockUSDT(owner);
        whsk = new MockWHSK();
        router = new MockRouter();
        quoter = new MockQuoter();
        vault = new OpaxGuardVault(
            address(router), address(quoter), address(whsk), address(ousdt), 3000, agent, owner
        );
        vault.setCaps(address(whsk), WHSK_CAP, WHSK_DAILY);
        vault.setCaps(address(ousdt), USDT_CAP, USDT_DAILY);
        // Fund the vault: 100 WHSK + 100 oUSDT.
        whsk.mint(owner, 100 ether);
        whsk.approve(address(vault), 100 ether);
        vault.deposit(address(whsk), 100 ether);
        ousdt.mint(owner, 100_000_000);
        ousdt.approve(address(vault), 100_000_000);
        vault.deposit(address(ousdt), 100_000_000);
        // Fund the mock router so it can pay out swaps (1:1 in raw units,
        // so oUSDT funding must cover the largest WHSK trade in raw units).
        whsk.mint(address(router), 1000 ether);
        ousdt.mint(address(router), 1_000_000_000_000_000_000_000);
        vm.stopPrank();
    }

    function test_tradeWithinCapsSucceeds() public {
        vm.prank(agent);
        uint256 out = vault.trade(address(whsk), 5 ether, 5 ether);
        assertEq(out, 5 ether);
        assertEq(ousdt.balanceOf(address(vault)), 100_000_000 + 5 ether);
    }

    function test_tradeAbovePerTradeCapReverts() public {
        vm.prank(agent);
        vm.expectRevert(OpaxGuardVault.TradeTooLarge.selector);
        vault.trade(address(whsk), 10 ether + 1, 10 ether);
    }

    function test_dailyCapRevertsOnSecondTrade() public {
        vm.prank(agent);
        vault.trade(address(whsk), 10 ether, 10 ether);
        vm.prank(agent);
        vault.trade(address(whsk), 10 ether, 10 ether);
        vm.prank(agent);
        vm.expectRevert(OpaxGuardVault.DailyCapExceeded.selector);
        vault.trade(address(whsk), 6 ether, 6 ether);
    }

    function test_dayRolloverResetsDailyCap() public {
        vm.prank(agent);
        vault.trade(address(whsk), 10 ether, 10 ether);
        vm.prank(agent);
        vault.trade(address(whsk), 10 ether, 10 ether);
        vm.warp(block.timestamp + 1 days + 1);
        vm.prank(agent);
        uint256 out = vault.trade(address(whsk), 10 ether, 10 ether);
        assertEq(out, 10 ether);
    }

    function test_onlyAgentCanTrade() public {
        vm.prank(owner);
        vm.expectRevert(OpaxGuardVault.NotAgent.selector);
        vault.trade(address(whsk), 1 ether, 1 ether);
    }

    function test_disallowedTokenReverts() public {
        address random = address(0xBEEF);
        vm.prank(agent);
        vm.expectRevert(OpaxGuardVault.TokenNotAllowed.selector);
        vault.trade(random, 1 ether, 1 ether);
    }

    function test_slippageBoundRevertsOnAbsurdMinOut() public {
        // Quoter says 5 ether out; minOut of 1 ether is >1% below quote.
        vm.prank(agent);
        vm.expectRevert(OpaxGuardVault.SlippageTooHigh.selector);
        vault.trade(address(whsk), 5 ether, 1 ether);
    }

    function test_pauseBlocksTrading() public {
        vm.prank(owner);
        vault.pause();
        vm.prank(agent);
        vm.expectRevert(OpaxGuardVault.PausedVault.selector);
        vault.trade(address(whsk), 1 ether, 1 ether);
    }

    function test_agentCanPauseButOnlyOwnerUnpauses() public {
        vm.prank(agent);
        vault.pause();
        assertTrue(vault.paused());
        vm.prank(agent);
        vm.expectRevert();
        vault.unpause();
        vm.prank(owner);
        vault.unpause();
        assertFalse(vault.paused());
    }

    function test_drawdownBlocksTradingAfterValueDrop() public {
        // HWM is set by deposits (100 WHSK + 100 oUSDT, quoted 1:1 raw, so
        // WHSK dominates the value). Withdrawing 10 WHSK drops the vault
        // ~10% below HWM, past the 5% drawdown line -> trades blocked.
        vm.prank(owner);
        vault.withdraw(address(whsk), 10 ether, owner);
        vm.prank(agent);
        vm.expectRevert(OpaxGuardVault.DrawdownBreached.selector);
        vault.trade(address(whsk), 1 ether, 1 ether);
    }

    function test_ownerCanWithdraw() public {
        uint256 before = ousdt.balanceOf(owner);
        vm.prank(owner);
        vault.withdraw(address(ousdt), 10_000_000, owner);
        assertEq(ousdt.balanceOf(owner), before + 10_000_000);
    }

    function testFuzz_tradeNeverExceedsPerTradeCap(uint256 amountIn) public {
        vm.assume(amountIn > 0 && amountIn <= 100 ether);
        vm.prank(agent);
        if (amountIn > WHSK_CAP) {
            vm.expectRevert(OpaxGuardVault.TradeTooLarge.selector);
            vault.trade(address(whsk), amountIn, amountIn);
        } else {
            vault.trade(address(whsk), amountIn, amountIn);
        }
    }
}
