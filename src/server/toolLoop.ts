import crypto from 'node:crypto';
import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import type {
  AiChatMessage,
  ChatMessage,
  ToolCallRecord,
  ToolChatMessage,
  ToolExecutionStep,
  ToolLoopRequest,
  ToolLoopResponse,
  ToolName,
} from '../shared/types.ts';
import { executeResearchTool, VALID_TOOL_NAMES } from './tools.ts';

const DEFAULT_MODEL = 'gemini-4-hydrogen';

const DEFAULT_SYSTEM_INSTRUCTION = `You are a rigorous multi-source research assistant powering a LangChain-style tool-calling loop API.
You have access to four specialized research tools:
- duckduckgo_search (DuckDuckGoSearchRun): live web search for news, docs, and current information.
- wikipedia_query (WikipediaQueryRun): structured encyclopedia background and definitions.
- arxiv_query (ArxivQueryRun): academic preprints in AI, CS, physics, and math.
- pubmed_query (PubmedQueryRun): peer-reviewed biomedical and clinical research articles.

Guidelines:
1. Call the most appropriate tool(s) whenever factual verification, recent developments, academic papers, or biomedical evidence are needed. You may invoke multiple tools in parallel or across loop iterations to synthesize perspectives.
2. Cite concrete titles, PMIDs, ArXiv URLs, or web links returned by the tools. Never fabricate citations or URLs.
3. Structure your final answer clearly in concise Markdown with direct takeaways and linked references.`;

