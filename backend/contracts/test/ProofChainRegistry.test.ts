import { expect } from 'chai';
import { ethers } from 'hardhat';

describe('ProofChainRegistry', () => {
  it('anchors and verifies a hash', async () => {
    const reg = await ethers.deployContract('ProofChainRegistry');
    const h = ethers.id('hello');
    await reg.anchor(h);
    const [ok] = await reg.verify(h);
    expect(ok).to.equal(true);
    await expect(reg.anchor(h)).to.be.revertedWith('already anchored');
  });
});
