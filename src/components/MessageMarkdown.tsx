import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import {
  highlightCodeLine,
  parseMessageMarkdown,
  type CodeToken,
  type InlineNode,
  type MarkdownBlock,
} from '../shared/markdown';

import { slugifyRoleMention } from '../shared/mentions';
import { copyTextToClipboard } from '../client/cryptoClient';

interface RoleMentionMeta {
  name: string;
  color: string;
}

interface MessageMarkdownProps {
  text: string;
  currentUsername?: string;
  currentRoleNames?: string[];
  roles?: RoleMentionMeta[];
  searchQuery?: string;
}

const TOKEN_CLASSES: Record<CodeToken['kind'], string> = {
  plain: 'text-[var(--rn-text-primary)]',
  comment: 'text-[var(--rn-text-muted)] italic',
  string: 'text-[#34D399]',
  keyword: 'text-[#60A5FA] font-medium',
  number: 'text-[#F59E0B]',
  key: 'text-[#38BDF8]',
};

function renderHighlightedText(value: string, query?: string): React.ReactNode {
  const q = query?.trim();
  if (!q) return value;
  const lowerVal = value.toLowerCase();
  const lowerQ = q.toLowerCase();
  if (!lowerVal.includes(lowerQ)) return value;

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let idx = lowerVal.indexOf(lowerQ, cursor);
  let keyIdx = 0;

  while (idx !== -1) {
    if (idx > cursor) {
      parts.push(value.slice(cursor, idx));
    }
    parts.push(
      <mark
        key={`hl-${keyIdx++}`}
        className="bg-[#F59E0B]/35 text-[var(--rn-text-primary)] rounded px-0.5"
      >
        {value.slice(idx, idx + q.length)}
      </mark>
    );
    cursor = idx + q.length;
    idx = lowerVal.indexOf(lowerQ, cursor);
  }
  if (cursor < value.length) {
    parts.push(value.slice(cursor));
  }
  return parts;
}

interface InlineRenderContext {
  currentUsername?: string;
  currentRoleSlugs: Set<string>;
  roleMap: Map<string, RoleMentionMeta>;
  searchQuery?: string;
}

function SpoilerSpan({ children }: { children: React.ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setRevealed((prev) => !prev)}
      aria-label={revealed ? 'Hide spoiler' : 'Reveal spoiler'}
      aria-expanded={revealed}
      data-testid="markdown-spoiler"
      className={`inline px-1.5 py-0.5 mx-0.5 rounded transition-colors align-baseline text-left ${
        revealed
          ? 'bg-[var(--rn-bg-rail)] text-[var(--rn-text-primary)]'
          : 'bg-[var(--rn-border)] text-transparent select-none hover:bg-[var(--rn-text-muted)]/40 cursor-pointer'
      }`}
    >
      <span className={revealed ? '' : 'opacity-0'}>{children}</span>
    </button>
  );
}

function renderInlineNodes(
  nodes: InlineNode[],
  ctx: InlineRenderContext,
  keyPrefix = 'n'
): React.ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return (
          <React.Fragment key={key}>
            {renderHighlightedText(node.value, ctx.searchQuery)}
          </React.Fragment>
        );
      case 'code':
        return (
          <code
            key={key}
            className="px-1.5 py-0.5 mx-0.5 rounded bg-[var(--rn-bg-rail)] border border-[var(--rn-border)] font-mono text-[12px] text-[var(--rn-text-primary)]"
          >
            {node.value}
          </code>
        );
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-[var(--rn-text-primary)]">
            {renderInlineNodes(node.children, ctx, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, ctx, key)}
          </em>
        );
      case 'underline':
        return (
          <u key={key} className="underline underline-offset-2">
            {renderInlineNodes(node.children, ctx, key)}
          </u>
        );
      case 'strike':
        return (
          <del key={key} className="line-through opacity-75">
            {renderInlineNodes(node.children, ctx, key)}
          </del>
        );
      case 'spoiler':
        return (
          <SpoilerSpan key={key}>
            {renderInlineNodes(node.children, ctx, key)}
          </SpoilerSpan>
        );
      case 'mention': {
        const targetLower = node.target.toLowerCase();
        const matchedRole = !node.isEveryone ? ctx.roleMap.get(targetLower) : undefined;
        const isSelfUser =
          Boolean(ctx.currentUsername) &&
          targetLower === ctx.currentUsername!.toLowerCase();
        const isSelfRole = Boolean(matchedRole && ctx.currentRoleSlugs.has(targetLower));

        if (matchedRole) {
          return (
            <span
              key={key}
              data-mention={targetLower}
              data-mention-kind="role"
              style={{
                color: matchedRole.color,
                backgroundColor: `${matchedRole.color}22`,
                borderColor: `${matchedRole.color}${isSelfRole ? '80' : '44'}`,
              }}
              className="inline-block px-1.5 py-0.5 rounded font-medium text-[13px] border"
            >
              @{matchedRole.name}
            </span>
          );
        }

        const highlightSelf = node.isEveryone || isSelfUser;
        return (
          <span
            key={key}
            data-mention={targetLower}
            data-mention-kind={node.isEveryone ? 'everyone' : 'person'}
            className={`inline-block px-1 py-0.5 rounded font-medium text-[13px] ${
              highlightSelf
                ? 'bg-[#F59E0B]/20 text-[#FBBF24] border border-[#F59E0B]/30'
                : 'bg-[var(--rn-accent)]/15 text-[var(--rn-accent)]'
            }`}
          >
            @{node.target}
          </span>
        );
      }
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--rn-accent)] hover:underline break-all"
          >
            {node.label}
          </a>
        );
      default:
        return null;
    }
  });
}

