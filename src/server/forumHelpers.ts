import type { ChannelCategory, ChannelItem, ChannelType } from '../shared/types';

export const ALLOWED_CHANNEL_TYPES: ReadonlySet<ChannelType> = new Set(['text', 'voice', 'forum']);

export function normalizeChannelType(raw: unknown): ChannelType {
  if (raw === 'voice' || raw === 'forum' || raw === 'text') {
    return raw;
  }
  return 'text';
}

export function normalizeChannelName(raw: string, type: ChannelType): string {
  const trimmed = (raw || '').trim();
  if (type === 'voice') {
    // Voice rooms allow clean readable names like "Ops Lounge" or "ZFS Standup"
    return trimmed
      .replace(/[^a-zA-Z0-9 _-]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 36);
  }
  return trimmed
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function normalizeCategoryName(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9 &/_-]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

export function normalizeForumTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of rawTags) {
    if (typeof item !== 'string') continue;
    const clean = item
      .trim()
      .replace(/[^a-zA-Z0-9 _-]+/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 24);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= 5) break;
  }
  return result;
}

export function sortForumThreads<T extends { pinned: boolean; lastActivityAt: number; createdAt: number }>(
  threads: T[]
): T[] {
  return [...threads].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (b.lastActivityAt !== a.lastActivityAt) return b.lastActivityAt - a.lastActivityAt;
    return b.createdAt - a.createdAt;
  });
}

export interface GroupedCategorySection {
  category: ChannelCategory;
  channels: ChannelItem[];
}

export function groupChannelsByCategory(
  categories: ChannelCategory[],
  channels: ChannelItem[]
): {
  uncategorized: ChannelItem[];
  sections: GroupedCategorySection[];
} {
  const sortedCategories = [...categories].sort((a, b) =>
    a.position !== b.position ? a.position - b.position : a.createdAt - b.createdAt
  );
  const sortedChannels = [...channels].sort((a, b) =>
    a.position !== b.position ? a.position - b.position : a.createdAt - b.createdAt
  );

  const sectionMap = new Map<string, GroupedCategorySection>();
  const sections: GroupedCategorySection[] = [];
  for (const cat of sortedCategories) {
    const entry: GroupedCategorySection = { category: cat, channels: [] };
    sectionMap.set(cat.id, entry);
    sections.push(entry);
  }

  const uncategorized: ChannelItem[] = [];
  for (const ch of sortedChannels) {
    const bucket = ch.categoryId ? sectionMap.get(ch.categoryId) : undefined;
    if (bucket) {
      bucket.channels.push(ch);
    } else {
      uncategorized.push(ch);
    }
  }

  return { uncategorized, sections };
}
