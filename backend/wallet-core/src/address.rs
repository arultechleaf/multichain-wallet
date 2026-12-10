use k256::ecdsa::VerifyingKey;
use sha3::{Digest, Keccak256};

pub fn evm_address(vk: &VerifyingKey) -> String {
    let pt = vk.to_encoded_point(false);
    let hash = Keccak256::digest(&pt.as_bytes()[1..]);
    format!("0x{}", hex::encode(&hash[12..]))
}
