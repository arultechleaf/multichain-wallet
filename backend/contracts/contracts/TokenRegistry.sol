// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract TokenRegistry {
    address public owner;
    struct Token { string symbol; uint8 decimals; bool verified; }
    mapping(address => Token) public tokens;
    event TokenSet(address indexed token, string symbol, bool verified);

    constructor() { owner = msg.sender; }
    modifier onlyOwner() { require(msg.sender == owner, "not owner"); _; }

    function setToken(address token, string calldata symbol, uint8 decimals, bool verified) external onlyOwner {
        tokens[token] = Token(symbol, decimals, verified);
        emit TokenSet(token, symbol, verified);
    }
}
