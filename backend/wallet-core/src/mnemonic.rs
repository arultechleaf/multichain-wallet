use crate::WalletError;
use bip39::Mnemonic;

pub fn generate(words: usize) -> Result<String, WalletError> {
    Mnemonic::generate(words)
        .map(|m| m.to_string())
        .map_err(|_| WalletError::InvalidMnemonic)
}

pub fn to_seed(phrase: &str, passphrase: &str) -> Result<[u8; 64], WalletError> {
    let m = Mnemonic::parse(phrase).map_err(|_| WalletError::InvalidMnemonic)?;
    Ok(m.to_seed(passphrase))
}
