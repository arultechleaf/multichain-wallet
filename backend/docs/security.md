# Security

- The mnemonic is stored only in hardware-backed secure storage (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`).
- Signing requires biometric or device authentication (`requireAuthentication`).
- Every transaction shows a readable confirmation before signing.
- Backups are encrypted with an scrypt-derived key and AES-256-GCM.
- No private data is sent to the backend.
