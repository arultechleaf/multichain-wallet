import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Contract, JsonRpcProvider, formatEther } from 'ethers';
import { CHAINS, ChainInfo } from './chains';
import { PROOF_CHAIN_REGISTRY_ABI } from './abi/proof-chain-registry.abi';

/** RPC connections and contract access. The backend never holds private keys. */
@Injectable()
export class BlockchainService {
  private readonly providers = new Map<string, JsonRpcProvider>();

  constructor(private readonly config: ConfigService) {}

  chains(): ChainInfo[] {
    return CHAINS;
  }

  chain(id: string): ChainInfo {
    const c = CHAINS.find((x) => x.id === id);
    if (!c) throw new BadRequestException(`Unsupported chain: ${id}`);
    return c;
  }

  provider(chainId: string): JsonRpcProvider {
    const c = this.chain(chainId);
    if (!this.providers.has(c.id)) {
      const url = this.config.get<string>(`rpc.${c.id}`)!;
      this.providers.set(c.id, new JsonRpcProvider(url, c.chainId, { staticNetwork: true }));
    }
    return this.providers.get(c.id)!;
  }

  async balance(chainId: string, address: string): Promise<string> {
    try {
      return formatEther(await this.provider(chainId).getBalance(address));
    } catch {
      throw new ServiceUnavailableException(`${chainId} RPC unreachable`);
    }
  }

  /** 'pending' | 'confirmed' | 'failed' | 'not_found' */
  async txStatus(chainId: string, hash: string) {
    try {
      const receipt = await this.provider(chainId).getTransactionReceipt(hash);
      if (receipt) return receipt.status === 1 ? 'confirmed' : 'failed';
      const tx = await this.provider(chainId).getTransaction(hash);
      return tx ? 'pending' : 'not_found';
    } catch {
      throw new ServiceUnavailableException(`${chainId} RPC unreachable`);
    }
  }

  /** Reads ProofChainRegistry.verify(hash) on the configured chain. */
  async verifyProof(hash: string) {
    const address = this.config.get<string>('proofRegistry.address');
    const chainId = this.config.get<string>('proofRegistry.chain')!;
    if (!address) throw new ServiceUnavailableException('PROOF_REGISTRY_ADDRESS not configured');
    const registry = new Contract(address, PROOF_CHAIN_REGISTRY_ABI, this.provider(chainId));
    try {
      const [exists, submitter, timestamp] = await registry.verify(hash);
      return { exists, submitter, timestamp: Number(timestamp), chainId, contract: address };
    } catch {
      throw new ServiceUnavailableException(`${chainId} RPC unreachable`);
    }
  }
}
