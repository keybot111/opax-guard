// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title OPAX Mock USDT (oUSDT)
/// @notice Testnet-only mock stablecoin for the OPAX Guard demo on HSK Chain
///         testnet. 6 decimals like real USDT. NOT real money, NOT a real
///         stablecoin: the owner mints it solely to seed the demo pool and
///         fund the demo vault. Never deploy this on mainnet.
contract MockUSDT is ERC20, Ownable {
    constructor(address owner_) ERC20("OPAX Mock USDT", "oUSDT") Ownable(owner_) {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}
