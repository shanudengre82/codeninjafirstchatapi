export type ToolName =
  | 'duckduckgo_search'
  | 'wikipedia_query'
  | 'arxiv_query'
  | 'pubmed_query';

export interface ToolCallRecord {
  id: string;
  name: ToolName;
  args: Record<string, unknown>;
}

export interface HumanChatMessage {
  type: 'human';
  content: string;
  timestamp?: string;
}

export interface AiChatMessage {
  type: 'ai';
  content: string;
  tool_calls?: ToolCallRecord[];
  timestamp?: string;
}

export interface ToolChatMessage {
  type: 'tool';
  name: ToolName;
  tool_call_id: string;
  content: string;
  duration_ms?: number;
  status?: 'ok' | 'error';
  timestamp?: string;
}

export type ChatMessage = HumanChatMessage | AiChatMessage | ToolChatMessage;

export interface ToolLoopRequest {
  user_message: string;
  chat_history?: ChatMessage[];
  enabled_tools?: ToolName[];
  max_iterations?: number;
  system_instruction?: string;
}

export interface ToolExecutionStep {
  iteration: number;
  tool_call_id: string;
  tool: ToolName;
  args: Record<string, unknown>;
  output: string;
  items: ToolResultItem[];
  duration_ms: number;
  status: 'ok' | 'error';
}

export interface ToolLoopTrace {
  iterations: number;
  duration_ms: number;
  tools_invoked: ToolName[];
  model: string;
  steps: ToolExecutionStep[];
}

export interface ToolLoopResponse {
  terminated: boolean;
  response: AiChatMessage;
  internal_history: Array<AiChatMessage | ToolChatMessage>;
  chat_history: ChatMessage[];
  trace: ToolLoopTrace;
}

export interface ToolResultItem {
  title: string;
  snippet: string;
  url?: string;
  source: ToolName;
  meta?: string;
}

export interface DirectToolResult {
  tool: ToolName;
  langchain_class: string;
  query: string;
  duration_ms: number;
  status: 'ok' | 'error';
  output: string;
  items: ToolResultItem[];
}

export interface ToolMetadata {
  name: ToolName;
  langchain_class: string;
  label: string;
  description: string;
  source_api: string;
  default_max_results: number;
  sample_query: string;
}
