// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IUniswapV3Factory, IUniswapV3Pool, INonfungiblePositionManager, IWHSK} from "../src/interfaces/IHSKSwap.sol";

/// @notice Create + seed the WHSK/oUSDT pool on HSK Chain testnet (133).
/// @dev Run AFTER Deploy.s.sol, with the owner funded with tHSK (faucet) and
///      oUSDT (minted by Deploy). Env: DEPLOYER_KEY, OUSDT_ADDRESS.
///      - Wraps 0.06 tHSK -> WHSK, creates the pool at 1 WHSK = 0.08 oUSDT
///        (mirrors the real HSK price ~$0.08), seeds full-range liquidity,
///        and enables TWAP observations so the agent can read a 5-min TWAP.
///      - SCALED DOWN 2026-11-28: live faucet grant was only 0.1 HSK
///        (button said "1 HSK"), so wrap/seed use 0.06 / 0.05 WHSK instead
///        of the fork-tested 20 / 10 WHSK. Same price, same code path.
contract SetupPool is Script {
    address constant FACTORY = 0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0;
    address constant NPM = 0x73dEc6bfa6751509b08480bd97f54b874E3b20e8;
    address constant WHSK = 0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6;

    function sqrt(uint256 x) internal pure returns (uint256) {
        if (x == 0) return 0;
        uint256 z = (x + 1) / 2;
        uint256 y = x;
        while (z < y) {
            y = z;
            z = (x / z + z) / 2;
        }
        return y;
    }

    function sqrtPriceX96(uint256 num, uint256 den) internal pure returns (uint160) {
        return uint160(sqrt((num * (uint256(1) << 192)) / den));
    }

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_KEY");
        address ousdt = vm.envAddress("OUSDT_ADDRESS");
        address owner = vm.addr(deployerKey);

        vm.startBroadcast(deployerKey);

        // 1. Wrap 0.06 tHSK -> WHSK (owner holds 0.1 tHSK from the faucet).
        IWHSK(WHSK).deposit{value: 0.06 ether}();
        console.log("Wrapped 0.06 tHSK -> WHSK");

        // 2. Create the pool at 1 WHSK = 0.08 oUSDT.
        address pool = IUniswapV3Factory(FACTORY).createPool(WHSK, ousdt, 3000);
        console.log("Pool created:", pool);
        address token0 = IUniswapV3Pool(pool).token0();
        uint160 sqrtPrice = token0 == WHSK
            ? sqrtPriceX96(80000, 1e18) // 0.08 oUSDT per WHSK (raw)
            : sqrtPriceX96(125 * 1e11, 1); // 12.5 WHSK per oUSDT (raw)
        IUniswapV3Pool(pool).initialize(sqrtPrice);
        console.log("Pool initialized, sqrtPriceX96:", uint256(sqrtPrice));

        // 3. Enable TWAP observations (needed for observe() / TWAP reads).
        IUniswapV3Pool(pool).increaseObservationCardinalityNext(50);
        console.log("Observation cardinality increased to 50");

        // 4. Seed full-range liquidity: 0.05 WHSK + 0.004 oUSDT desired
        //    (0.05 WHSK at 0.08 oUSDT/WHSK = 0.004 oUSDT = 4,000 units).
        IERC20(WHSK).approve(NPM, 0.06 ether);
        IERC20(ousdt).approve(NPM, 100_000);
        (uint256 tokenId, uint128 liquidity,,) = INonfungiblePositionManager(NPM).mint(
            INonfungiblePositionManager.MintParams({
                token0: token0,
                token1: token0 == WHSK ? ousdt : WHSK,
                fee: 3000,
                tickLower: -887220,
                tickUpper: 887220,
                amount0Desired: token0 == WHSK ? 0.05 ether : 4_000,
                amount1Desired: token0 == WHSK ? 4_000 : 0.05 ether,
                amount0Min: 0,
                amount1Min: 0,
                recipient: owner,
                deadline: block.timestamp + 1 hours
            })
        );
        console.log("Position minted, tokenId:", tokenId, "liquidity:", uint256(liquidity));

        vm.stopBroadcast();

        string memory json = "pool";
        vm.serializeAddress(json, "pool", pool);
        vm.serializeUint(json, "positionTokenId", tokenId);
        string memory out = vm.serializeUint(json, "liquidity", uint256(liquidity));
        vm.writeJson(out, "./deployments/pool.json");
        console.log("Wrote ./deployments/pool.json");
    }
}
