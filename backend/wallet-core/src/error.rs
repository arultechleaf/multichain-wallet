use thiserror::Error;

#[derive(Debug, Error)]
pub enum WalletError {
    #[error("invalid mnemonic")]
    InvalidMnemonic,
    #[error("derivation failed: {0}")]
    Derivation(String),
    #[error("crypto error: {0}")]
    Crypto(String),
}
