import type { VoiceParticipant } from '../shared/types';

export interface VoiceParticipantInput {
  userId: string;
  username: string;
  displayName: string;
  avatarColor: string;
  iconId: string | null;
  serverId: string;
  channelId: string;
  muted?: boolean;
  deafened?: boolean;
}

/**
 * Pure server-authoritative voice room state manager.
 * Guarantees each user can be connected to at most one voice channel at a time,
 * tracks mute/deafen/speaking state, and cleans up cleanly on disconnect.
 */
export class VoiceStateManager {
  // userId -> active participant record
  private readonly byUser = new Map<string, VoiceParticipant>();

  join(input: VoiceParticipantInput, nowMs = Date.now()): {
    previousChannelId: string | null;
    previousServerId: string | null;
    participant: VoiceParticipant;
  } {
    const existing = this.byUser.get(input.userId);
    const previousChannelId = existing ? existing.channelId : null;
    const previousServerId = existing ? existing.serverId : null;

    const deafened = Boolean(input.deafened);
    const serverMuted = Boolean(existing?.serverMuted && existing.serverId === input.serverId);
    const muted = deafened || serverMuted ? true : Boolean(input.muted);

    const participant: VoiceParticipant = {
      userId: input.userId,
      username: input.username,
      displayName: input.displayName,
      avatarColor: input.avatarColor,
      iconId: input.iconId,
      serverId: input.serverId,
      channelId: input.channelId,
      muted,
      serverMuted,
      deafened,
      speaking: false,
      screenSharing: false,
      screenQuality: null,
      joinedAt: existing && existing.channelId === input.channelId ? existing.joinedAt : nowMs,
    };

    this.byUser.set(input.userId, participant);
    return { previousChannelId, previousServerId, participant };
  }

  leave(userId: string): VoiceParticipant | null {
    const existing = this.byUser.get(userId);
    if (!existing) return null;
    this.byUser.delete(userId);
    return existing;
  }

  updateState(
    userId: string,
    patch: {
      muted?: boolean;
      deafened?: boolean;
      speaking?: boolean;
      screenSharing?: boolean;
      screenQuality?: '720p30' | '1080p30' | null;
    }
  ): VoiceParticipant | null {
    const existing = this.byUser.get(userId);
    if (!existing) return null;

    const nextDeafened = patch.deafened !== undefined ? Boolean(patch.deafened) : existing.deafened;
    const isServerMuted = Boolean(existing.serverMuted);
    let nextMuted = patch.muted !== undefined ? Boolean(patch.muted) : existing.muted;
    if (nextDeafened || isServerMuted) {
      nextMuted = true;
    }
    const nextSpeaking =
      nextMuted || nextDeafened || isServerMuted
        ? false
        : patch.speaking !== undefined
          ? Boolean(patch.speaking)
          : existing.speaking;

    const nextScreenSharing =
      patch.screenSharing !== undefined
        ? Boolean(patch.screenSharing)
        : Boolean(existing.screenSharing);

    let nextScreenQuality: '720p30' | '1080p30' | null = null;
    if (nextScreenSharing) {
      if (patch.screenQuality === '1080p30' || patch.screenQuality === '720p30') {
        nextScreenQuality = patch.screenQuality;
      } else if (existing.screenQuality === '1080p30' || existing.screenQuality === '720p30') {
        nextScreenQuality = existing.screenQuality;
      } else {
        nextScreenQuality = '720p30';
      }
    }

    const updated: VoiceParticipant = {
      ...existing,
      muted: nextMuted,
      serverMuted: isServerMuted,
      deafened: nextDeafened,
      speaking: nextSpeaking,
      screenSharing: nextScreenSharing,
      screenQuality: nextScreenQuality,
    };
    this.byUser.set(userId, updated);
    return updated;
  }

  setServerMuted(userId: string, serverMuted: boolean): VoiceParticipant | null {
    const existing = this.byUser.get(userId);
    if (!existing) return null;
    const nextServerMuted = Boolean(serverMuted);
    const nextMuted = nextServerMuted ? true : existing.deafened ? true : false;
    const updated: VoiceParticipant = {
      ...existing,
      serverMuted: nextServerMuted,
      muted: nextMuted,
      speaking: nextMuted ? false : existing.speaking,
    };
    this.byUser.set(userId, updated);
    return updated;
  }

  moveUser(
    userId: string,
    targetChannelId: string,
    nowMs = Date.now()
  ): { previousChannelId: string; participant: VoiceParticipant } | null {
    const existing = this.byUser.get(userId);
    if (!existing || existing.channelId === targetChannelId) return null;
    const previousChannelId = existing.channelId;
    const updated: VoiceParticipant = {
      ...existing,
      channelId: targetChannelId,
      speaking: false,
      screenSharing: false,
      screenQuality: null,
      joinedAt: nowMs,
    };
    this.byUser.set(userId, updated);
    return { previousChannelId, participant: updated };
  }

  getParticipant(userId: string): VoiceParticipant | null {
    return this.byUser.get(userId) || null;
  }

  getChannelParticipants(channelId: string): VoiceParticipant[] {
    const list: VoiceParticipant[] = [];
    for (const p of this.byUser.values()) {
      if (p.channelId === channelId) list.push(p);
    }
    return list.sort((a, b) => a.joinedAt - b.joinedAt);
  }

  getServerVoiceStates(serverId: string): Record<string, VoiceParticipant[]> {
    const map: Record<string, VoiceParticipant[]> = {};
    for (const p of this.byUser.values()) {
      if (p.serverId !== serverId) continue;
      if (!map[p.channelId]) map[p.channelId] = [];
      map[p.channelId].push(p);
    }
    for (const chId of Object.keys(map)) {
      map[chId].sort((a, b) => a.joinedAt - b.joinedAt);
    }
    return map;
  }

  getAllVoiceStates(): Record<string, VoiceParticipant[]> {
    const map: Record<string, VoiceParticipant[]> = {};
    for (const p of this.byUser.values()) {
      if (!map[p.channelId]) map[p.channelId] = [];
      map[p.channelId].push(p);
    }
    for (const chId of Object.keys(map)) {
      map[chId].sort((a, b) => a.joinedAt - b.joinedAt);
    }
    return map;
  }

  removeChannel(channelId: string): VoiceParticipant[] {
    const removed: VoiceParticipant[] = [];
    for (const [uid, p] of this.byUser.entries()) {
      if (p.channelId === channelId) {
        removed.push(p);
        this.byUser.delete(uid);
      }
    }
    return removed;
  }
}
