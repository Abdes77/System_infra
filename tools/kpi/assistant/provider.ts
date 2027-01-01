// The provider of the model, for the KPIs of the assistant that measure time (KAS6, KAS8, KAS10): it
// answers at `fetch`, so everything up to the request is the product's and the AI SDK's own work, and every
// request to a model is seen here, the one for a permit too. A request leaves this machine never: any
// other address throws.
export interface Asked {
  /** When the request began, in milliseconds of `Date.now`. */
  at: number;
  /** Until it was answered. */
  ms: number;
  permit: boolean;
}
export interface ModelRequest {
  permit: boolean;
  /** The texts of the user's messages, the last one last. */
  texts: string[];
  /** How many times the model has used tools since the last of them. */
  step: number;
  /** Whether this step may use tools. */
  tools: boolean;
}
export type Say = {
  waitMs?: number;
  status?: number;
  tools?: [name: string, input: unknown][];
  text?: string;
};

interface Block {
  type: string;
  text?: string;
}
interface Body {
  model: string;
  system?: string | Block[];
  messages: { role: string; content: string | Block[] }[];
  tools?: unknown[];
  tool_choice?: { type: string };
}

const blocksOf = (content: string | Block[]): Block[] =>
  typeof content === 'string' ? [{ type: 'text', text: content }] : content;

function requestOf(body: Body): ModelRequest {
  const system = JSON.stringify(body.system ?? '');
  const isAsked = ({ role, content }: Body['messages'][number]) =>
    role === 'user' && blocksOf(content).some(({ type }) => type === 'text');
  const last = body.messages.findLastIndex(isAsked);
  return {
    permit: system.includes('You read one message that a user typed'),
    texts: body.messages.filter(isAsked).map(({ content }) =>
      blocksOf(content)
        .map(({ text }) => text ?? '')
        .join('\n'),
    ),
    step: body.messages.slice(last + 1).filter(({ role }) => role === 'assistant').length,
    tools: (body.tools?.length ?? 0) > 0 && body.tool_choice?.type !== 'none',
  };
}

let calls = 0;
function answerOf({ tools = [], text }: Say, model: string): unknown {
  const content = [
    ...(text === undefined ? [] : [{ type: 'text', text }]),
    ...tools.map(([name, input]) => {
      calls += 1;
      return { type: 'tool_use', id: `toolu_${process.pid}_${calls}`, name, input };
    }),
  ];
  return {
    id: `msg_${calls}`,
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason: tools.length > 0 ? 'tool_use' : 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 20 },
  };
}

const sleep = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

/** Every request since the program last looked, in the order they began. */
export const asked: Asked[] = [];

/** Takes the place of the provider; `say` answers each request, `then` hears of it as it begins. */
export function answerModels(
  say: (request: ModelRequest) => Say | Promise<Say>,
  then: (request: ModelRequest) => void = () => {},
): void {
  // No key: a word that makes the product ask the provider, which is this file.
  process.env.ANTHROPIC_API_KEY = 'stand-in';
  process.env.AI_MODEL = 'claude-sonnet-5-5';
  globalThis.fetch = async (input, init) => {
    const at = Date.now();
    const url = input instanceof Request ? input.url : String(input);
    if (!/^https:\/\/api\.anthropic\.com\/v1\/messages$/.test(url)) {
      throw new Error('a request that is not to the model');
    }
    const started = performance.now();
    const body = JSON.parse(String(init?.body)) as Body;
    const request = requestOf(body);
    const entry: Asked = { at, ms: 0, permit: request.permit };
    asked.push(entry);
    then(request);
    try {
      const answer = await say(request);
      if (answer.waitMs) await sleep(answer.waitMs, init?.signal);
      const status = answer.status ?? 200;
      const type = status === 429 ? 'rate_limit_error' : 'api_error';
      const error = { type: 'error', error: { type, message: 'the stand-in refuses' } };
      return Response.json(status === 200 ? answerOf(answer, body.model) : error, { status });
    } finally {
      entry.ms = performance.now() - started;
    }
  };
}
