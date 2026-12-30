import type { GlobalRole } from './types';

export function extractCustomReactionId(emoji: string): string | null {
  if (!emoji || !emoji.startsWith('custom:')) return null;
  const id = emoji.slice(7).trim();
  return id.length > 0 ? id : null;
}

export function canUserAccessCustomReaction(opts: {
  reactionServerId: string | null;
  userGlobalRole: GlobalRole;
  memberServerIds: ReadonlySet<string>;
}): boolean {
  if (opts.reactionServerId === null) return true;
  if (opts.userGlobalRole === 'admin') return true;
  return opts.memberServerIds.has(opts.reactionServerId);
}

export function canUserUseCustomReactionInContext(opts: {
  reactionServerId: string | null;
  userGlobalRole: GlobalRole;
  memberServerIds: ReadonlySet<string>;
  targetScope: 'channel' | 'forum' | 'dm';
  targetServerId?: string | null;
}): boolean {
  if (
    !canUserAccessCustomReaction({
      reactionServerId: opts.reactionServerId,
      userGlobalRole: opts.userGlobalRole,
      memberServerIds: opts.memberServerIds,
    })
  ) {
    return false;
  }

  if (opts.reactionServerId === null) return true;
  if (opts.userGlobalRole === 'admin') return true;
  if (opts.targetScope === 'dm') {
    // Non-admin can use a server's custom reactions in DMs ONLY if they are a member of that server
    // (already enforced by canUserAccessCustomReaction above).
    return true;
  }

  // Inside a server channel or forum, non-admin users can use global reactions or that server's own reactions.
  return Boolean(opts.targetServerId && opts.reactionServerId === opts.targetServerId);
}

export function filterAccessibleCustomReactions<T extends { serverId: string | null }>(
  reactions: readonly T[],
  opts: {
    userGlobalRole: GlobalRole;
    memberServerIds: ReadonlySet<string>;
    scope: 'all' | 'dm' | 'server';
    activeServerId?: string | null;
  }
): T[] {
  const filtered = reactions.filter((r) => {
    if (
      !canUserAccessCustomReaction({
        reactionServerId: r.serverId,
        userGlobalRole: opts.userGlobalRole,
        memberServerIds: opts.memberServerIds,
      })
    ) {
      return false;
    }
    if (opts.scope === 'server') {
      if (opts.userGlobalRole === 'admin') {
        return true;
      }
      return r.serverId === null || (Boolean(opts.activeServerId) && r.serverId === opts.activeServerId);
    }
    return true;
  });

  if (opts.scope === 'server' && opts.userGlobalRole === 'admin' && opts.activeServerId) {
    const rank = (serverId: string | null) =>
      serverId === opts.activeServerId ? 0 : serverId === null ? 1 : 2;
    return [...filtered].sort((a, b) => rank(a.serverId) - rank(b.serverId));
  }

  return filtered;
}

export function canUserUploadCustomReaction(opts: {
  targetServerId: string | null;
  userGlobalRole: GlobalRole;
  isServerMember: boolean;
  isServerOwner: boolean;
  hasManageCustomReactions: boolean;
}): boolean {
  if (opts.targetServerId === null) {
    return opts.userGlobalRole === 'admin';
  }
  if (opts.userGlobalRole === 'admin') return true;
  return opts.isServerMember && (opts.isServerOwner || opts.hasManageCustomReactions);
}
