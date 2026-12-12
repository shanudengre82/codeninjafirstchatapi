import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import type {
  ChatMessage,
  ToolChatMessage,
  ToolLoopRequest,
  ToolLoopResponse,
  ToolName,
} from '../shared/types';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface LoopTurnRecord {
  id: string;
  user_message: string;
  terminated: boolean;
  response_content: string;
  internal_history: ToolLoopResponse['internal_history'];
  trace: ToolLoopResponse['trace'];
  http_status: number;
  created_at: string;
}

interface InteractiveLoopViewProps {
  chatHistory: ChatMessage[];
  turns: LoopTurnRecord[];
  enabledTools: ToolName[];
  maxIterations: number;
  lastRequest: ToolLoopRequest | null;
  lastResponse: ToolLoopResponse | null;
  isRunning: boolean;
  errorMessage: string | null;
  terminated: boolean;
  onSendMessage: (message: string) => Promise<void>;
  onResetSession: () => void;
}

const SAMPLE_PROMPTS = [
  {
    title: 'Compare ArXiv papers & Wikipedia on speculative decoding',
    prompt:
      'Find recent ArXiv papers on speculative decoding for LLMs and compare them with Wikipedia’s overview of autoregressive decoding.',
    toolsHint: 'ArXiv · Wikipedia',
  },
  {
    title: 'PubMed evidence on CRISPR base editing trials',
    prompt:
      'Search PubMed for recent clinical studies on CRISPR base editing and summarize the main therapeutic targets and PMIDs.',
    toolsHint: 'PubMed',
  },
  {
    title: 'Live web + academic cross-check on retrieval-augmented generation',
    prompt:
      'Use DuckDuckGo and ArXiv to summarize the latest retrieval-augmented generation (RAG) benchmarks and key papers.',
    toolsHint: 'DuckDuckGo · ArXiv',
  },
  {
    title: 'Test loop termination command',
    prompt: 'stop',
    toolsHint: 'Mirrors exit/stop break',
  },
];

const TOOL_LABELS: Record<ToolName, string> = {
  duckduckgo_search: 'DuckDuckGoSearchRun',
  wikipedia_query: 'WikipediaQueryRun',
  arxiv_query: 'ArxivQueryRun',
  pubmed_query: 'PubmedQueryRun',
};

type InspectorTab = 'chat_history' | 'internal_history' | 'last_payload';

