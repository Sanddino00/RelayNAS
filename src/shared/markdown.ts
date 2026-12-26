export type InlineNode =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'bold'; children: InlineNode[] }
  | { type: 'italic'; children: InlineNode[] }
  | { type: 'underline'; children: InlineNode[] }
  | { type: 'strike'; children: InlineNode[] }
  | { type: 'spoiler'; children: InlineNode[] }
  | { type: 'mention'; target: string; isEveryone: boolean }
  | { type: 'link'; label: string; href: string };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; children: InlineNode[] }
  | { type: 'subtext'; children: InlineNode[] }
  | { type: 'codeblock'; language: string; code: string }
  | { type: 'list'; ordered: boolean; items: InlineNode[][] }
  | { type: 'blockquote'; lines: InlineNode[][] }
  | { type: 'paragraph'; lines: InlineNode[][] };

export interface CodeToken {
  kind: 'plain' | 'comment' | 'string' | 'keyword' | 'number' | 'key';
  text: string;
}

const CODE_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'async',
  'await',
  'import',
  'export',
  'from',
  'default',
  'true',
  'false',
  'null',
  'undefined',
  'services',
  'volumes',
  'environment',
  'ports',
  'image',
  'build',
  'restart',
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'TABLE',
  'RUN',
  'COPY',
  'WORKDIR',
  'EXPOSE',
  'CMD',
  'ENV',
  'sudo',
  'zfs',
  'zpool',
  'docker',
  'compose',
]);

