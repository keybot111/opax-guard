// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {OpaxGuardVault} from "../src/OpaxGuardVault.sol";
import {MockUSDT} from "../src/MockUSDT.sol";

/// @notice Deploy OPAX Guard (MockUSDT + Vault) to HSK Chain testnet (133).
/// @dev Run: forge script script/Deploy.s.sol --rpc-url https://testnet.hsk.xyz --broadcast
///      Env: DEPLOYER_KEY (owner), AGENT_ADDRESS.
///      No mainnet, no real money: testnet only.
contract Deploy is Script {
    address constant ROUTER = 0xa6914E66690c6794244B5f66a09eAEbf66254237;
    address constant QUOTER = 0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC;
    address constant WHSK = 0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6;

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_KEY");
        address agent = vm.envAddress("AGENT_ADDRESS");
        address owner = vm.addr(deployerKey);

        vm.startBroadcast(deployerKey);

        MockUSDT ousdt = new MockUSDT(owner);
        console.log("MockUSDT (oUSDT) deployed:", address(ousdt));

        OpaxGuardVault vault = new OpaxGuardVault(
            ROUTER, QUOTER, WHSK, address(ousdt), 3000, agent, owner
        );
        console.log("OpaxGuardVault deployed:", address(vault));

        // Risk caps (testnet demo): 2 WHSK / 0.5 oUSDT per trade,
        // 5 WHSK / 1.0 oUSDT per day, 5% max drawdown, 1% max slippage.
        vault.setCaps(WHSK, 2 ether, 5 ether);
        vault.setCaps(address(ousdt), 500_000, 1_000_000);
        vault.setRiskParams(500, 100, 3000);
        console.log("Caps set. Agent:", agent, "Owner:", owner);

        // Seed the demo: mint 10,000 oUSDT to the owner for pool + vault funding.
        ousdt.mint(owner, 10_000_000_000);
        console.log("Minted 10000 oUSDT to owner");

        vm.stopBroadcast();

        // Persist addresses for the agent + dashboard.
        string memory json = "deployment";
        vm.serializeAddress(json, "ousdt", address(ousdt));
        vm.serializeAddress(json, "vault", address(vault));
        vm.serializeAddress(json, "agent", agent);
        vm.serializeAddress(json, "owner", owner);
        vm.serializeUint(json, "chainId", 133);
        string memory out = vm.serializeAddress(json, "whsk", WHSK);
        vm.writeJson(out, "./deployments/testnet.json");
        console.log("Wrote ./deployments/testnet.json");
    }
}
