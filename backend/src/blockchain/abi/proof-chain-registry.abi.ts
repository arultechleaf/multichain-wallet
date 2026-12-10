/** ABI of smart-contracts/contracts/ProofChainRegistry.sol (read functions + event). */
export const PROOF_CHAIN_REGISTRY_ABI = [
  'function anchor(bytes32 hash)',
  'function verify(bytes32 hash) view returns (bool, address, uint64)',
  'event ProofAnchored(bytes32 indexed hash, address indexed submitter, uint64 timestamp)',
] as const;
