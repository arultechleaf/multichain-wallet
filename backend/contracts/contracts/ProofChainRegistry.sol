// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Anchors document/data hashes on-chain as proofs of existence.
contract ProofChainRegistry {
    struct Proof { address submitter; uint64 timestamp; }
    mapping(bytes32 => Proof) public proofs;
    event ProofAnchored(bytes32 indexed hash, address indexed submitter, uint64 timestamp);

    function anchor(bytes32 hash) external {
        require(proofs[hash].timestamp == 0, "already anchored");
        proofs[hash] = Proof(msg.sender, uint64(block.timestamp));
        emit ProofAnchored(hash, msg.sender, uint64(block.timestamp));
    }

    function verify(bytes32 hash) external view returns (bool, address, uint64) {
        Proof memory p = proofs[hash];
        return (p.timestamp != 0, p.submitter, p.timestamp);
    }
}
