// Upstream @walletconnect pino Logger types conflict with this project's
// TypeScript version; treat the SDK surface as untyped (runtime-checked).
declare module '@walletconnect/core';
declare module '@walletconnect/web3wallet';
declare module '@walletconnect/utils';
