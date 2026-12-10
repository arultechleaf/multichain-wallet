import { Throttle } from '@nestjs/throttler';
import Anthropic from '@anthropic-ai/sdk';
import {
  BadRequestException, Body, Controller, HttpException, Injectable, Logger, Module, Post, ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthUser, JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/guards/current-user.decorator';
import { AiAction, QuoteCard, buildTools } from './ai.tools';

interface ChatMessage { role: 'user' | 'assistant'; content: string }

/** What the app shares about the open wallet so answers can refer to it. Public on-chain data only. */
interface WalletContext {
  network?: string;
  chainId?: string;
  symbol?: string;
  testnet?: boolean;
  address?: string;
  /** This wallet's address on every chain id (public), so quotes and swaps can target any chain. */
  addresses?: Record<string, string>;
  balance?: string;
  usdPrice?: number | null;
  /** Tokens held on the open network, with live USD value. */
  tokens?: { symbol: string; balance: string; usd?: number | null }[];
  portfolioUsd?: number | null;
  recent?: { direction: string; amount: string; counterparty: string; status: string; timestamp: number | null }[];
}

const SYSTEM = `You are the assistant inside ProofChain Wallet, a non-custodial multichain crypto wallet.
Networks (app chain ids): ethereum, bitcoin, solana, tron, polygon, bnb, avalanche, arbitrum, optimism, base; testnets include sepolia.

What the app can do, so you can explain and guide:
- Send and Receive on every network.
- Swap through LI.FI: same-chain and cross-chain (e.g. ETH on Ethereum to USDT on Tron, SOL to BTC), on all mainnets including Bitcoin (SegWit or Taproot address needed) and Tron. Testnet swaps only on Ethereum Sepolia (Uniswap: ETH, USDC, WETH). Cross-chain swaps take minutes; the app tracks them until the funds arrive. Selling a token on EVM or Tron needs a one-time approval.
- The dashboard shows every token the user holds with live prices and a total portfolio value.
- Live market (Settings > Live market): top 10 coins by 24h volume; tapping one opens its chart, the user's balance and Swap.

Tools: use get_market_top, get_coin_price and get_swap_quote for live numbers instead of guessing. Quote first when they ask "how much would I get".
Buttons: whenever the user asks to swap, buy, sell, convert or send, you must call open_swap or open_send in the same reply (after any quote), and open_token when they want to see a coin. Only mention a button if you called the tool that adds it.

Style: short, clear, plain language. Plain text only: no markdown, no ** or #, no tables; use short lines or "- " lists. Use the wallet data given in the latest system message. Prices are USD unless asked otherwise.

Rules:
- Never ask for, accept or repeat a recovery phrase or private key. If the user pastes one, tell them to treat it as compromised and move funds to a new wallet.
- You cannot send, sign or approve anything; buttons only open screens. The user confirms with their fingerprint.
- For open_send, only use a recipient address the user typed themselves in this conversation.
- No financial advice or price predictions. You may explain how prices, fees and routes work.
- Testnet coins have no real value.
- If data is missing or a tool fails, say so instead of guessing.`;

const MAX_MESSAGES = 20;
const MAX_CHARS = 4000;

export interface ChatReply { reply: string; model?: string; actions: AiAction[]; cards: QuoteCard[] }

@Injectable()
export class AiService {
  private readonly log = new Logger('AiService');
  /** Simple per-user limit: 20 requests a minute. */
  private readonly hits = new Map<string, number[]>();
  private readonly claude: Anthropic | null;

  constructor(private readonly config: ConfigService) {
    // Zero-arg client: ANTHROPIC_API_KEY (or an `ant auth login` profile) from the environment.
    this.claude = process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN ? new Anthropic() : null;
  }

  async chat(userId: string, messages: ChatMessage[], wallet?: WalletContext): Promise<ChatReply> {
    this.rateLimit(userId);
    const clean = (messages ?? [])
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
      .slice(-MAX_MESSAGES)
      .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
    // History must start with the user and end with their new message.
    while (clean.length && clean[0].role !== 'user') clean.shift();
    if (!clean.length || clean[clean.length - 1].role !== 'user') throw new BadRequestException('Send a user message');

    if (this.claude) {
      try {
        return this.finish(await this.chatClaude(clean, wallet));
      } catch (e) {
        if (e instanceof HttpException) throw e;
        this.log.warn(`claude failed, trying Groq: ${(e as Error)?.message}`);
        if (!this.config.get<string>('ai.groqKey')) throw this.toHttp(e);
      }
    }
    return this.finish(await this.chatGroq(clean, wallet));
  }

  /**
   * Every quote gets a matching Swap button (models sometimes describe a button without adding it),
   * and fake "[button]" lines the model typed as text are removed.
   */
  private finish(r: ChatReply): ChatReply {
    for (const c of r.cards) {
      const has = r.actions.some((a) => a.type === 'swap' && a.params.fromChain === c.fromChain && a.params.toChain === c.toChain && a.params.toToken.toUpperCase() === c.toToken.toUpperCase());
      if (!has) {
        r.actions.push({
          type: 'swap',
          label: `Swap ${c.amount} ${c.fromToken} → ${c.toToken}`,
          params: { fromChain: c.fromChain, toChain: c.toChain, fromToken: c.fromToken, toToken: c.toToken, amount: c.amount },
        });
      }
    }
    if (r.actions.length) r.reply = r.reply.replace(/^\s*\[[^\]\n]{2,60}\]\s*$/gm, '').trim();
    return r;
  }

  /** Claude with tools: live market/price/quote lookups and app buttons. */
  private async chatClaude(history: ChatMessage[], wallet?: WalletContext): Promise<ChatReply> {
    const actions: AiAction[] = [];
    const cards: QuoteCard[] = [];
    const tools = buildTools(wallet?.addresses ?? {}, actions, cards);

    const runner = this.claude!.beta.messages.toolRunner({
      model: this.config.get<string>('ai.claudeModel') || 'claude-opus-5-5',
      max_tokens: 4000,
      max_iterations: 6,
      // Chat answers stay fast at low effort; tools still get called when needed.
      output_config: { effort: 'low' },
      // If a safety classifier declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // Stable prefix (tools + system) is cached; per-request wallet data goes after it.
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      tools,
      messages: [
        ...history,
        { role: 'system', content: `Wallet data (JSON, public info only):\n${JSON.stringify(wallet ?? {})}` },
      ],
    });
    const final = await runner.runUntilDone();

    if (final.stop_reason === 'refusal') {
      return { reply: "Sorry, I can't help with that one.", model: final.model, actions: [], cards: [] };
    }
    const reply = final.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    return { reply: reply || '(no answer)', model: final.model, actions, cards };
  }

  private toHttp(e: unknown) {
    if (e instanceof Anthropic.RateLimitError) return new HttpException('AI is busy, try again in a moment', 429);
    if (e instanceof Anthropic.AuthenticationError) return new ServiceUnavailableException('AI key is invalid (check ANTHROPIC_API_KEY)');
    if (e instanceof Anthropic.APIError) return new ServiceUnavailableException(`AI request failed (${e.status ?? 'network'})`);
    return new ServiceUnavailableException('AI request failed');
  }

  /**
   * Groq (OpenAI-compatible chat API) with the same tools as Claude: live market, prices and
   * quotes, plus swap/send/token buttons. Loops while the model asks for tools (max 6 rounds).
   */
  private async chatGroq(clean: ChatMessage[], wallet?: WalletContext): Promise<ChatReply> {
    const key = this.config.get<string>('ai.groqKey');
    if (!key) throw new ServiceUnavailableException('AI is not configured (set ANTHROPIC_API_KEY or GROQ_API_KEY in backend/.env)');
    const actions: AiAction[] = [];
    const cards: QuoteCard[] = [];
    const tools = buildTools(wallet?.addresses ?? {}, actions, cards);
    const byName = new Map(tools.map((t) => [t.name, t]));
    // betaTool objects carry name / description / input_schema at runtime; the SDK's union type hides them.
    const toolDefs = tools.map((t) => {
      const d = t as unknown as { name: string; description?: string; input_schema: object };
      return { type: 'function', function: { name: d.name, description: d.description, parameters: d.input_schema } };
    });

    const msgs: any[] = [
      { role: 'system', content: `${SYSTEM}\n\nWallet data (JSON, public info only):\n${JSON.stringify(wallet ?? {})}` },
      ...clean,
    ];
    let model: string | undefined;

    const call = () => fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: this.config.get<string>('ai.groqModel'),
        temperature: 0.3,
        max_tokens: 1500,
        tools: toolDefs,
        tool_choice: 'auto',
        messages: msgs,
      }),
    });

    for (let round = 0; round < 6; round++) {
      let res = await call();
      // Free tier is ~8k tokens/minute: wait out a short limit once instead of failing.
      if (res.status === 429) {
        const wait = Number(res.headers.get('retry-after') ?? 0);
        if (wait > 0 && wait <= 15) {
          await new Promise((ok) => setTimeout(ok, wait * 1000 + 250));
          res = await call();
        }
      }
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        this.log.warn(`groq HTTP ${res.status}: ${json?.error?.message ?? ''}`);
        if (res.status === 429) throw new HttpException('AI is busy, try again in a moment', 429);
        throw new ServiceUnavailableException(`AI request failed (${res.status})`);
      }
      model = json?.model;
      const msg = json?.choices?.[0]?.message;
      const calls: { id: string; function: { name: string; arguments: string } }[] = msg?.tool_calls ?? [];
      if (!calls.length) return { reply: String(msg?.content ?? '').trim() || '(no answer)', model, actions, cards };

      // Run every requested tool, then send all results back in one round.
      msgs.push({ role: 'assistant', content: msg.content ?? '', tool_calls: msg.tool_calls });
      const results = await Promise.all(calls.map(async (c) => {
        const tool = byName.get(c.function.name);
        let content: string;
        try {
          if (!tool) throw new Error(`Unknown tool ${c.function.name}`);
          const out = await tool.run(JSON.parse(c.function.arguments || '{}'));
          content = typeof out === 'string' ? out : JSON.stringify(out);
        } catch (e) {
          content = `Error: ${(e as Error)?.message ?? 'tool failed'}`;
        }
        return { role: 'tool', tool_call_id: c.id, content };
      }));
      msgs.push(...results);
    }
    return { reply: 'That took too many steps. Try asking in a simpler way.', model, actions, cards };
  }

  private rateLimit(userId: string) {
    const now = Date.now();
    const recent = (this.hits.get(userId) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 20) throw new HttpException('Too many AI requests, wait a minute', 429);
    recent.push(now);
    this.hits.set(userId, recent);
  }
}

/** POST /api/ai/chat — signed-in users only (keeps the AI keys from being used by anyone). */
/** AI calls cost money: 12 / minute and 200 / day per client. */
@Throttle({ default: { ttl: 60_000, limit: 12 }, daily: { ttl: 86_400_000, limit: 200 } })
@Controller('ai')
@UseGuards(JwtAuthGuard)
class AiController {
  constructor(private readonly ai: AiService) {}

  @Post('chat')
  chat(@CurrentUser() u: AuthUser, @Body() body: { messages: ChatMessage[]; wallet?: WalletContext }) {
    return this.ai.chat(u.userId, body?.messages, body?.wallet);
  }
}

@Module({ controllers: [AiController], providers: [AiService] })
export class AiModule {}
