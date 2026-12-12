import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, Play } from 'lucide-react';
import type { DirectToolResult, ToolMetadata, ToolName } from '../shared/types';

interface ToolTesterViewProps {
  toolsCatalog: ToolMetadata[];
}

export function ToolTesterView({ toolsCatalog }: ToolTesterViewProps) {
  const [selectedTool, setSelectedTool] = useState<ToolName>('arxiv_query');
  const [query, setQuery] = useState('speculative decoding large language models');
  const [maxResults, setMaxResults] = useState<number>(4);
  const [viewMode, setViewMode] = useState<'parsed' | 'json'>('parsed');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<DirectToolResult | null>(null);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const activeMeta =
    toolsCatalog.find((t) => t.name === selectedTool) ?? toolsCatalog[0];

  const handleSelectTool = (tool: ToolMetadata) => {
    setSelectedTool(tool.name);
    setQuery(tool.sample_query);
    setMaxResults(tool.default_max_results);
    setErrorMsg(null);
  };

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || isLoading) return;
    setIsLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/tools/${selectedTool}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query.trim(),
          max_results: maxResults,
        }),
      });
      setHttpStatus(res.status);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }
      setResult(data as DirectToolResult);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Tool request failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyJson = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(result, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-white">
      <div className="mx-auto max-w-5xl px-6 py-8 space-y-8">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
            Direct Tool Endpoint Tester
          </h1>
          <p className="mt-1.5 text-sm text-zinc-600">
            Invoke any of the four research backends directly via{' '}
            <code className="font-mono text-zinc-900">POST /api/tools/:toolName</code>{' '}
            without invoking the LLM loop.
          </p>
        </div>

        {/* Segmented tool selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {toolsCatalog.map((tool) => {
            const isSelected = tool.name === selectedTool;
            return (
              <button
                key={tool.name}
                type="button"
                onClick={() => handleSelectTool(tool)}
                className={`text-left rounded-lg border p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  isSelected
                    ? 'border-[#2563EB] bg-[#2563EB]/[0.03]'
                    : 'border-zinc-200 bg-white hover:border-zinc-400'
                }`}
              >
                <div className="text-sm font-semibold text-zinc-950">{tool.label}</div>
                <div className="mt-1 text-[11px] font-mono text-zinc-500 truncate">
                  {tool.langchain_class}
                </div>
                <div className="mt-2 text-xs text-zinc-600 line-clamp-2">
                  {tool.description}
                </div>
              </button>
            );
          })}
        </div>

        {/* Request Form */}
        <form
          onSubmit={handleExecute}
          className="rounded-lg border border-zinc-200 bg-[#FAFAFA] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-zinc-600">
            <div>
              <span className="font-semibold text-[#2563EB]">POST</span>{' '}
              <span className="text-zinc-900">/api/tools/{selectedTool}</span>
            </div>
            {activeMeta && <span className="text-zinc-500">{activeMeta.source_api}</span>}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <label
                htmlFor="direct-tool-query"
                className="block text-xs font-medium text-zinc-700 mb-1.5"
              >
                Query string
              </label>
              <input
                id="direct-tool-query"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Enter search terms..."
                className="w-full h-10 rounded-md border border-zinc-300 bg-white px-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            <div className="w-full sm:w-32">
              <label
                htmlFor="direct-tool-limit"
                className="block text-xs font-medium text-zinc-700 mb-1.5"
              >
                Max results
              </label>
              <select
                id="direct-tool-limit"
                value={maxResults}
                onChange={(e) => setMaxResults(Number(e.target.value))}
                className="w-full h-10 rounded-md border border-zinc-300 bg-white px-3 text-sm font-mono tabular-nums text-zinc-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              >
                {[1, 2, 3, 4, 5, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={isLoading || !query.trim()}
                className="w-full sm:w-auto h-10 inline-flex items-center justify-center gap-2 rounded-md bg-[#2563EB] px-5 text-xs font-medium text-white hover:bg-[#1D4ED8] transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Fetching
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    Run Tool
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {errorMsg && (
          <div className="rounded-md border border-[#DC2626]/30 bg-red-50 px-4 py-3 text-xs text-[#991B1B]">
            <span className="font-semibold">Error:</span> {errorMsg}
          </div>
        )}

        {/* Result Pane */}
        <div className="rounded-lg border border-zinc-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3 bg-[#FAFAFA]">
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-zinc-600">
              {result ? (
                <>
                  <span
                    className={
                      result.status === 'ok'
                        ? 'font-semibold text-[#16A34A]'
                        : 'font-semibold text-[#DC2626]'
                    }
                  >
                    HTTP {httpStatus ?? 200} {result.status === 'ok' ? 'OK' : 'ERROR'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{result.duration_ms}ms</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.items.length} results</span>
                </>
              ) : (
                <span>No response yet — run a query above to inspect live output</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 rounded-md bg-zinc-200/70 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('parsed')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    viewMode === 'parsed'
                      ? 'bg-white text-zinc-950 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  Structured
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('json')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    viewMode === 'json'
                      ? 'bg-white text-zinc-950 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  Raw JSON
                </button>
              </div>

              {result && (
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex h-7 items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-[#16A34A]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy JSON
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {isLoading ? (
            <div className="p-6 space-y-4">
              {[0, 1, 2].map((skeleton) => (
                <div key={skeleton} className="space-y-2 animate-pulse">
                  <div className="h-4 w-2/5 rounded bg-zinc-200" />
                  <div className="h-3 w-full rounded bg-zinc-100" />
                  <div className="h-3 w-4/5 rounded bg-zinc-100" />
                </div>
              ))}
            </div>
          ) : !result ? (
            <div className="px-6 py-12 text-center text-sm text-zinc-500">
              Select one of the four LangChain tool equivalents and click{' '}
              <span className="font-medium text-zinc-800">Run Tool</span> to test live search
              results.
            </div>
          ) : viewMode === 'json' ? (
            <pre className="p-5 text-xs font-mono leading-relaxed text-zinc-800 overflow-x-auto max-h-[540px]">
              {JSON.stringify(result, null, 2)}
            </pre>
          ) : result.items.length > 0 ? (
            <div className="divide-y divide-zinc-200">
              {result.items.map((item, idx) => (
                <div key={idx} className="p-5 space-y-1.5 hover:bg-zinc-50/70 transition-colors">
                  <div className="flex items-start justify-between gap-4">
                    <h3 className="text-sm font-semibold text-zinc-950">{item.title}</h3>
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
                      >
                        Open source
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  {item.meta && (
                    <div className="text-xs font-mono text-zinc-500">{item.meta}</div>
                  )}
                  <p className="text-sm leading-relaxed text-zinc-700">{item.snippet}</p>
                </div>
              ))}
            </div>
          ) : (
            <pre className="p-5 text-xs font-mono text-zinc-700 whitespace-pre-wrap">
              {result.output}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
