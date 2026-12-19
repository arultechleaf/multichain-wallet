import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Contract, FetchRequest, JsonRpcProvider, formatEther, isError } from 'ethers';
import { CHAINS, ChainInfo } from './chains';
import { PROOF_CHAIN_REGISTRY_ABI } from './abi/proof-chain-registry.abi';

/** RPC connections and contract access. The backend never holds private keys. */
@Injectable()
export class BlockchainService {
  /** url -> connection */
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

  private connect(url: string, chainId: number): JsonRpcProvider {
    let p = this.providers.get(url);
    if (!p) {
      const req = new FetchRequest(url);
      req.timeout = 8000; // move to the next node instead of waiting ethers' default 5 minutes
      p = new JsonRpcProvider(req, chainId, { staticNetwork: true });
      this.providers.set(url, p);
    }
    return p;
  }

  /** Reads from the configured node, then each backup. A contract's revert is an answer, not a node failure. */
  private async read<T>(chainId: string, fn: (p: JsonRpcProvider) => Promise<T>): Promise<T> {
    const c = this.chain(chainId);
    const urls = [this.config.get<string>(`rpc.${c.id}`)!, ...(this.config.get<string[]>(`rpcFallback.${c.id}`) ?? [])];
    for (const url of urls) {
      try {
        return await fn(this.connect(url, c.chainId));
      } catch (e) {
        if (isError(e, 'CALL_EXCEPTION')) break;
      }
    }
    throw new ServiceUnavailableException(`${chainId} RPC unreachable`);
  }

  async balance(chainId: string, address: string): Promise<string> {
    return this.read(chainId, async (p) => formatEther(await p.getBalance(address)));
  }

  /** 'pending' | 'confirmed' | 'failed' | 'not_found' */
  async txStatus(chainId: string, hash: string) {
    return this.read(chainId, async (p) => {
      const receipt = await p.getTransactionReceipt(hash);
      if (receipt) return receipt.status === 1 ? ('confirmed' as const) : ('failed' as const);
      return (await p.getTransaction(hash)) ? ('pending' as const) : ('not_found' as const);
    });
  }

  /** Reads ProofChainRegistry.verify(hash) on the configured chain. */
  async verifyProof(hash: string) {
    const address = this.config.get<string>('proofRegistry.address');
    const chainId = this.config.get<string>('proofRegistry.chain')!;
    if (!address) throw new ServiceUnavailableException('PROOF_REGISTRY_ADDRESS not configured');
    return this.read(chainId, async (p) => {
      const [exists, submitter, timestamp] = await new Contract(address, PROOF_CHAIN_REGISTRY_ABI, p).verify(hash);
      return { exists, submitter, timestamp: Number(timestamp), chainId, contract: address };
    });
  }
}
