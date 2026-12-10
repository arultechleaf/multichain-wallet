const { getDefaultConfig } = require('expo/metro-config');
const fs = require('fs');
const path = require('path');

const config = getDefaultConfig(__dirname);

/**
 * ethers bundles an older @noble/hashes that imports "@noble/hashes/crypto.js", a path that
 * package's "exports" doesn't list. Metro warns, then falls back. Resolve it to the file directly.
 */
const resolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@noble/hashes/crypto.js' || moduleName === '@noble/hashes/crypto') {
    // Nearest node_modules/@noble/hashes above the importing file (ethers' own copy first).
    for (let dir = path.dirname(context.originModulePath); dir !== path.dirname(dir); dir = path.dirname(dir)) {
      const file = path.join(dir, 'node_modules', '@noble', 'hashes', 'crypto.js');
      if (fs.existsSync(file)) return { type: 'sourceFile', filePath: file };
    }
  }
  return (resolve ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