function CodeBlockCard({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  const lines = code.split('\n');

  return (
    <div
      className="my-1.5 max-w-2xl rounded-lg bg-[var(--rn-bg-rail)] border border-[var(--rn-border)] overflow-hidden"
      data-testid="markdown-codeblock"
    >
      <div className="px-3 py-1.5 flex items-center justify-between gap-2 bg-[var(--rn-bg-surface)] border-b border-[var(--rn-border)]">
        <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--rn-text-muted)]">
          {language || 'text'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code block"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#16A34A]" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs leading-relaxed font-mono">
        <code>
          {lines.map((line, lineIdx) => (
            <div key={lineIdx} className="whitespace-pre">
              {line.length === 0 ? (
                '\u00A0'
              ) : (
                highlightCodeLine(line, language).map((token, tIdx) => (
                  <span key={tIdx} className={TOKEN_CLASSES[token.kind]}>
                    {token.text}
                  </span>
                ))
              )}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}

export function MessageMarkdown({
  text,
  currentUsername,
  currentRoleNames = [],
  roles = [],
  searchQuery,
}: MessageMarkdownProps) {
  const blocks: MarkdownBlock[] = parseMessageMarkdown(text);

  const roleMap = new Map<string, RoleMentionMeta>();
  for (const r of roles) {
    const slug = slugifyRoleMention(r.name).toLowerCase();
    if (slug) {
      roleMap.set(slug, r);
    }
  }
  const currentRoleSlugs = new Set<string>();
  for (const name of currentRoleNames) {
    const slug = slugifyRoleMention(name).toLowerCase();
    if (slug) {
      currentRoleSlugs.add(slug);
    }
  }

  const ctx: InlineRenderContext = {
    currentUsername,
    currentRoleSlugs,
    roleMap,
    searchQuery,
  };

  return (
    <div className="space-y-1 text-sm text-[var(--rn-text-secondary)] leading-relaxed break-words">
      {blocks.map((block, bIdx) => {
        if (block.type === 'heading') {
          if (block.level === 1) {
            return (
              <h1
                key={bIdx}
                className="text-xl font-bold text-[var(--rn-text-primary)] leading-snug pt-1 pb-0.5 tracking-tight"
              >
                {renderInlineNodes(block.children, ctx, `h1-${bIdx}`)}
              </h1>
            );
          }
          if (block.level === 2) {
            return (
              <h2
                key={bIdx}
                className="text-lg font-bold text-[var(--rn-text-primary)] leading-snug pt-0.5 pb-0.5"
              >
                {renderInlineNodes(block.children, ctx, `h2-${bIdx}`)}
              </h2>
            );
          }
          return (
            <h3
              key={bIdx}
              className="text-[15px] font-semibold text-[var(--rn-text-primary)] leading-snug pt-0.5"
            >
              {renderInlineNodes(block.children, ctx, `h3-${bIdx}`)}
            </h3>
          );
        }
        if (block.type === 'subtext') {
          return (
            <p
              key={bIdx}
              className="text-xs text-[var(--rn-text-muted)] leading-normal"
            >
              {renderInlineNodes(block.children, ctx, `sub-${bIdx}`)}
            </p>
          );
        }
        if (block.type === 'codeblock') {
          return <CodeBlockCard key={bIdx} language={block.language} code={block.code} />;
        }
        if (block.type === 'list') {
          if (block.ordered) {
            return (
              <ol
                key={bIdx}
                className="list-decimal list-outside pl-5 my-1 space-y-0.5 text-[var(--rn-text-secondary)]"
              >
                {block.items.map((itemNodes, iIdx) => (
                  <li key={iIdx}>
                    {renderInlineNodes(itemNodes, ctx, `ol-${bIdx}-${iIdx}`)}
                  </li>
                ))}
              </ol>
            );
          }
          return (
            <ul
              key={bIdx}
              className="list-disc list-outside pl-5 my-1 space-y-0.5 text-[var(--rn-text-secondary)]"
            >
              {block.items.map((itemNodes, iIdx) => (
                <li key={iIdx}>
                  {renderInlineNodes(itemNodes, ctx, `ul-${bIdx}-${iIdx}`)}
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={bIdx}
              className="pl-3 py-0.5 my-1 border-l-2 border-[var(--rn-accent)] text-[var(--rn-text-muted)] space-y-0.5"
            >
              {block.lines.map((lineNodes, lIdx) => (
                <div key={lIdx}>
                  {renderInlineNodes(lineNodes, ctx, `bq-${bIdx}-${lIdx}`)}
                </div>
              ))}
            </blockquote>
          );
        }
        return (
          <div key={bIdx} className="space-y-0.5">
            {block.lines.map((lineNodes, lIdx) => (
              <p key={lIdx} className="min-h-[1.25em]">
                {lineNodes.length === 0
                  ? '\u00A0'
                  : renderInlineNodes(lineNodes, ctx, `p-${bIdx}-${lIdx}`)}
              </p>
            ))}
          </div>
        );
      })}
    </div>
  );
}
