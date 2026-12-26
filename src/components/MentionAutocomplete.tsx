import { AtSign, Bot, Megaphone, Shield } from 'lucide-react';
import type { MentionSuggestion } from '../shared/mentions';
import { BotTag, CustomIconImg } from './MediaAsset';

interface MentionAutocompleteProps {
  suggestions: MentionSuggestion[];
  activeIndex: number;
  token: string;
  query: string;
  onSelect: (suggestion: MentionSuggestion) => void;
  onHoverIndex: (index: number) => void;
}

const PRESENCE_DOT: Record<string, string> = {
  online: 'bg-[#22C55E]',
  idle: 'bg-[#F59E0B]',
  dnd: 'bg-[#EF4444]',
  invisible: 'bg-[#64748B]',
};

export function MentionAutocomplete({
  suggestions,
  activeIndex,
  token,
  query,
  onSelect,
  onHoverIndex,
}: MentionAutocompleteProps) {
  if (suggestions.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="Mention suggestions"
      data-testid="mention-autocomplete"
      className="mb-2 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-xl overflow-hidden"
    >
      <div className="px-3 py-1.5 border-b border-[var(--rn-border)] bg-[var(--rn-bg-rail)] flex items-center justify-between gap-2 text-[11px] text-[var(--rn-text-muted)]">
        <span className="font-medium text-[var(--rn-text-secondary)]">
          {query ? `Mentions matching "@${query}"` : 'Mention people, roles, or everyone'}
        </span>
        <span className="hidden sm:inline font-mono text-[10px]">
          ↑↓ select · Tab / Enter insert · Esc close
        </span>
      </div>

      <div className="max-h-60 overflow-y-auto py-1">
        {suggestions.map((item, idx) => {
          const isActive = idx === activeIndex;
          const kindBadge =
            item.kind === 'everyone'
              ? 'Broadcast'
              : item.kind === 'role'
                ? 'Role'
                : item.isBot
                  ? 'Bot'
                  : 'Person';

          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={isActive}
              data-testid={`mention-option-${item.handle.toLowerCase()}`}
              onMouseEnter={() => onHoverIndex(idx)}
              onMouseDown={(e) => {
                // Prevent textarea blur before the mention is inserted
                e.preventDefault();
                onSelect(item);
              }}
              className={`w-full px-3 py-2 flex items-center justify-between gap-3 text-left transition-colors ${
                isActive
                  ? 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]'
                  : 'text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {item.kind === 'person' ? (
                  <div className="relative shrink-0">
                    <CustomIconImg
                      iconId={item.iconId || null}
                      token={token}
                      alt={item.label}
                      fallbackText={item.label.slice(0, 2).toUpperCase()}
                      fallbackIcon={item.isBot ? <Bot className="w-3.5 h-3.5" /> : undefined}
                      fallbackBg={item.color || '#0095D5'}
                      className="w-7 h-7 rounded-full text-[11px]"
                    />
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--rn-bg-surface)] ${
                        item.online
                          ? PRESENCE_DOT[item.presenceStatus || 'online'] || PRESENCE_DOT.online
                          : 'bg-[#475569]'
                      }`}
                    />
                  </div>
                ) : item.kind === 'role' ? (
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border border-[var(--rn-border)] bg-[var(--rn-bg-main)]"
                    style={{ color: item.color || 'var(--rn-accent)' }}
                  >
                    <Shield className="w-3.5 h-3.5" />
                  </span>
                ) : (
                  <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-[#F59E0B]/15 text-[#FBBF24] border border-[#F59E0B]/30">
                    <Megaphone className="w-3.5 h-3.5" />
                  </span>
                )}

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="text-xs font-semibold truncate"
                      style={
                        item.kind === 'role' && item.color
                          ? { color: item.color }
                          : undefined
                      }
                    >
                      {item.label}
                    </span>
                    {item.isBot && <BotTag />}
                  </div>
                  <p className="text-[11px] text-[var(--rn-text-muted)] truncate">
                    {item.subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-[10px] font-mono text-[var(--rn-text-muted)]">
                  <AtSign className="w-2.5 h-2.5" />
                  <span>{item.handle}</span>
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                    item.kind === 'everyone'
                      ? 'bg-[#F59E0B]/15 text-[#FBBF24]'
                      : item.kind === 'role'
                        ? 'bg-[var(--rn-accent)]/15 text-[var(--rn-accent)]'
                        : 'bg-[var(--rn-bg-rail)] text-[var(--rn-text-muted)]'
                  }`}
                >
                  {kindBadge}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
