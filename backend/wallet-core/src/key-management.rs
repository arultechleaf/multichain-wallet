use crate::{derivation, mnemonic, WalletError};
use k256::ecdsa::SigningKey;

pub fn evm_signing_key(phrase: &str, index: u32) -> Result<SigningKey, WalletError> {
    let seed = mnemonic::to_seed(phrase, "")?;
    let xprv = derivation::derive(&seed, &derivation::evm_path(index))?;
    Ok(xprv.private_key().clone())
}
