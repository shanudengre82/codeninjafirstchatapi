import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Code2,
  Menu,
  MessageSquareText,
  Plus,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  ToolLoopRequest,
  ToolLoopResponse,
  ToolMetadata,
  ToolName,
} from './shared/types';
import {
  InteractiveLoopView,
  type LoopTurnRecord,
} from './components/InteractiveLoopView';
import { ToolTesterView } from './components/ToolTesterView';
import { ApiReferenceView } from './components/ApiReferenceView';

type ActiveView = 'loop' | 'tools' | 'reference';

interface SavedSession {
  id: string;
  title: string;
  updated_at: string;
  chat_history: ChatMessage[];
  turns: LoopTurnRecord[];
  terminated: boolean;
  last_request: ToolLoopRequest | null;
  last_response: ToolLoopResponse | null;
}

const STORAGE_KEY = 'queryloop_sessions_v1';

const FALLBACK_CATALOG: ToolMetadata[] = [
  {
    name: 'duckduckgo_search',
    langchain_class: 'DuckDuckGoSearchRun',
    label: 'DuckDuckGo Search',
    description:
      'Searches the live web via DuckDuckGo for current events, general knowledge, documentation, and URLs.',
    source_api: 'DuckDuckGo Search & Instant Answer API',
    default_max_results: 5,
    sample_query: 'LangChain RunnableLambda tool calling loop',
  },
  {
    name: 'wikipedia_query',
    langchain_class: 'WikipediaQueryRun(WikipediaAPIWrapper)',
    label: 'Wikipedia',
    description:
      'Retrieves structured encyclopedia summaries and canonical page extracts from English Wikipedia.',
    source_api: 'MediaWiki REST / Action API',
    default_max_results: 3,
    sample_query: 'Retrieval-augmented generation',
  },
  {
    name: 'arxiv_query',
    langchain_class: 'ArxivQueryRun',
    label: 'ArXiv',
    description:
      'Queries scientific preprints on ArXiv covering CS, AI, physics, mathematics, and quantitative biology.',
    source_api: 'ArXiv Export Atom API',
    default_max_results: 4,
    sample_query: 'speculative decoding large language models',
  },
  {
    name: 'pubmed_query',
    langchain_class: 'PubmedQueryRun',
    label: 'PubMed',
    description:
      'Searches peer-reviewed biomedical and life sciences literature indexed in NCBI PubMed.',
    source_api: 'NCBI Entrez E-Utilities',
    default_max_results: 4,
    sample_query: 'CRISPR base editing clinical trial',
  },
];