export function InteractiveLoopView({
  chatHistory,
  turns,
  enabledTools,
  maxIterations,
  lastRequest,
  lastResponse,
  isRunning,
  errorMessage,
  terminated,
  onSendMessage,
  onResetSession,
}: InteractiveLoopViewProps) {
  const [input, setInput] = useState('');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('chat_history');
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [copiedInspector, setCopiedInspector] = useState(false);
  const [showInspectorMobile, setShowInspectorMobile] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns.length, isRunning]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isRunning) return;
    setInput('');
    await onSendMessage(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (input.trim() && !isRunning) {
        const value = input.trim();
        setInput('');
        void onSendMessage(value);
      }
    }
  };

  const toggleStep = (stepKey: string) => {
    setExpandedSteps((prev) => ({ ...prev, [stepKey]: !prev[stepKey] }));
  };

  const inspectorPayload =
    inspectorTab === 'chat_history'
      ? chatHistory
      : inspectorTab === 'internal_history'
        ? (lastResponse?.internal_history ?? [])
        : {
            endpoint: 'POST /api/tool-loop',
            request: lastRequest ?? {
              user_message: '',
              chat_history: [],
              enabled_tools: enabledTools,
              max_iterations: maxIterations,
            },
            response_meta: lastResponse
              ? {
                  terminated: lastResponse.terminated,
                  trace: {
                    iterations: lastResponse.trace.iterations,
                    duration_ms: lastResponse.trace.duration_ms,
                    tools_invoked: lastResponse.trace.tools_invoked,
                    model: lastResponse.trace.model,
                  },
                }
              : null,
          };

  const inspectorJson = JSON.stringify(inspectorPayload, null, 2);

  const handleCopyInspector = async () => {
    try {
      await navigator.clipboard.writeText(inspectorJson);
      setCopiedInspector(true);
      setTimeout(() => setCopiedInspector(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted iframes
    }
  };

  const handleDownloadHistory = () => {
    const blob = new Blob([JSON.stringify(chatHistory, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `queryloop-chat-history-${Date.now()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const humanCount = chatHistory.filter((m) => m.type === 'human').length;
  const toolMsgCount = chatHistory.filter((m) => m.type === 'tool').length;

  return (
    <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
      {/* Main Conversation & Tool Loop Execution Stream */}
      <div className="flex flex-1 min-w-0 flex-col bg-white">
        {/* Compact Endpoint Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-6 py-3 bg-[#FAFAFA]">
          <div className="flex items-center gap-2.5 text-xs text-zinc-600 font-mono tabular-nums">
            <span className="font-semibold text-[#2563EB]">POST</span>
            <span className="text-zinc-900">/api/tool-loop</span>
            <span aria-hidden="true" className="text-zinc-300">
              ·
            </span>
            <span>{enabledTools.length} tools active</span>
            <span aria-hidden="true" className="text-zinc-300">
              ·
            </span>
            <span>{chatHistory.length} flat history items</span>
          </div>

          <button
            type="button"
            onClick={() => setShowInspectorMobile((v) => !v)}
            className="lg:hidden text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            {showInspectorMobile ? 'Hide State Inspector' : 'Show State Inspector'}
          </button>
        </div>

        {/* Conversation Scroll Area */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          {turns.length === 0 ? (
            <div className="mx-auto max-w-2xl py-6">
              <h1 className="text-xl font-semibold tracking-tight text-zinc-950 text-balance">
                Multi-Tool Research Agent Loop
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-zinc-600">
                Every turn invokes <code className="font-mono text-zinc-900">POST /api/tool-loop</code>{' '}
                with your flat <code className="font-mono text-zinc-900">chat_history</code>,
                dispatches DuckDuckGo, Wikipedia, ArXiv, and PubMed calls in a loop, and extends
                history with <code className="font-mono text-zinc-900">internal_history</code>.
              </p>

              <div className="mt-7">
                <div className="text-xs font-medium text-zinc-500 mb-3">
                  Try a sample loop invocation
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SAMPLE_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      disabled={isRunning}
                      onClick={() => void onSendMessage(item.prompt)}
                      className="group text-left rounded-lg border border-zinc-200 bg-white p-4 hover:border-zinc-400 hover:bg-zinc-50/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] disabled:opacity-50"
                    >
                      <div className="text-sm font-medium text-zinc-900 group-hover:text-[#2563EB] transition-colors">
                        {item.title}
                      </div>
                      <div className="mt-2 text-xs text-zinc-500 font-mono">
                        {item.toolsHint}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-8">
              {turns.map((turn, turnIndex) => {
                const toolMessages = turn.internal_history.filter(
                  (m): m is ToolChatMessage => m.type === 'tool',
                );

                return (
                  <article
                    key={turn.id}
                    className="space-y-4 pb-8 border-b border-zinc-200 last:border-b-0"
                  >
                    {/* Human turn */}
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-xs text-zinc-500 font-mono tabular-nums">
                        <span className="font-semibold text-zinc-800">HumanMessage</span>
                        <span aria-hidden="true">·</span>
                        <span>Turn {turnIndex + 1}</span>
                      </div>
                      <div className="text-[15px] font-medium text-zinc-950 leading-relaxed">
                        {turn.user_message}
                      </div>
                    </div>

                    {/* Tool execution steps */}
                    {turn.trace.steps.length > 0 && (
                      <div className="rounded-lg border border-zinc-200 bg-[#FAFAFA] divide-y divide-zinc-200">
                        <div className="flex items-center justify-between px-4 py-2.5 text-xs text-zinc-600 font-mono tabular-nums">
                          <span>
                            Tool loop executed {turn.trace.steps.length}{' '}
                            {turn.trace.steps.length === 1 ? 'call' : 'calls'} across{' '}
                            {turn.trace.iterations}{' '}
                            {turn.trace.iterations === 1 ? 'iteration' : 'iterations'}
                          </span>
                          <span>{(turn.trace.duration_ms / 1000).toFixed(2)}s</span>
                        </div>

                        {turn.trace.steps.map((step) => {
                          const stepKey = `${turn.id}:${step.tool_call_id}`;
                          const isOpen = Boolean(expandedSteps[stepKey]);
                          const queryText =
                            typeof step.args.query === 'string'
                              ? step.args.query
                              : JSON.stringify(step.args);

                          return (
                            <div key={stepKey}>
                              <button
                                type="button"
                                onClick={() => toggleStep(stepKey)}
                                className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-zinc-100/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB]"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {isOpen ? (
                                    <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                                  )}
                                  <span className="text-xs font-mono font-medium text-zinc-900 whitespace-nowrap shrink-0">
                                    {TOOL_LABELS[step.tool]}
                                  </span>
                                  <span className="text-xs text-zinc-500 truncate">
                                    {queryText}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 text-xs font-mono tabular-nums shrink-0">
                                  <span
                                    className={
                                      step.status === 'ok'
                                        ? 'text-[#16A34A]'
                                        : 'text-[#DC2626]'
                                    }
                                  >
                                    {step.status === 'ok' ? 'OK' : 'Error'}
                                  </span>
                                  <span aria-hidden="true" className="text-zinc-300">
                                    ·
                                  </span>
                                  <span className="text-zinc-500">{step.duration_ms}ms</span>
                                </div>
                              </button>

                              {isOpen && (
                                <div className="px-4 pb-4 pt-2 space-y-3 bg-white border-t border-zinc-200/80">
                                  <div className="text-xs text-zinc-500 font-mono">
                                    call_id: {step.tool_call_id} · args:{' '}
                                    {JSON.stringify(step.args)}
                                  </div>

                                  {step.items.length > 0 ? (
                                    <div className="divide-y divide-zinc-100 border border-zinc-200 rounded-md">
                                      {step.items.map((item, idx) => (
                                        <div key={idx} className="p-3 space-y-1">
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="text-xs font-semibold text-zinc-900">
                                              {item.title}
                                            </div>
                                            {item.url && (
                                              <a
                                                href={item.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-1 text-xs text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
                                              >
                                                Source
                                                <ExternalLink className="h-3 w-3" />
                                              </a>
                                            )}
                                          </div>
                                          {item.meta && (
                                            <div className="text-[11px] font-mono text-zinc-500">
                                              {item.meta}
                                            </div>
                                          )}
                                          <p className="text-xs leading-relaxed text-zinc-600 line-clamp-3">
                                            {item.snippet}
                                          </p>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <pre className="text-xs font-mono text-zinc-700 bg-zinc-50 p-3 rounded border border-zinc-200 whitespace-pre-wrap break-words max-h-56 overflow-y-auto">
                                      {step.output}
                                    </pre>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Final AI response */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 font-mono tabular-nums">
                        <span
                          className={
                            turn.terminated
                              ? 'font-semibold text-[#D97706]'
                              : 'font-semibold text-[#2563EB]'
                          }
                        >
                          {turn.terminated ? 'Loop Terminated' : 'AIMessage'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>HTTP {turn.http_status}</span>
                        <span aria-hidden="true">·</span>
                        <span>{(turn.trace.duration_ms / 1000).toFixed(2)}s</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          +{turn.internal_history.length} internal_history (
                          {toolMessages.length} tool)
                        </span>
                      </div>

                      <div className="pt-0.5">
                        <MarkdownRenderer content={turn.response_content} />
                      </div>
                    </div>
                  </article>
                );
              })}

              {isRunning && (
                <div className="flex items-center gap-3 py-4 text-sm text-zinc-600">
                  <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
                  <span>
                    Executing <code className="font-mono text-zinc-900">tool_loop</code> —
                    evaluating tools and synthesizing sources...
                  </span>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* Error banner if API fails */}
        {errorMessage && (
          <div className="mx-6 mb-3 rounded-md border border-[#DC2626]/30 bg-red-50 px-4 py-2.5 text-xs text-[#991B1B]">
            <span className="font-semibold">Request Error:</span> {errorMessage}
          </div>
        )}

        {/* Terminated banner mirroring break on exit/stop */}
        {terminated && (
          <div className="mx-6 mb-3 flex items-center justify-between gap-4 rounded-md border border-[#D97706]/30 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <span>
              Loop broke on <code className="font-mono font-semibold">exit</code> /{' '}
              <code className="font-mono font-semibold">stop</code> command. Start a fresh
              session or send a new message to resume.
            </span>
            <button
              type="button"
              onClick={onResetSession}
              className="inline-flex items-center gap-1.5 font-medium text-amber-950 hover:underline whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset History
            </button>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-zinc-200 bg-[#FAFAFA] px-6 py-4"
        >
          <div className="mx-auto max-w-3xl">
            <div className="flex items-end gap-3 rounded-lg border border-zinc-300 bg-white p-2 focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-[#2563EB]/15 transition-all">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isRunning}
                placeholder='Enter user_message (or type "exit" / "stop" to break the loop)...'
                aria-label="User message for tool loop"
                className="flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isRunning || !input.trim()}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#2563EB] px-4 text-xs font-medium text-white hover:bg-[#1D4ED8] transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Running
                  </>
                ) : (
                  <>
                    Invoke
                    <ArrowUp className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
              <span>Enter to invoke · Shift + Enter for newline</span>
              <span className="font-mono tabular-nums">
                {humanCount} human · {toolMsgCount} tool · max {maxIterations} loops
              </span>
            </div>
          </div>
        </form>
      </div>

      {/* Right State Inspector Pane */}
      <aside
        className={`${
          showInspectorMobile ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-[400px] xl:w-[440px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-zinc-200 bg-[#FAFAFA] min-h-0`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3">
          <div className="flex items-center gap-1 rounded-md bg-zinc-200/70 p-0.5">
            {(
              [
                { id: 'chat_history', label: 'chat_history' },
                { id: 'internal_history', label: 'internal_history' },
                { id: 'last_payload', label: 'Payload' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setInspectorTab(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                  inspectorTab === tab.id
                    ? 'bg-white text-zinc-950 font-medium shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyInspector}
              title="Copy JSON"
              className="inline-flex h-7 items-center gap-1 rounded border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedInspector ? (
                <>
                  <Check className="h-3 w-3 text-[#16A34A]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadHistory}
              disabled={chatHistory.length === 0}
              title="Download chat_history.json"
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 transition-colors disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Flattened history explanation */}
        <div className="border-b border-zinc-200 px-4 py-2.5 text-[11px] text-zinc-600 bg-white">
          {inspectorTab === 'chat_history' && (
            <span>
              Flat array updated via{' '}
              <code className="font-mono text-zinc-900">chat_history.append(HumanMessage)</code>{' '}
              + <code className="font-mono text-zinc-900">.extend(internal_history)</code>.
            </span>
          )}
          {inspectorTab === 'internal_history' && (
            <span>
              Messages produced inside the last <code className="font-mono text-zinc-900">tool_loop</code>{' '}
              execution before extending <code className="font-mono text-zinc-900">chat_history</code>.
            </span>
          )}
          {inspectorTab === 'last_payload' && (
            <span>
              Exact JSON body sent to <code className="font-mono text-zinc-900">POST /api/tool-loop</code>{' '}
              and returned execution metadata.
            </span>
          )}
        </div>

        {/* JSON viewer */}
        <div className="flex-1 overflow-auto p-4">
          <pre className="text-[11.5px] leading-relaxed font-mono text-zinc-800 whitespace-pre-wrap break-words">
            {inspectorJson}
          </pre>
        </div>
      </aside>
    </div>
  );
}
