import React from 'react';

interface MarkdownRendererProps {
  content: string;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  // Matches markdown links [label](url), inline code `code`, bold **text**, or bare https:// URLs
  const pattern =
    /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|(https?:\/\/[^\s<>()]+))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(text);
  let keyIdx = 0;

  while (match) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }

    if (match[2] && match[3]) {
      const label = match[2];
      const href = match[3];
      if (isSafeHttpUrl(href)) {
        tokens.push(
          <a
            key={`lnk-${keyIdx++}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#2563EB] underline decoration-[#2563EB]/30 underline-offset-2 hover:decoration-[#2563EB] transition-colors break-words"
          >
            {label}
          </a>,
        );
      } else {
        tokens.push(label);
      }
    } else if (match[4]) {
      tokens.push(
        <code
          key={`code-${keyIdx++}`}
          className="px-1.5 py-0.5 text-[12.5px] font-mono bg-zinc-100 text-zinc-900 rounded"
        >
          {match[4]}
        </code>,
      );
    } else if (match[5]) {
      tokens.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-zinc-950">
          {match[5]}
        </strong>,
      );
    } else if (match[6]) {
      const bareUrl = match[6].replace(/[.,;:!?)]+$/, '');
      const trailing = match[6].slice(bareUrl.length);
      if (isSafeHttpUrl(bareUrl)) {
        tokens.push(
          <a
            key={`url-${keyIdx++}`}
            href={bareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#2563EB] underline decoration-[#2563EB]/30 underline-offset-2 hover:decoration-[#2563EB] transition-colors break-all"
          >
            {bareUrl}
          </a>,
        );
        if (trailing) tokens.push(trailing);
      } else {
        tokens.push(match[6]);
      }
    }

    lastIndex = pattern.lastIndex;
    match = pattern.exec(text);
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push(
        <pre
          key={`pre-${blockKey++}`}
          className="my-3 overflow-x-auto rounded-md border border-zinc-200 bg-zinc-950 p-3.5 text-[12.5px] leading-relaxed text-zinc-100 font-mono"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2].trim();
      const cls =
        level === 1
          ? 'mt-4 mb-2 text-base font-semibold text-zinc-950'
          : level === 2
            ? 'mt-3.5 mb-1.5 text-[15px] font-semibold text-zinc-950'
            : 'mt-3 mb-1 text-sm font-semibold text-zinc-900';
      blocks.push(
        <div key={`h-${blockKey++}`} className={cls}>
          {renderInline(text)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul
          key={`ul-${blockKey++}`}
          className="my-2 list-disc pl-5 space-y-1.5 text-sm leading-relaxed text-zinc-800"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol
          key={`ol-${blockKey++}`}
          className="my-2 list-decimal pl-5 space-y-1.5 text-sm leading-relaxed text-zinc-800"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Paragraph
    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }

    blocks.push(
      <p
        key={`p-${blockKey++}`}
        className="my-2 first:mt-0 last:mb-0 text-sm leading-relaxed text-zinc-800"
      >
        {renderInline(paraLines.join(' '))}
      </p>,
    );
  }

  return <div className="space-y-1">{blocks}</div>;
}
