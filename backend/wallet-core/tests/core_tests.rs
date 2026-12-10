use wallet_core::{address, encryption, key_management};

const PHRASE: &str = "test test test test test test test test test test test junk";

#[test]
fn derives_known_hardhat_address() {
    let key = key_management::evm_signing_key(PHRASE, 0).unwrap();
    let addr = address::evm_address(key.verifying_key());
    assert_eq!(addr, "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266");
}

#[test]
fn encrypt_roundtrip() {
    let key = [7u8; 32];
    let ct = encryption::encrypt(&key, b"secret").unwrap();
    assert_eq!(encryption::decrypt(&key, &ct).unwrap(), b"secret");
}
