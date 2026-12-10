use crate::WalletError;
use k256::ecdsa::{RecoveryId, Signature, SigningKey};

pub fn sign_prehash(key: &SigningKey, hash: &[u8; 32]) -> Result<(Signature, RecoveryId), WalletError> {
    key.sign_prehash_recoverable(hash)
        .map_err(|e| WalletError::Crypto(e.to_string()))
}