const TOOL_DECLARATIONS: Record<ToolName, FunctionDeclaration> = {
  duckduckgo_search: {
    name: 'duckduckgo_search',
    description:
      'DuckDuckGoSearchRun: Search the live web via DuckDuckGo for current events, general knowledge, documentation, and websites.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Search query string to run on DuckDuckGo.',
        },
        max_results: {
          type: Type.INTEGER,
          description: 'Maximum number of results to return (1 to 8, default 5).',
        },
      },
      required: ['query'],
    },
  },
  wikipedia_query: {
    name: 'wikipedia_query',
    description:
      'WikipediaQueryRun(WikipediaAPIWrapper): Look up encyclopedia topics, concepts, biographies, and structured summaries on Wikipedia.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Topic or article query to search on Wikipedia.',
        },
        max_results: {
          type: Type.INTEGER,
          description: 'Maximum number of Wikipedia articles to return (1 to 5, default 3).',
        },
      },
      required: ['query'],
    },
  },
  arxiv_query: {
    name: 'arxiv_query',
    description:
      'ArxivQueryRun: Search ArXiv for academic preprints and research papers in CS, ML/AI, physics, mathematics, and quantitative fields.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Keywords, paper title, or author query for ArXiv.',
        },
        max_results: {
          type: Type.INTEGER,
          description: 'Maximum number of ArXiv papers to return (1 to 6, default 4).',
        },
      },
      required: ['query'],
    },
  },
  pubmed_query: {
    name: 'pubmed_query',
    description:
      'PubmedQueryRun: Search NCBI PubMed for peer-reviewed biomedical, medical, genetics, and clinical research abstracts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Biomedical keywords, condition, drug, or study query for PubMed.',
        },
        max_results: {
          type: Type.INTEGER,
          description: 'Maximum number of PubMed articles to return (1 to 6, default 4).',
        },
      },
      required: ['query'],
    },
  },
};

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isValidToolName(name: string): name is ToolName {
  return (VALID_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * Converts flat LangChain-compatible chat_history into Gemini Content[]
 * so follow-up turns preserve full prior context without nesting arrays.
 */
function historyToGeminiContents(
  chatHistory: ChatMessage[],
  userMessage: string,
): Content[] {
  const contents: Content[] = [];
  let i = 0;

  while (i < chatHistory.length) {
    const msg = chatHistory[i];
    if (msg.type === 'human') {
      contents.push({
        role: 'user',
        parts: [{ text: msg.content }],
      });
      i += 1;
    } else if (msg.type === 'ai') {
      const parts: Part[] = [];
      if (msg.content) {
        parts.push({ text: msg.content });
      }
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        // Group prior tool calls as readable context in historical turns so we
        // don't hit missing thoughtSignature issues across separate HTTP requests.
        const summaryLines = msg.tool_calls.map(
          (tc) => `[Called ${tc.name} with ${JSON.stringify(tc.args)}]`,
        );
        parts.push({ text: summaryLines.join('\n') });
      }
      if (parts.length > 0) {
        contents.push({ role: 'model', parts });
      }
      i += 1;
    } else if (msg.type === 'tool') {
      // Collect contiguous tool observations into a single user context turn
      const toolBlocks: string[] = [];
      while (i < chatHistory.length && chatHistory[i].type === 'tool') {
        const toolMsg = chatHistory[i] as ToolChatMessage;
        toolBlocks.push(
          `Tool observation (${toolMsg.name}, call_id=${toolMsg.tool_call_id}):\n${toolMsg.content}`,
        );
        i += 1;
      }
      contents.push({
        role: 'user',
        parts: [{ text: toolBlocks.join('\n\n') }],
      });
    } else {
      i += 1;
    }
  }

  contents.push({
    role: 'user',
    parts: [{ text: userMessage }],
  });

  return contents;
}

export async function runToolLoop(
  request: ToolLoopRequest,
): Promise<ToolLoopResponse> {
  const startedAt = Date.now();
  const userMessage = request.user_message.trim();
  const previousHistory: ChatMessage[] = Array.isArray(request.chat_history)
    ? request.chat_history
    : [];

  // Mirror the exact `if user_message in ["exit", "stop"]: break` loop convention
  if (userMessage.toLowerCase() === 'exit' || userMessage.toLowerCase() === 'stop') {
    const stopAiMessage: AiChatMessage = {
      type: 'ai',
      content:
        'Session loop terminated on command (`exit` / `stop`). Reset or send a new message to start a fresh turn.',
      timestamp: new Date().toISOString(),
    };
    return {
      terminated: true,
      response: stopAiMessage,
      internal_history: [],
      chat_history: [...previousHistory],
      trace: {
        iterations: 0,
        duration_ms: Date.now() - startedAt,
        tools_invoked: [],
        model: DEFAULT_MODEL,
        steps: [],
      },
    };
  }

  const enabledTools: ToolName[] =
    request.enabled_tools && request.enabled_tools.length > 0
      ? request.enabled_tools.filter(isValidToolName)
      : [...VALID_TOOL_NAMES];

  const maxIterations = Math.max(1, Math.min(8, request.max_iterations ?? 5));
  const systemInstruction =
    request.system_instruction?.trim() || DEFAULT_SYSTEM_INSTRUCTION;

  const declarations = enabledTools.map((name) => TOOL_DECLARATIONS[name]);
  const ai = getGeminiClient();

  const geminiContents: Content[] = historyToGeminiContents(
    previousHistory,
    userMessage,
  );

  const internalHistory: Array<AiChatMessage | ToolChatMessage> = [];
  const traceSteps: ToolExecutionStep[] = [];
  const toolsInvokedSet = new Set<ToolName>();

  let finalAiMessage: AiChatMessage | null = null;
  let iteration = 0;

  while (iteration < maxIterations) {
    iteration += 1;

    const modelResponse = await ai.models.generateContent({
      model: DEFAULT_MODEL,
      contents: geminiContents,
      config: {
        systemInstruction,
        tools: declarations.length > 0 ? [{ functionDeclarations: declarations }] : undefined,
      },
    });

    const candidateContent = modelResponse.candidates?.[0]?.content;
    const functionCalls = modelResponse.functionCalls ?? [];

    if (functionCalls.length > 0 && iteration < maxIterations) {
      // Preserve exact model Content (including thought signatures) for the live loop
      if (candidateContent) {
        geminiContents.push(candidateContent);
      }

      const normalizedCalls: ToolCallRecord[] = functionCalls.map((fc) => {
        const resolvedName: ToolName = isValidToolName(fc.name ?? '')
          ? (fc.name as ToolName)
          : 'duckduckgo_search';
        return {
          id: fc.id || `call_${crypto.randomUUID().slice(0, 8)}`,
          name: resolvedName,
          args: (fc.args ?? {}) as Record<string, unknown>,
        };
      });

      const assistantToolCallMsg: AiChatMessage = {
        type: 'ai',
        content: modelResponse.text?.trim() ?? '',
        tool_calls: normalizedCalls,
        timestamp: new Date().toISOString(),
      };
      internalHistory.push(assistantToolCallMsg);

      // Execute all requested tool calls in parallel for low latency
      const executions = await Promise.all(
        normalizedCalls.map(async (tc) => {
          toolsInvokedSet.add(tc.name);
          const rawQuery =
            typeof tc.args.query === 'string' && tc.args.query.trim().length > 0
              ? tc.args.query
              : userMessage;
          const rawMax =
            typeof tc.args.max_results === 'number'
              ? tc.args.max_results
              : undefined;
          const result = await executeResearchTool(tc.name, rawQuery, rawMax);
          return { tc, result };
        }),
      );

      const functionResponseParts: Part[] = [];

      for (const { tc, result } of executions) {
        const toolMessage: ToolChatMessage = {
          type: 'tool',
          name: tc.name,
          tool_call_id: tc.id,
          content: result.output,
          duration_ms: result.duration_ms,
          status: result.status,
          timestamp: new Date().toISOString(),
        };
        internalHistory.push(toolMessage);

        traceSteps.push({
          iteration,
          tool_call_id: tc.id,
          tool: tc.name,
          args: tc.args,
          output: result.output,
          items: result.items,
          duration_ms: result.duration_ms,
          status: result.status,
        });

        functionResponseParts.push({
          functionResponse: {
            id: tc.id,
            name: tc.name,
            response: {
              status: result.status,
              output: result.output,
            },
          },
        });
      }

      geminiContents.push({
        role: 'user',
        parts: functionResponseParts,
      });
      continue;
    }

    // No further tool calls (or reached maxIterations) -> produce final response
    let finalText = modelResponse.text?.trim() ?? '';

    if (!finalText && functionCalls.length > 0) {
      // Max iterations reached while model still wanted another tool call:
      // synthesize a final answer from gathered tool observations without tools.
      const synthesisResponse = await ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents: [
          ...geminiContents,
          {
            role: 'user',
            parts: [
              {
                text: 'Please synthesize your final answer now using the tool results already collected.',
              },
            ],
          },
        ],
        config: {
          systemInstruction,
        },
      });
      finalText =
        synthesisResponse.text?.trim() ||
        'Completed tool calls, but no summary text was returned.';
    }

    finalAiMessage = {
      type: 'ai',
      content:
        finalText ||
        'I was unable to produce a response for that query. Please try rephrasing.',
      timestamp: new Date().toISOString(),
    };
    internalHistory.push(finalAiMessage);
    break;
  }

  if (!finalAiMessage) {
    finalAiMessage = {
      type: 'ai',
      content: 'Tool loop exited after reaching the configured iteration cap.',
      timestamp: new Date().toISOString(),
    };
    internalHistory.push(finalAiMessage);
  }

  // Exact flat history update matching the user's Python logic:
  // chat_history.append(HumanMessage(content=user_message))
  // chat_history.extend(result['internal_history'])
  const updatedChatHistory: ChatMessage[] = [
    ...previousHistory,
    {
      type: 'human',
      content: userMessage,
      timestamp: new Date().toISOString(),
    },
    ...internalHistory,
  ];

  return {
    terminated: false,
    response: finalAiMessage,
    internal_history: internalHistory,
    chat_history: updatedChatHistory,
    trace: {
      iterations: iteration,
      duration_ms: Date.now() - startedAt,
      tools_invoked: Array.from(toolsInvokedSet),
      model: DEFAULT_MODEL,
      steps: traceSteps,
    },
  };
}
