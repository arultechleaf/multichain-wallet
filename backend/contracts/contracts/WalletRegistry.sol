// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Lets an address opt in to publishing a public metadata URI.
contract WalletRegistry {
    mapping(address => string) public metadataURI;
    event Registered(address indexed wallet, string uri);

    function register(string calldata uri) external {
        metadataURI[msg.sender] = uri;
        emit Registered(msg.sender, uri);
    }
}