function createEmptySession(): SavedSession {
  return {
    id: `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'Untitled Session',
    updated_at: new Date().toISOString(),
    chat_history: [],
    turns: [],
    terminated: false,
    last_request: null,
    last_response: null,
  };
}

function loadInitialSessions(): SavedSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [createEmptySession()];
    const parsed = JSON.parse(raw) as SavedSession[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Ignore corrupt local storage
  }
  return [createEmptySession()];
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('loop');
  const [toolsCatalog, setToolsCatalog] = useState<ToolMetadata[]>(FALLBACK_CATALOG);
  const [enabledTools, setEnabledTools] = useState<ToolName[]>([
    'duckduckgo_search',
    'wikipedia_query',
    'arxiv_query',
    'pubmed_query',
  ]);
  const [maxIterations, setMaxIterations] = useState<number>(5);

  const [sessions, setSessions] = useState<SavedSession[]>(() => loadInitialSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(
    () => sessions[0]?.id ?? '',
  );

  const [isRunning, setIsRunning] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0];

  useEffect(() => {
    fetch('/api/tools')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.tools) && data.tools.length > 0) {
          setToolsCatalog(data.tools as ToolMetadata[]);
        }
      })
      .catch(() => {
        // Keep static catalog metadata fallback
      });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions.slice(0, 15)));
    } catch {
      // Ignore storage quota errors
    }
  }, [sessions]);

  const updateActiveSession = (updater: (session: SavedSession) => SavedSession) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSession.id ? updater(s) : s)),
    );
  };

  const handleToggleTool = (toolName: ToolName) => {
    setEnabledTools((prev) => {
      if (prev.includes(toolName)) {
        if (prev.length === 1) return prev; // Keep at least one tool active
        return prev.filter((t) => t !== toolName);
      }
      return [...prev, toolName];
    });
  };

  const handleCreateSession = () => {
    const next = createEmptySession();
    setSessions((prev) => [next, ...prev]);
    setActiveSessionId(next.id);
    setErrorMessage(null);
    setActiveView('loop');
    setMobileMenuOpen(false);
  };

  const handleResetActiveSession = () => {
    updateActiveSession((s) => ({
      ...s,
      title: 'Untitled Session',
      updated_at: new Date().toISOString(),
      chat_history: [],
      turns: [],
      terminated: false,
      last_request: null,
      last_response: null,
    }));
    setErrorMessage(null);
  };

  const handleDeleteSession = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptySession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (id === activeSession.id) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleSendMessage = async (userMessage: string) => {
    if (isRunning) return;
    setIsRunning(true);
    setErrorMessage(null);

    const requestBody: ToolLoopRequest = {
      user_message: userMessage,
      chat_history: activeSession.chat_history,
      enabled_tools: enabledTools,
      max_iterations: maxIterations,
    };

    try {
      const res = await fetch('/api/tool-loop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `API returned HTTP ${res.status}`);
      }

      const loopRes = data as ToolLoopResponse;
      const turnRecord: LoopTurnRecord = {
        id: `turn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        user_message: userMessage,
        terminated: loopRes.terminated,
        response_content: loopRes.response.content,
        internal_history: loopRes.internal_history,
        trace: loopRes.trace,
        http_status: res.status,
        created_at: new Date().toISOString(),
      };

      updateActiveSession((s) => ({
        ...s,
        title:
          s.turns.length === 0 && !loopRes.terminated
            ? userMessage.slice(0, 48)
            : s.title,
        updated_at: new Date().toISOString(),
        chat_history: loopRes.chat_history,
        turns: [...s.turns, turnRecord],
        terminated: loopRes.terminated,
        last_request: requestBody,
        last_response: loopRes,
      }));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to invoke /api/tool-loop',
      );
    } finally {
      setIsRunning(false);
    }
  };

  const breadcrumbLabel =
    activeView === 'loop'
      ? 'Interactive Loop'
      : activeView === 'tools'
        ? 'Tool Tester'
        : 'API Reference';

  const navItems: Array<{
    id: ActiveView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'loop', label: 'Interactive Loop', icon: MessageSquareText },
    { id: 'tools', label: 'Tool Tester', icon: Wrench },
    { id: 'reference', label: 'API Reference', icon: Code2 },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#FAFAFA] border-r border-zinc-200">
      {/* Brand Header */}
      <div className="flex h-14 items-center justify-between px-5 border-b border-zinc-200">
        <span className="text-[15px] font-bold tracking-tight text-zinc-950 whitespace-nowrap shrink-0">
          QueryLoop
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
          className="md:hidden p-1 text-zinc-500 hover:text-zinc-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation */}
      <div className="px-3 py-4 space-y-1 border-b border-zinc-200">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveView(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-zinc-200/75 text-zinc-950'
                  : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tool Config */}
      <div className="px-4 py-4 space-y-3 border-b border-zinc-200">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-900">Enabled Tools</span>
          <span className="text-[11px] font-mono tabular-nums text-zinc-500">
            {enabledTools.length}/4
          </span>
        </div>

        <div className="space-y-1.5">
          {toolsCatalog.map((tool) => {
            const checked = enabledTools.includes(tool.name);
            return (
              <label
                key={tool.name}
                className="flex items-center gap-2.5 py-1 text-xs text-zinc-700 cursor-pointer select-none hover:text-zinc-950"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggleTool(tool.name)}
                  className="h-3.5 w-3.5 rounded border-zinc-300 accent-[#2563EB]"
                />
                <span className="truncate">{tool.label}</span>
              </label>
            );
          })}
        </div>

        <div className="pt-2 flex items-center justify-between gap-2">
          <label
            htmlFor="max-iterations-select"
            className="text-xs text-zinc-600"
          >
            Max Loop Steps
          </label>
          <select
            id="max-iterations-select"
            value={maxIterations}
            onChange={(e) => setMaxIterations(Number(e.target.value))}
            className="h-7 rounded border border-zinc-300 bg-white px-2 text-xs font-mono tabular-nums text-zinc-900 focus:border-[#2563EB] focus:outline-none"
          >
            {[1, 2, 3, 4, 5, 6, 8].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Saved Sessions */}
      <div className="flex-1 min-h-0 flex flex-col px-3 py-4">
        <div className="flex items-center justify-between px-1 mb-2">
          <span className="text-xs font-semibold text-zinc-900">Sessions</span>
          <button
            type="button"
            onClick={handleCreateSession}
            title="New Session"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1">
          {sessions.map((session) => {
            const isCurrent = session.id === activeSession.id;
            return (
              <div
                key={session.id}
                onClick={() => {
                  setActiveSessionId(session.id);
                  setActiveView('loop');
                  setErrorMessage(null);
                  setMobileMenuOpen(false);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveSessionId(session.id);
                    setActiveView('loop');
                  }
                }}
                className={`group flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-white border border-zinc-200 text-zinc-950 font-medium'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 border border-transparent'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate">{session.title}</div>
                  <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                    {session.chat_history.length} msgs
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDeleteSession(session.id, e)}
                  aria-label={`Delete ${session.title}`}
                  className="opacity-0 group-hover:opacity-100 p-1 text-zinc-400 hover:text-[#DC2626] transition-opacity shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quiet footer link to docs */}
      <div className="border-t border-zinc-200 px-4 py-3">
        <button
          type="button"
          onClick={() => {
            setActiveView('reference');
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2 text-xs text-zinc-600 hover:text-zinc-950 transition-colors"
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>REST API & Python SDK Guide</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#FAFAFA] text-zinc-950">
      {/* Desktop Sidebar */}
      <aside className="hidden md:block w-[260px] shrink-0 h-full">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-zinc-950/30"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-50 w-[268px] max-w-[82vw] h-full">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex flex-1 min-w-0 flex-col h-full">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-zinc-200 bg-white px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-1.5 -ml-1.5 text-zinc-600 hover:text-zinc-950"
            >
              <Menu className="h-4 w-4" />
            </button>
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-2 text-sm min-w-0"
            >
              <span className="font-semibold text-zinc-950 whitespace-nowrap shrink-0 md:hidden">
                QueryLoop
              </span>
              <span className="text-zinc-400 md:hidden" aria-hidden="true">
                /
              </span>
              <span className="text-zinc-500 hidden md:inline whitespace-nowrap shrink-0">
                Research API
              </span>
              <span className="text-zinc-300 hidden md:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-zinc-950 truncate">
                {breadcrumbLabel}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleResetActiveSession}
              disabled={isRunning || activeSession.chat_history.length === 0}
              className="px-4 py-2 text-xs font-medium text-white bg-zinc-950 rounded-md hover:bg-zinc-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              Reset History
            </button>
          </div>
        </header>

        {/* Active Viewport */}
        <main className="flex flex-1 min-h-0 flex-col">
          {activeView === 'loop' && (
            <InteractiveLoopView
              chatHistory={activeSession.chat_history}
              turns={activeSession.turns}
              enabledTools={enabledTools}
              maxIterations={maxIterations}
              lastRequest={activeSession.last_request}
              lastResponse={activeSession.last_response}
              isRunning={isRunning}
              errorMessage={errorMessage}
              terminated={activeSession.terminated}
              onSendMessage={handleSendMessage}
              onResetSession={handleResetActiveSession}
            />
          )}

          {activeView === 'tools' && (
            <ToolTesterView toolsCatalog={toolsCatalog} />
          )}

          {activeView === 'reference' && (
            <ApiReferenceView
              enabledTools={enabledTools}
              maxIterations={maxIterations}
            />
          )}
        </main>
      </div>
    </div>
  );
}
