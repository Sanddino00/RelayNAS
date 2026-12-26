import type { PresenceStatus, ServerMember, ServerRole } from './types';

export type MentionSuggestionKind = 'person' | 'role' | 'everyone';

export interface MentionSuggestion {
  id: string;
  kind: MentionSuggestionKind;
  /** Token inserted after `@`, e.g. `maya`, `NAS-Operator`, `everyone` */
  handle: string;
  /** Human-readable display label, e.g. `Maya Lin`, `NAS Operator`, `@everyone` */
  label: string;
  /** Secondary subtitle shown in the dropdown */
  subtitle: string;
  color?: string;
  iconId?: string | null;
  online?: boolean;
  presenceStatus?: PresenceStatus;
  isBot?: boolean;
}

export interface ActiveMentionMatch {
  /** Index of the `@` character in the input string */
  start: number;
  /** Caret end index of the active query token */
  end: number;
  /** Text typed after `@` (without `@`) */
  query: string;
}

/**
 * Converts a role name such as "NAS Operator" into a single mentionable handle ("NAS-Operator")
 * so multi-word roles work cleanly without breaking token boundaries.
 */
export function slugifyRoleMention(roleName: string): string {
  const cleaned = roleName
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.slice(0, 32);
}

/**
 * Detects if the caret is currently inside an active `@...` mention token.
 * Ignores email addresses (when `@` is immediately preceded by an alphanumeric or `.` char).
 */
export function detectActiveMentionQuery(
  text: string,
  caretPos: number
): ActiveMentionMatch | null {
  const safeCaret = Math.max(0, Math.min(caretPos, text.length));
  const beforeCaret = text.slice(0, safeCaret);

  // Find the nearest `@` before the caret without crossing whitespace or newlines
  const atIndex = beforeCaret.lastIndexOf('@');
  if (atIndex === -1) return null;

  // Ensure `@` is at start of input or preceded by whitespace / opening punctuation
  if (atIndex > 0 && !/[\s([{-]/.test(beforeCaret[atIndex - 1])) {
    return null;
  }

  const query = beforeCaret.slice(atIndex + 1);
  // Stop suggesting once user types spaces or invalid mention characters
  if (/\s/.test(query) || !/^[a-zA-Z0-9._-]*$/.test(query)) {
    return null;
  }

  return {
    start: atIndex,
    end: safeCaret,
    query,
  };
}

export interface BuildMentionSuggestionsInput {
  query: string;
  members: Array<
    Pick<
      ServerMember,
      'userId' | 'username' | 'displayName' | 'avatarColor' | 'iconId' | 'roleName' | 'online' | 'presenceStatus' | 'isBot'
    >
  >;
  roles: Array<Pick<ServerRole, 'id' | 'name' | 'color' | 'iconId'>>;
  includeEveryone: boolean;
  limit?: number;
}

/**
 * Builds ranked auto-suggestions across people, server roles, and @everyone/@here.
 */
export function buildMentionSuggestions(
  input: BuildMentionSuggestionsInput
): MentionSuggestion[] {
  const q = input.query.trim().toLowerCase();
  const limit = input.limit ?? 12;

  const peopleMatches: Array<{ score: number; item: MentionSuggestion }> = [];
  for (const m of input.members) {
    const uname = m.username.toLowerCase();
    const dname = m.displayName.toLowerCase();
    let score = -1;
    if (!q) {
      score = m.online ? 10 : 5;
    } else if (uname.startsWith(q)) {
      score = 100 - uname.length;
    } else if (dname.startsWith(q)) {
      score = 90 - dname.length;
    } else if (uname.includes(q) || dname.includes(q)) {
      score = 60;
    }
    if (score >= 0) {
      peopleMatches.push({
        score,
        item: {
          id: `person:${m.userId}`,
          kind: 'person',
          handle: m.username,
          label: m.displayName,
          subtitle: m.roleName ? `@${m.username} · ${m.roleName}` : `@${m.username}`,
          color: m.avatarColor,
          iconId: m.iconId,
          online: m.online,
          presenceStatus: m.presenceStatus,
          isBot: m.isBot,
        },
      });
    }
  }

  const roleMatches: Array<{ score: number; item: MentionSuggestion }> = [];
  const seenHandles = new Set<string>();
  for (const r of input.roles) {
    const handle = slugifyRoleMention(r.name);
    if (!handle) continue;
    const handleLower = handle.toLowerCase();
    if (seenHandles.has(handleLower)) continue;
    seenHandles.add(handleLower);

    const nameLower = r.name.toLowerCase();
    let score = -1;
    if (!q) {
      score = 8;
    } else if (nameLower.startsWith(q) || handleLower.startsWith(q)) {
      score = 95 - handleLower.length;
    } else if (nameLower.includes(q) || handleLower.includes(q)) {
      score = 55;
    }
    if (score >= 0) {
      roleMatches.push({
        score,
        item: {
          id: `role:${r.id}`,
          kind: 'role',
          handle,
          label: r.name,
          subtitle: `Role · @${handle}`,
          color: r.color,
          iconId: r.iconId,
        },
      });
    }
  }

  const broadcastMatches: Array<{ score: number; item: MentionSuggestion }> = [];
  if (input.includeEveryone) {
    const specials = [
      {
        handle: 'everyone',
        label: '@everyone',
        subtitle: 'Notify all members with access to this channel',
      },
      {
        handle: 'here',
        label: '@here',
        subtitle: 'Notify online members in this channel',
      },
    ];
    for (const sp of specials) {
      let score = -1;
      if (!q) {
        score = 6;
      } else if (sp.handle.startsWith(q)) {
        score = 98 - sp.handle.length;
      } else if (sp.handle.includes(q)) {
        score = 50;
      }
      if (score >= 0) {
        broadcastMatches.push({
          score,
          item: {
            id: `broadcast:${sp.handle}`,
            kind: 'everyone',
            handle: sp.handle,
            label: sp.label,
            subtitle: sp.subtitle,
            color: '#F59E0B',
          },
        });
      }
    }
  }

  // When query is empty, show a clean grouped order: Broadcast -> Roles -> People (so all 3 are immediately visible!)
  if (!q) {
    peopleMatches.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
    return [
      ...broadcastMatches.map((x) => x.item),
      ...roleMatches.map((x) => x.item),
      ...peopleMatches.map((x) => x.item),
    ].slice(0, limit);
  }

  // When typing a query, sort strictly by relevance score
  const combined = [...broadcastMatches, ...roleMatches, ...peopleMatches];
  combined.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
  return combined.slice(0, limit).map((x) => x.item);
}

/**
 * Replaces the active `@query` span with `@handle ` and returns the new string and caret position.
 */
export function applyMentionSuggestion(
  text: string,
  match: ActiveMentionMatch,
  handle: string
): { text: string; caretPos: number } {
  const before = text.slice(0, match.start);
  const after = text.slice(match.end);
  const needsSpace = after.length === 0 || !/^\s/.test(after);
  const inserted = `@${handle}${needsSpace ? ' ' : ''}`;
  const nextText = `${before}${inserted}${after}`;
  return {
    text: nextText,
    caretPos: before.length + inserted.length,
  };
}