export function sanitizeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function parseInlineMarkdown(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;
  let buffer = '';

  const flushBuffer = () => {
    if (buffer) {
      nodes.push({ type: 'text', value: buffer });
      buffer = '';
    }
  };

  while (i < text.length) {
    // Inline triple-backtick code ```...``` embedded inside a line
    if (text.startsWith('```', i)) {
      const end = text.indexOf('```', i + 3);
      if (end > i + 3) {
        flushBuffer();
        nodes.push({ type: 'code', value: text.slice(i + 3, end) });
        i = end + 3;
        continue;
      }
    }

    // Inline code `...`
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        flushBuffer();
        nodes.push({ type: 'code', value: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Spoiler ||...||
    if (text[i] === '|' && text[i + 1] === '|') {
      const end = text.indexOf('||', i + 2);
      if (end > i + 2) {
        flushBuffer();
        nodes.push({ type: 'spoiler', children: parseInlineMarkdown(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    // Bold + Italic ***...***
    if (text.startsWith('***', i)) {
      const end = text.indexOf('***', i + 3);
      if (end > i + 3) {
        flushBuffer();
        nodes.push({
          type: 'bold',
          children: [{ type: 'italic', children: parseInlineMarkdown(text.slice(i + 3, end)) }],
        });
        i = end + 3;
        continue;
      }
    }

    // Bold **...**
    if (text[i] === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2);
      if (end > i + 2) {
        flushBuffer();
        nodes.push({ type: 'bold', children: parseInlineMarkdown(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    // Underline __...__
    if (text[i] === '_' && text[i + 1] === '_') {
      const end = text.indexOf('__', i + 2);
      if (end > i + 2) {
        flushBuffer();
        nodes.push({ type: 'underline', children: parseInlineMarkdown(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    // Strikethrough ~~...~~
    if (text[i] === '~' && text[i + 1] === '~') {
      const end = text.indexOf('~~', i + 2);
      if (end > i + 2) {
        flushBuffer();
        nodes.push({ type: 'strike', children: parseInlineMarkdown(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    // Italic *...* (single asterisk, not followed by space)
    if (text[i] === '*' && text[i + 1] !== '*' && text[i + 1] !== ' ') {
      const end = text.indexOf('*', i + 1);
      if (end > i + 1 && text[end - 1] !== ' ') {
        flushBuffer();
        nodes.push({ type: 'italic', children: parseInlineMarkdown(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }

    // Italic _..._ (respect word boundaries so snake_case_identifiers stay untouched)
    if (
      text[i] === '_' &&
      text[i + 1] !== '_' &&
      text[i + 1] !== ' ' &&
      (i === 0 || /[\s([{-]/.test(text[i - 1]))
    ) {
      const end = text.indexOf('_', i + 1);
      if (
        end > i + 1 &&
        text[end - 1] !== ' ' &&
        (end + 1 === text.length || /[\s.,!?;:)\]}]/.test(text[end + 1]))
      ) {
        flushBuffer();
        nodes.push({ type: 'italic', children: parseInlineMarkdown(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }

    // Markdown link [label](url)
    if (text[i] === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          const label = text.slice(i + 1, closeBracket);
          const rawUrl = text.slice(closeBracket + 2, closeParen);
          const safeHref = sanitizeExternalUrl(rawUrl);
          if (safeHref) {
            flushBuffer();
            nodes.push({ type: 'link', label, href: safeHref });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Bare URL https://... or http://...
    if (
      (text.startsWith('https://', i) || text.startsWith('http://', i)) &&
      (i === 0 || /[\s(]/.test(text[i - 1]))
    ) {
      const match = text.slice(i).match(/^https?:\/\/[^\s<>()]+/);
      if (match) {
        let rawUrl = match[0];
        while (/[.,!?;:]$/.test(rawUrl)) {
          rawUrl = rawUrl.slice(0, -1);
        }
        const safeHref = sanitizeExternalUrl(rawUrl);
        if (safeHref) {
          flushBuffer();
          nodes.push({ type: 'link', label: rawUrl, href: safeHref });
          i += rawUrl.length;
          continue;
        }
      }
    }

    // @mentions (@everyone or @username)
    if (text[i] === '@' && (i === 0 || /[\s([{-]/.test(text[i - 1]))) {
      const match = text.slice(i).match(/^@([a-zA-Z0-9._-]{2,32})/);
      if (match) {
        const target = match[1];
        flushBuffer();
        nodes.push({
          type: 'mention',
          target,
          isEveryone: target.toLowerCase() === 'everyone' || target.toLowerCase() === 'here',
        });
        i += match[0].length;
        continue;
      }
    }

    buffer += text[i];
    i += 1;
  }

  flushBuffer();
  return nodes;
}

const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const SUBTEXT_RE = /^-#\s+(.+)$/;
const UNORDERED_LIST_RE = /^[-*]\s+(.+)$/;
const ORDERED_LIST_RE = /^\d+\.\s+(.+)$/;
const SINGLE_LINE_CODEBLOCK_RE = /^```([^`]+)```\s*$/;
const FENCE_OPEN_RE = /^```([a-zA-Z0-9_+-]*)\s*$/;

function isSpecialBlockStart(line: string): boolean {
  return (
    SINGLE_LINE_CODEBLOCK_RE.test(line) ||
    FENCE_OPEN_RE.test(line) ||
    line.startsWith('```') ||
    HEADING_RE.test(line) ||
    SUBTEXT_RE.test(line) ||
    line.startsWith('>>> ') ||
    line.startsWith('> ') ||
    UNORDERED_LIST_RE.test(line) ||
    ORDERED_LIST_RE.test(line)
  );
}

export function parseMessageMarkdown(raw: string): MarkdownBlock[] {
  const text = (raw || '').replace(/\r\n/g, '\n');
  const blocks: MarkdownBlock[] = [];
  const lines = text.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Single-line fenced code block ```text```
    const singleCodeMatch = line.match(SINGLE_LINE_CODEBLOCK_RE);
    if (singleCodeMatch) {
      blocks.push({
        type: 'codeblock',
        language: 'text',
        code: singleCodeMatch[1],
      });
      i += 1;
      continue;
    }

    // Multi-line fenced code block ```lang\n...\n```
    const fenceMatch = line.match(FENCE_OPEN_RE);
    if (fenceMatch) {
      const language = (fenceMatch[1] || 'text').toLowerCase();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i];
        if (cur.trimStart().startsWith('```')) {
          i += 1;
          break;
        }
        if (cur.endsWith('```') && cur.length > 3) {
          codeLines.push(cur.slice(0, -3));
          i += 1;
          break;
        }
        codeLines.push(cur);
        i += 1;
      }
      blocks.push({ type: 'codeblock', language, code: codeLines.join('\n') });
      continue;
    }

    // Multi-line code block that starts with code immediately on the opening fence line (e.g. ```const a = 1\nconst b = 2```)
    if (line.startsWith('```') && !line.slice(3).includes('```')) {
      const codeLines: string[] = [line.slice(3)];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i];
        if (cur.trimStart().startsWith('```')) {
          i += 1;
          break;
        }
        if (cur.endsWith('```')) {
          const content = cur.slice(0, -3);
          if (content.length > 0) codeLines.push(content);
          i += 1;
          break;
        }
        codeLines.push(cur);
        i += 1;
      }
      blocks.push({ type: 'codeblock', language: 'text', code: codeLines.join('\n') });
      continue;
    }

    // Headings # / ## / ###
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3;
      blocks.push({
        type: 'heading',
        level,
        children: parseInlineMarkdown(headingMatch[2]),
      });
      i += 1;
      continue;
    }

    // Discord Subtext -# ...
    const subtextMatch = line.match(SUBTEXT_RE);
    if (subtextMatch) {
      blocks.push({
        type: 'subtext',
        children: parseInlineMarkdown(subtextMatch[1]),
      });
      i += 1;
      continue;
    }

    // Multi-line Discord blockquote >>> ... (quotes remainder of message)
    if (line.startsWith('>>> ')) {
      const quoteLines: InlineNode[][] = [parseInlineMarkdown(line.slice(4))];
      i += 1;
      while (i < lines.length) {
        quoteLines.push(parseInlineMarkdown(lines[i]));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Blockquote > ...
    if (line.startsWith('> ')) {
      const quoteLines: InlineNode[][] = [];
      while (i < lines.length && lines[i].startsWith('> ')) {
        quoteLines.push(parseInlineMarkdown(lines[i].slice(2)));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Unordered list - item / * item
    if (UNORDERED_LIST_RE.test(line)) {
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        const m = lines[i].match(UNORDERED_LIST_RE);
        if (!m) break;
        items.push(parseInlineMarkdown(m[1]));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    // Ordered list 1. item
    if (ORDERED_LIST_RE.test(line)) {
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        const m = lines[i].match(ORDERED_LIST_RE);
        if (!m) break;
        items.push(parseInlineMarkdown(m[1]));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    // Paragraph lines until next block construct
    const paraLines: InlineNode[][] = [];
    while (i < lines.length && !isSpecialBlockStart(lines[i])) {
      paraLines.push(parseInlineMarkdown(lines[i]));
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', lines: paraLines });
    }
  }

  return blocks;
}

export function highlightCodeLine(line: string, language: string): CodeToken[] {
  const trimmed = line.trimStart();
  const isHashCommentLang = ['yaml', 'yml', 'sh', 'bash', 'zsh', 'py', 'python', 'dockerfile', 'conf', 'ini', 'toml'].includes(
    language
  );
  if (
    (isHashCommentLang && trimmed.startsWith('#')) ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('--')
  ) {
    return [{ kind: 'comment', text: line }];
  }

  const tokens: CodeToken[] = [];
  const regex =
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_-]*(?=\s*:)|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'plain', text: line.slice(lastIndex, match.index) });
    }
    const word = match[0];
    if (word.startsWith('"') || word.startsWith("'")) {
      tokens.push({ kind: 'string', text: word });
    } else if (/^\d/.test(word)) {
      tokens.push({ kind: 'number', text: word });
    } else if (line[match.index + word.length] === ':' && (language === 'yaml' || language === 'yml' || language === 'json')) {
      tokens.push({ kind: 'key', text: word });
    } else if (CODE_KEYWORDS.has(word)) {
      tokens.push({ kind: 'keyword', text: word });
    } else {
      tokens.push({ kind: 'plain', text: word });
    }
    lastIndex = match.index + word.length;
  }

  if (lastIndex < line.length) {
    tokens.push({ kind: 'plain', text: line.slice(lastIndex) });
  }
  return tokens.length > 0 ? tokens : [{ kind: 'plain', text: line }];
}

export function extractMentions(text: string): { everyone: boolean; usernames: string[] } {
  let everyone = false;
  const set = new Set<string>();
  const regex = /(?:^|[\s([{-])@([a-zA-Z0-9._-]{2,32})/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const target = match[1].toLowerCase();
    if (target === 'everyone' || target === 'here') {
      everyone = true;
    } else {
      set.add(target);
    }
  }
  return { everyone, usernames: Array.from(set) };
}

export function isUserMentioned(
  text: string,
  username: string,
  userRoleNames: string[] = []
): boolean {
  const { everyone, usernames } = extractMentions(text);
  if (everyone) return true;
  if (usernames.includes(username.toLowerCase())) return true;
  for (const roleName of userRoleNames) {
    const slug = roleName
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase();
    if (slug && usernames.includes(slug)) {
      return true;
    }
  }
  return false;
}

export function messageMatchesSearch(
  plaintext: string,
  authorDisplayName: string,
  authorUsername: string,
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    plaintext.toLowerCase().includes(q) ||
    authorDisplayName.toLowerCase().includes(q) ||
    authorUsername.toLowerCase().includes(q)
  );
}
