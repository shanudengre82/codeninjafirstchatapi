import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { ToolName } from '../shared/types';

interface ApiReferenceViewProps {
  enabledTools: ToolName[];
  maxIterations: number;
}

type SnippetLang = 'python_langchain' | 'python_requests' | 'typescript' | 'curl';

export function ApiReferenceView({
  enabledTools,
  maxIterations,
}: ApiReferenceViewProps) {
  const [lang, setLang] = useState<SnippetLang>('python_langchain');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const toolsJson = JSON.stringify(enabledTools);

  const snippets: Record<SnippetLang, { label: string; code: string }> = {
    python_langchain: {
      label: 'Python (LangChain RunnableLambda)',
      code: `import requests
from langchain_core.runnables import RunnableLambda
from langchain_core.messages import HumanMessage

API_URL = "${origin}/api/tool-loop"

def tool_loop(input_chain: dict) -> dict:
    """Drop-in API client matching your RunnableLambda(tool_loop) contract."""
    payload = {
        "user_message": input_chain["user_message"],
        "chat_history": input_chain["chat_history"],
        "enabled_tools": ${toolsJson},
        "max_iterations": ${maxIterations},
    }
    resp = requests.post(API_URL, json=payload, timeout=90)
    resp.raise_for_status()
    return resp.json()

chat_history = []
tool_loop_chain = RunnableLambda(tool_loop)

while True:
    user_message = input("Please enter your message: ")
    if user_message in ["exit", "stop"]:
        break

    input_chain = {
        "user_message": user_message,
        "chat_history": chat_history,
    }
    result = tool_loop_chain.invoke(input_chain)
    print(result["response"]["content"])

    # Keep chat_history flat using append + extend
    chat_history.append({"type": "human", "content": user_message})
    chat_history.extend(result["internal_history"])`,
    },
    python_requests: {
      label: 'Python (requests)',
      code: `import requests

BASE_URL = "${origin}"
chat_history = []

resp = requests.post(
    f"{BASE_URL}/api/tool-loop",
    json={
        "user_message": "Find recent ArXiv papers on mixture-of-experts routing",
        "chat_history": chat_history,
        "enabled_tools": ${toolsJson},
        "max_iterations": ${maxIterations},
    },
    timeout=90,
)
resp.raise_for_status()
data = resp.json()

print(data["response"]["content"])
# Reuse flattened chat_history directly on subsequent turns
chat_history = data["chat_history"]`,
    },
    typescript: {
      label: 'TypeScript (fetch)',
      code: `const API_URL = "${origin}/api/tool-loop";

let chatHistory: Array<Record<string, unknown>> = [];

async function invokeToolLoop(userMessage: string) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      user_message: userMessage,
      chat_history: chatHistory,
      enabled_tools: ${toolsJson},
      max_iterations: ${maxIterations},
    }),
  });

  if (!res.ok) {
    throw new Error(\`HTTP \${res.status}: \${await res.text()}\`);
  }

  const result = await res.json();
  console.log(result.response.content);

  // Mirrors chat_history.append(human) + chat_history.extend(internal_history)
  chatHistory = [
    ...chatHistory,
    { type: "human", content: userMessage },
    ...result.internal_history,
  ];
  return result;
}`,
    },
    curl: {
      label: 'cURL',
      code: `curl -X POST "${origin}/api/tool-loop" \\
  -H "Content-Type: application/json" \\
  -d '{
    "user_message": "Compare Wikipedia and PubMed summaries on mRNA vaccine delivery",
    "chat_history": [],
    "enabled_tools": ${toolsJson},
    "max_iterations": ${maxIterations}
  }'`,
    },
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const endpoints = [
    {
      method: 'POST',
      path: '/api/tool-loop',
      summary: 'Run iterative agentic tool loop with flat chat_history state',
      body: '{ user_message, chat_history?, enabled_tools?, max_iterations?, system_instruction? }',
      returns: '{ terminated, response, internal_history, chat_history, trace }',
    },
    {
      method: 'POST',
      path: '/api/tools/:toolName',
      summary: 'Execute a single research tool directly (bypass LLM loop)',
      body: '{ query, max_results? }',
      returns: '{ tool, langchain_class, query, duration_ms, status, output, items }',
    },
    {
      method: 'GET',
      path: '/api/tools',
      summary: 'List all 4 registered research tools and endpoint metadata',
      body: 'None',
      returns: '{ tools: ToolMetadata[], endpoints }',
    },
    {
      method: 'GET',
      path: '/api/health',
      summary: 'Verify API availability and registered tool count',
      body: 'None',
      returns: '{ status, tools_count, timestamp }',
    },
  ];

  return (
    <div className="flex-1 overflow-y-auto bg-white">
      <div className="mx-auto max-w-5xl px-6 py-8 space-y-10">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
            API Reference & Client Integration
          </h1>
          <p className="mt-1.5 text-sm text-zinc-600 max-w-2xl">
            Integrate the multi-tool research loop into any Python, LangChain{' '}
            <code className="font-mono text-zinc-900">RunnableLambda</code>, or TypeScript
            workflow using the live endpoints below.
          </p>
        </div>

        {/* Endpoint Table */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-950">Endpoints</h2>
          <div className="overflow-x-auto rounded-lg border border-zinc-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-[#FAFAFA] text-zinc-500">
                  <th className="py-2.5 px-4 font-medium">Method</th>
                  <th className="py-2.5 px-4 font-medium">Endpoint</th>
                  <th className="py-2.5 px-4 font-medium">Purpose</th>
                  <th className="py-2.5 px-4 font-medium">Response Shape</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white">
                {endpoints.map((ep) => (
                  <tr key={ep.path} className="hover:bg-zinc-50/70">
                    <td className="py-3 px-4 font-mono font-semibold whitespace-nowrap">
                      <span
                        className={
                          ep.method === 'POST' ? 'text-[#2563EB]' : 'text-[#16A34A]'
                        }
                      >
                        {ep.method}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-900 whitespace-nowrap">
                      {ep.path}
                    </td>
                    <td className="py-3 px-4 text-zinc-700">{ep.summary}</td>
                    <td className="py-3 px-4 font-mono text-zinc-600">{ep.returns}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Code Snippets */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-zinc-950">Client Integration Snippets</h2>
            <div className="flex items-center gap-1 rounded-md bg-zinc-100 p-1 overflow-x-auto">
              {(
                [
                  { id: 'python_langchain', label: 'Python (LangChain)' },
                  { id: 'python_requests', label: 'Python' },
                  { id: 'typescript', label: 'TypeScript' },
                  { id: 'curl', label: 'cURL' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLang(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    lang === tab.id
                      ? 'bg-white text-zinc-950 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-zinc-200 bg-zinc-950 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-800 text-xs text-zinc-400">
              <span className="font-mono">{snippets[lang].label}</span>
              <button
                type="button"
                onClick={() => void handleCopy(lang, snippets[lang].code)}
                className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {copiedKey === lang ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy code
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 text-xs font-mono leading-relaxed text-zinc-100 overflow-x-auto">
              <code>{snippets[lang].code}</code>
            </pre>
          </div>
        </section>

        {/* Flat chat_history schema */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-950">
            Flat History Contract (append + extend)
          </h2>
          <p className="text-sm text-zinc-600 leading-relaxed">
            Each turn returns <code className="font-mono text-zinc-900">internal_history</code>{' '}
            as a flat array of <code className="font-mono text-zinc-900">ai</code> and{' '}
            <code className="font-mono text-zinc-900">tool</code> message objects, plus a
            pre-merged <code className="font-mono text-zinc-900">chat_history</code> ready for
            the next loop iteration. Tool names map one-to-one with your LangChain tools:
          </p>

          <div className="overflow-x-auto rounded-lg border border-zinc-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-[#FAFAFA] text-zinc-500">
                  <th className="py-2.5 px-4 font-medium">API Tool Name</th>
                  <th className="py-2.5 px-4 font-medium">LangChain Equivalent</th>
                  <th className="py-2.5 px-4 font-medium">Upstream Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white">
                <tr>
                  <td className="py-2.5 px-4 font-mono text-zinc-900">duckduckgo_search</td>
                  <td className="py-2.5 px-4 font-mono text-zinc-700">DuckDuckGoSearchRun()</td>
                  <td className="py-2.5 px-4 text-zinc-600">DuckDuckGo HTML & Instant Answer API</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-mono text-zinc-900">wikipedia_query</td>
                  <td className="py-2.5 px-4 font-mono text-zinc-700">
                    WikipediaQueryRun(WikipediaAPIWrapper())
                  </td>
                  <td className="py-2.5 px-4 text-zinc-600">MediaWiki Search & Extracts API</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-mono text-zinc-900">arxiv_query</td>
                  <td className="py-2.5 px-4 font-mono text-zinc-700">ArxivQueryRun()</td>
                  <td className="py-2.5 px-4 text-zinc-600">ArXiv Export Atom Feed API</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-mono text-zinc-900">pubmed_query</td>
                  <td className="py-2.5 px-4 font-mono text-zinc-700">PubmedQueryRun()</td>
                  <td className="py-2.5 px-4 text-zinc-600">NCBI Entrez E-Utilities (ESearch + EFetch)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
