import type {
  ChannelRoleOverride,
  GlobalRole,
  PresenceStatus,
  ServerPermissions,
} from '../shared/types';

export interface ChannelAccessInput {
  globalRole: GlobalRole;
  isServerOwner: boolean;
  roleId: string | null;
  memberRoleIds?: string[];
  basePermissions: ServerPermissions;
  isPrivate: boolean;
  roleOverrides: ChannelRoleOverride[];
  categoryIsPrivate?: boolean;
  categoryRoleOverrides?: ChannelRoleOverride[];
}

function getEffectiveRoleIds(roleId: string | null, memberRoleIds?: string[]): string[] {
  const set = new Set<string>();
  if (roleId) set.add(roleId);
  if (Array.isArray(memberRoleIds)) {
    for (const id of memberRoleIds) {
      if (id) set.add(id);
    }
  }
  return Array.from(set);
}

function evaluateOverridesForRoles(
  roleIds: string[],
  overrides: ChannelRoleOverride[],
  isPrivate: boolean,
  baseCanView: boolean,
  baseCanSend: boolean
): { canView: boolean; canSend: boolean; explicitSendOverride: boolean | null } {
  const matched = roleIds.length > 0
    ? overrides.filter((o) => roleIds.includes(o.roleId))
    : [];

  const anyAllowView = matched.some((o) => o.allowView === true);
  const anyDenyView = matched.some((o) => o.allowView === false);
  let canView: boolean;
  if (isPrivate) {
    // Private scope: visible if ANY held role explicitly allows view
    canView = anyAllowView;
  } else if (anyAllowView) {
    canView = true;
  } else if (anyDenyView) {
    canView = false;
  } else {
    canView = baseCanView;
  }

  if (!canView) {
    return { canView: false, canSend: false, explicitSendOverride: false };
  }

  const anyAllowSend = matched.some((o) => o.allowSend === true);
  const anyDenySend = matched.some((o) => o.allowSend === false);
  let explicitSendOverride: boolean | null = null;
  let canSend: boolean;
  if (anyAllowSend) {
    canSend = true;
    explicitSendOverride = true;
  } else if (anyDenySend) {
    canSend = false;
    explicitSendOverride = false;
  } else {
    canSend = baseCanSend;
  }

  return { canView, canSend, explicitSendOverride };
}

export function resolveCategoryAccess(input: {
  globalRole: GlobalRole;
  isServerOwner: boolean;
  roleId: string | null;
  memberRoleIds?: string[];
  basePermissions: ServerPermissions;
  isPrivate: boolean;
  roleOverrides: ChannelRoleOverride[];
}): { canView: boolean; canSend: boolean } {
  if (
    input.globalRole === 'admin' ||
    input.isServerOwner ||
    input.basePermissions.administrator
  ) {
    return { canView: true, canSend: true };
  }
  const roleIds = getEffectiveRoleIds(input.roleId, input.memberRoleIds);
  const res = evaluateOverridesForRoles(
    roleIds,
    input.roleOverrides,
    input.isPrivate,
    Boolean(input.basePermissions.viewChannels),
    Boolean(input.basePermissions.sendMessages)
  );
  return { canView: res.canView, canSend: res.canSend };
}

export function resolveChannelAccess(input: ChannelAccessInput): {
  canView: boolean;
  canSend: boolean;
} {
  if (
    input.globalRole === 'admin' ||
    input.isServerOwner ||
    input.basePermissions.administrator
  ) {
    return { canView: true, canSend: true };
  }

  const roleIds = getEffectiveRoleIds(input.roleId, input.memberRoleIds);

  // If the channel belongs to a category with restrictions, check category access first
  let inheritedCanSend = Boolean(input.basePermissions.sendMessages);
  if (input.categoryIsPrivate || (input.categoryRoleOverrides && input.categoryRoleOverrides.length > 0)) {
    const catResult = evaluateOverridesForRoles(
      roleIds,
      input.categoryRoleOverrides || [],
      Boolean(input.categoryIsPrivate),
      Boolean(input.basePermissions.viewChannels),
      inheritedCanSend
    );
    if (!catResult.canView) {
      return { canView: false, canSend: false };
    }
    inheritedCanSend = catResult.canSend;
  }

  const chResult = evaluateOverridesForRoles(
    roleIds,
    input.roleOverrides,
    input.isPrivate,
    Boolean(input.basePermissions.viewChannels),
    inheritedCanSend
  );
  return { canView: chResult.canView, canSend: chResult.canSend };
}

export function sanitizeRoleOverrides(
  raw: unknown,
  validRoleIds: Set<string>
): ChannelRoleOverride[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ChannelRoleOverride[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const roleId = typeof obj.roleId === 'string' ? obj.roleId.trim() : '';
    if (!roleId || !validRoleIds.has(roleId) || seen.has(roleId)) continue;
    seen.add(roleId);

    const allowView =
      obj.allowView === true ? true : obj.allowView === false ? false : null;
    const allowSend =
      obj.allowSend === true ? true : obj.allowSend === false ? false : null;
    if (allowView === null && allowSend === null) continue;
    out.push({ roleId, allowView, allowSend });
  }
  return out;
}

export function evaluateInviteStatus(
  invite: { uses: number; maxUses: number | null; expiresAt: number | null },
  nowMs = Date.now()
): { usable: boolean; reason?: string } {
  if (invite.expiresAt !== null && invite.expiresAt <= nowMs) {
    return { usable: false, reason: 'This invite link has expired.' };
  }
  if (invite.maxUses !== null && invite.uses >= invite.maxUses) {
    return { usable: false, reason: 'This invite link has reached its maximum uses.' };
  }
  return { usable: true };
}

export function normalizePresenceStatus(raw: unknown): PresenceStatus {
  if (raw === 'online' || raw === 'idle' || raw === 'dnd' || raw === 'invisible') {
    return raw;
  }
  return 'online';
}

export function normalizeCustomStatus(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
}

export interface ReorderCategoryItem {
  id: string;
  position: number;
}

export interface ReorderChannelItem {
  id: string;
  categoryId: string | null;
  position: number;
}

export function normalizeReorderPayload(
  rawCategories: unknown,
  rawChannels: unknown,
  validCategoryIds: Set<string>,
  validChannelIds: Set<string>
): { categories: ReorderCategoryItem[]; channels: ReorderChannelItem[] } {
  const categories: ReorderCategoryItem[] = [];
  const seenCat = new Set<string>();
  if (Array.isArray(rawCategories)) {
    for (const item of rawCategories) {
      if (!item || typeof item !== 'object') continue;
      const id = typeof (item as { id?: unknown }).id === 'string' ? (item as { id: string }).id : '';
      if (!id || !validCategoryIds.has(id) || seenCat.has(id)) continue;
      seenCat.add(id);
      categories.push({ id, position: categories.length });
    }
  }

  const channels: ReorderChannelItem[] = [];
  const seenCh = new Set<string>();
  if (Array.isArray(rawChannels)) {
    for (const item of rawChannels) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as { id?: unknown; categoryId?: unknown };
      const id = typeof obj.id === 'string' ? obj.id : '';
      if (!id || !validChannelIds.has(id) || seenCh.has(id)) continue;
      seenCh.add(id);
      const rawCat = typeof obj.categoryId === 'string' && obj.categoryId.trim() ? obj.categoryId.trim() : null;
      const categoryId = rawCat && validCategoryIds.has(rawCat) ? rawCat : null;
      channels.push({ id, categoryId, position: channels.length });
    }
  }

  return { categories, channels };
}
