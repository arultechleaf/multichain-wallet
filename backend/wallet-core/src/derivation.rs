use crate::WalletError;
use bip32::{DerivationPath, XPrv};

pub fn evm_path(index: u32) -> String {
    format!("m/44'/60'/0'/0/{index}")
}

pub fn derive(seed: &[u8; 64], path: &str) -> Result<XPrv, WalletError> {
    let p: DerivationPath = path
        .parse()
        .map_err(|e: bip32::Error| WalletError::Derivation(e.to_string()))?;
    XPrv::derive_from_path(seed, &p).map_err(|e| WalletError::Derivation(e.to_string()))
}
