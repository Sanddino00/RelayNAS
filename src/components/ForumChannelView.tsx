import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FileArchive,
  Film,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Lock,
  LockOpen,
  Maximize2,
  MessageSquare,
  Music,
  Paperclip,
  Pin,
  Plus,
  Search,
  Send,
  SmilePlus,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AttachmentMeta,
  ChannelItem,
  CustomReaction,
  EncryptedForumPost,
  ForumThreadSummary,
  ServerMember,
  ServerPermissions,
  ServerRole,
  UserProfile,
} from '../shared/types';
import {
  classifyAttachmentPreviewKind,
  filterForumThreads,
  resolveVisibleMessageText,
  type ForumSolvedFilter,
} from '../shared/chatEnhancements';
import { filterAccessibleCustomReactions } from '../shared/customReactionAccess';
import {
  applyMentionSuggestion,
  buildMentionSuggestions,
  detectActiveMentionQuery,
  type ActiveMentionMatch,
  type MentionSuggestion,
} from '../shared/mentions';
import {
  apiRequest,
  deleteStagedAttachment,
  fetchAuthorizedBlob,
  formatBytesClient,
  uploadAttachments,
  UploadCancelledError,
} from '../client/api';
import { decryptMessageText, encryptMessageText, type RoomCryptoKey } from '../client/cryptoClient';
import {
  CustomIconImg,
  CustomReactionMedia,
  RoleIconInline,
  useAuthorizedMediaUrl,
} from './MediaAsset';
import { MessageMarkdown } from './MessageMarkdown';
import { MentionAutocomplete } from './MentionAutocomplete';
import { UploadProgressBar } from './UploadProgressBar';
import { classifyComposerKeyAction } from '../shared/composerKeys';
import { extractClipboardFiles, type UploadProgressInfo } from '../shared/clipboardFiles';

async function downloadForumAttachment(url: string, token: string, filename: string): Promise<void> {
  const blob = await fetchAuthorizedBlob(url, token);
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

const QUICK_EMOJIS = ['👍', '🔥', '🚀', '✅', '🎉', '🔒', '💡', '👀'];
const FORUM_VIEW_STORAGE_KEY = 'relaynas_forum_view_mode';

function loadForumViewMode(): 'gallery' | 'list' {
  try {
    const saved = localStorage.getItem(FORUM_VIEW_STORAGE_KEY);
    if (saved === 'list' || saved === 'gallery') return saved;
  } catch {
    // ignore
  }
  return 'gallery';
}

function ForumCoverImage({
  attachmentId,
  token,
  alt,
  className,
}: {
  attachmentId: string;
  token: string;
  alt: string;
  className: string;
}) {
  const src = useAuthorizedMediaUrl(`/api/attachments/${attachmentId}`, token);
  if (!src) {
    return (
      <div
        className={`${className} bg-[var(--rn-bg-elevated)] animate-pulse flex items-center justify-center text-[var(--rn-text-muted)]`}
      >
        <ImageIcon className="w-6 h-6 opacity-40" />
      </div>
    );
  }
  return <img src={src} alt={alt} referrerPolicy="no-referrer" className={className} />;
}

function ForumPostAttachmentItem({
  att,
  token,
  onOpenLightbox,
}: {
  att: AttachmentMeta;
  token: string;
  onOpenLightbox: (att: AttachmentMeta) => void;
}) {
  const kind = classifyAttachmentPreviewKind(att.mimeType);
  const shouldLoad = kind === 'image' || kind === 'video' || kind === 'audio';
  const mediaSrc = useAuthorizedMediaUrl(shouldLoad ? `/api/attachments/${att.id}` : null, token);

  if (kind === 'image') {
    return (
      <div className="w-full max-w-2xl rounded-xl overflow-hidden bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
        {mediaSrc ? (
          <button
            type="button"
            onClick={() => onOpenLightbox(att)}
            aria-label={`Open full preview of ${att.originalName}`}
            className="group/fimg relative block w-full bg-[var(--rn-bg-rail)] p-1.5 cursor-zoom-in"
          >
            <img
              src={mediaSrc}
              alt={att.originalName}
              referrerPolicy="no-referrer"
              className="block mx-auto max-h-[520px] max-w-full w-auto h-auto object-contain"
            />
            <span className="absolute top-2.5 right-2.5 p-1.5 rounded-md bg-black/65 text-white opacity-0 group-hover/fimg:opacity-100 transition-opacity">
              <Maximize2 className="w-3.5 h-3.5" />
            </span>
          </button>
        ) : (
          <div className="h-48 flex items-center justify-center text-xs text-[var(--rn-text-muted)]">
            Loading compressed image from NAS...
          </div>
        )}
        <div className="px-3 py-2 flex items-center justify-between gap-2 border-t border-[var(--rn-border)]">
          <div className="min-w-0 flex items-center gap-2">
            <ImageIcon className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
            <span className="text-xs font-medium text-[var(--rn-text-primary)] truncate">
              {att.originalName}
            </span>
            <span className="text-[10px] font-mono text-[var(--rn-text-muted)] tabular-nums shrink-0">
              {att.uncompressed
                ? `${formatBytesClient(att.originalSize)} · Uncompressed`
                : `${formatBytesClient(att.originalSize)} · ${formatBytesClient(att.compressedSize)} comp`}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              void downloadForumAttachment(`/api/attachments/${att.id}`, token, att.originalName)
            }
            aria-label={`Download ${att.originalName}`}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </button>
        </div>
      </div>
    );
  }

  if (kind === 'video') {
    return (
      <div className="w-full max-w-2xl rounded-xl overflow-hidden bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
        <div className="relative bg-black max-h-[380px] overflow-hidden">
          {mediaSrc ? (
            <>
              <video
                src={mediaSrc}
                controls
                preload="metadata"
                playsInline
                className="w-full max-h-[380px] object-contain"
              />
              <button
                type="button"
                onClick={() => onOpenLightbox(att)}
                aria-label={`Open full-screen video ${att.originalName}`}
                className="absolute top-2.5 right-2.5 p-1.5 rounded-md bg-black/65 hover:bg-black/85 text-white"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <div className="h-44 flex items-center justify-center text-xs text-white/60">
              Loading video stream...
            </div>
          )}
        </div>
        <div className="px-3 py-2 flex items-center justify-between gap-2 border-t border-[var(--rn-border)]">
          <div className="min-w-0 flex items-center gap-2">
            <Film className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
            <span className="text-xs font-medium text-[var(--rn-text-primary)] truncate">
              {att.originalName}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              void downloadForumAttachment(`/api/attachments/${att.id}`, token, att.originalName)
            }
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </button>
        </div>
      </div>
    );
  }

  if (kind === 'audio') {
    return (
      <div className="w-full max-w-md rounded-xl overflow-hidden bg-[var(--rn-bg-main)] border border-[var(--rn-border)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--rn-text-primary)] min-w-0">
            <Music className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
            <span className="truncate">{att.originalName}</span>
          </span>
          <button
            type="button"
            onClick={() =>
              void downloadForumAttachment(`/api/attachments/${att.id}`, token, att.originalName)
            }
            aria-label={`Download ${att.originalName}`}
            className="text-[11px] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
        {mediaSrc ? (
          <audio
            src={mediaSrc}
            controls
            preload="metadata"
            aria-label={`Audio player for ${att.originalName}`}
            className="w-full h-9"
          />
        ) : (
          <p className="text-[11px] font-mono text-[var(--rn-text-muted)]">Loading audio...</p>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() =>
        void downloadForumAttachment(`/api/attachments/${att.id}`, token, att.originalName)
      }
      className="inline-flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] hover:border-[var(--rn-accent)]/60 text-left"
    >
      <FileArchive className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
      <div className="min-w-0">
        <p className="text-xs font-medium text-[var(--rn-text-primary)] truncate max-w-[200px]">
          {att.originalName}
        </p>
        <p className="text-[10px] font-mono text-[var(--rn-text-muted)] tabular-nums">
          {att.uncompressed
            ? `${formatBytesClient(att.originalSize)} · Uncompressed`
            : `${formatBytesClient(att.originalSize)} · ${formatBytesClient(att.compressedSize)} comp`}
        </p>
      </div>
      <Download className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
    </button>
  );
}

function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface ForumChannelViewProps {
  channel: ChannelItem;
  token: string;
  user: UserProfile;
  roomKey?: { key: RoomCryptoKey; fingerprint: string };
  effectivePermissions: ServerPermissions;
  isTimedOut: boolean;
  members: ServerMember[];
  roles: ServerRole[];
  threads: ForumThreadSummary[];
  activeThreadId: string | null;
  posts: EncryptedForumPost[];
  customReactions: CustomReaction[];
  onOpenLightbox: (att: AttachmentMeta) => void;
  onOpenUserProfile?: (userId: string) => void;
  onSelectThread: (threadId: string | null) => void;
  onRefreshThreads: () => Promise<void>;
  onRefreshPosts: () => Promise<void>;
  onMediaChanged?: () => void;
}

export function ForumChannelView({
  channel,
  token,
  user,
  roomKey,
  effectivePermissions,
  isTimedOut,
  members,
  roles,
  threads,
  activeThreadId,
  posts,
  customReactions,
  onOpenLightbox,
  onOpenUserProfile,
  onSelectThread,
  onRefreshThreads,
  onRefreshPosts,
  onMediaChanged,
}: ForumChannelViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [solvedFilter, setSolvedFilter] = useState<ForumSolvedFilter>('all');
  const [viewMode, setViewMode] = useState<'gallery' | 'list'>(() => loadForumViewMode());
  const [showNewPostForm, setShowNewPostForm] = useState(false);
  const [newUploadProgress, setNewUploadProgress] = useState<UploadProgressInfo | null>(null);
  const [replyUploadProgress, setReplyUploadProgress] = useState<UploadProgressInfo | null>(null);
  const newUploadAbortRef = useRef<AbortController | null>(null);
  const replyUploadAbortRef = useRef<AbortController | null>(null);

  // New thread form state
  const [newTitle, setNewTitle] = useState('');
  const [newTagsInput, setNewTagsInput] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newAttachments, setNewAttachments] = useState<AttachmentMeta[]>([]);
  const forumOriginalsRef = useRef<Map<string, File>>(new Map());
  const [sendUncompressed, setSendUncompressed] = useState(false);
  const sendUncompressedRef = useRef(false);
  sendUncompressedRef.current = sendUncompressed;
  const [uploadingNewFiles, setUploadingNewFiles] = useState(false);
  const [creatingThread, setCreatingThread] = useState(false);

  // Thread reply state + @mention autocomplete
  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<AttachmentMeta[]>([]);
  const [uploadingReplyFiles, setUploadingReplyFiles] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [activeMention, setActiveMention] = useState<ActiveMentionMatch | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);

  // Decrypted previews & posts
  const [previewMap, setPreviewMap] = useState<Record<string, string>>({});
  const [decryptedPosts, setDecryptedPosts] = useState<Record<string, string>>({});

  // Post actions
  const [pickerPostId, setPickerPostId] = useState<string | null>(null);
  const [inspectedPostId, setInspectedPostId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const newFileInputRef = useRef<HTMLInputElement | null>(null);
  const coverImageInputRef = useRef<HTMLInputElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
  }, [channel.id, activeThreadId]);

  const myMember = members.find((m) => m.userId === user.id);
  const currentRoleNames = myMember?.roleName ? [myMember.roleName] : [];

  const mentionSuggestions: MentionSuggestion[] = activeMention
    ? buildMentionSuggestions({
        query: activeMention.query,
        members,
        roles,
        includeEveryone: effectivePermissions.mentionEveryone,
      })
    : [];

  function updateReplyMentionTrigger(text: string, caret: number) {
    const match = detectActiveMentionQuery(text, caret);
    setActiveMention(match);
    setMentionIndex(0);
  }

  function handleSelectReplyMention(suggestion: MentionSuggestion) {
    if (!activeMention) return;
    const { text: nextText, caretPos } = applyMentionSuggestion(
      replyText,
      activeMention,
      suggestion.handle
    );
    setReplyText(nextText);
    setActiveMention(null);
    setMentionIndex(0);
    requestAnimationFrame(() => {
      const el = replyTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(caretPos, caretPos);
      }
    });
  }

  function handleChangeViewMode(next: 'gallery' | 'list') {
    setViewMode(next);
    try {
      localStorage.setItem(FORUM_VIEW_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;

  const customReactionMap = useMemo(() => {
    const map = new Map<string, CustomReaction>();
    for (const r of customReactions) map.set(r.id, r);
    return map;
  }, [customReactions]);

  const availableCustomReactions = useMemo(
    () =>
      filterAccessibleCustomReactions(customReactions, {
        userGlobalRole: user.globalRole,
        memberServerIds: new Set([channel.serverId]),
        scope: 'server',
        activeServerId: channel.serverId,
      }),
    [customReactions, user.globalRole, channel.serverId]
  );

  // Decrypt starter previews for thread cards
  useEffect(() => {
    if (!roomKey) return;
    let cancelled = false;
    async function run() {
      const next: Record<string, string> = {};
      for (const t of threads) {
        if (!t.starterCiphertext || !t.starterIv) continue;
        try {
          next[t.id] = await decryptMessageText(t.starterCiphertext, t.starterIv, roomKey!.key);
        } catch {
          next[t.id] = '[Encrypted post]';
        }
      }
      if (!cancelled) setPreviewMap(next);
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [threads, roomKey]);

  // Decrypt posts in currently open thread
  useEffect(() => {
    if (!roomKey) return;
    let cancelled = false;
    async function run() {
      const next: Record<string, string> = {};
      for (const p of posts) {
        try {
          next[p.id] = await decryptMessageText(p.ciphertext, p.iv, roomKey!.key);
        } catch {
          next[p.id] = '[Unable to decrypt post]';
        }
      }
      if (!cancelled) setDecryptedPosts(next);
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [posts, roomKey]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const t of threads) {
      for (const tag of t.tags) set.add(tag);
    }
    return Array.from(set);
  }, [threads]);

  const filteredThreads = useMemo(
    () =>
      filterForumThreads(threads, {
        query: searchQuery,
        tag: activeTag,
        solvedFilter,
        decryptedPreviews: previewMap,
      }),
    [threads, activeTag, solvedFilter, searchQuery, previewMap]
  );

  async function uploadForumFileList(
    fileList: File[],
    target: 'new' | 'reply',
    opts?: { overrideUncompressed?: boolean; replaceIds?: string[] }
  ) {
    if (fileList.length === 0) return;
    const useUncompressed =
      opts?.overrideUncompressed !== undefined
        ? opts.overrideUncompressed
        : sendUncompressedRef.current;
    setError(null);
    const controller = new AbortController();
    if (target === 'new') {
      newUploadAbortRef.current?.abort();
      newUploadAbortRef.current = controller;
      setUploadingNewFiles(true);
    } else {
      replyUploadAbortRef.current?.abort();
      replyUploadAbortRef.current = controller;
      setUploadingReplyFiles(true);
    }

    try {
      const res = await uploadAttachments<{ attachments: AttachmentMeta[] }>(
        channel.id,
        fileList,
        token,
        {
          signal: controller.signal,
          sendUncompressed: useUncompressed,
          onProgress: (info) => {
            if (target === 'new') setNewUploadProgress(info);
            else setReplyUploadProgress(info);
          },
        }
      );
      const uploaded = res.attachments || [];
      uploaded.forEach((att, idx) => {
        if (fileList[idx]) {
          forumOriginalsRef.current.set(att.id, fileList[idx]);
        }
      });

      const replaceSet = opts?.replaceIds ? new Set(opts.replaceIds) : null;
      if (opts?.replaceIds) {
        for (const oldId of opts.replaceIds) {
          forumOriginalsRef.current.delete(oldId);
          void deleteStagedAttachment(oldId, token);
        }
      }

      if (target === 'new') {
        setNewAttachments((prev) => [
          ...(replaceSet ? prev.filter((item) => !replaceSet.has(item.id)) : prev),
          ...uploaded,
        ]);
      } else {
        setReplyAttachments((prev) => [
          ...(replaceSet ? prev.filter((item) => !replaceSet.has(item.id)) : prev),
          ...uploaded,
        ]);
      }
    } catch (err) {
      if (!(err instanceof UploadCancelledError)) {
        setError(err instanceof Error ? err.message : 'Attachment upload failed.');
      }
    } finally {
      if (target === 'new') {
        if (newUploadAbortRef.current === controller) newUploadAbortRef.current = null;
        setUploadingNewFiles(false);
        setNewUploadProgress(null);
        if (newFileInputRef.current) newFileInputRef.current.value = '';
        if (coverImageInputRef.current) coverImageInputRef.current.value = '';
      } else {
        if (replyUploadAbortRef.current === controller) replyUploadAbortRef.current = null;
        setUploadingReplyFiles(false);
        setReplyUploadProgress(null);
        if (replyFileInputRef.current) replyFileInputRef.current.value = '';
      }
    }
  }

  function handleToggleForumSendUncompressed(nextChecked: boolean, target: 'new' | 'reply') {
    setSendUncompressed(nextChecked);
    sendUncompressedRef.current = nextChecked;
    const list = target === 'new' ? newAttachments : replyAttachments;
    const busy = target === 'new' ? uploadingNewFiles : uploadingReplyFiles;
    if (list.length > 0 && !busy) {
      const filesToReupload: File[] = [];
      const idsToReplace: string[] = [];
      for (const att of list) {
        const orig = forumOriginalsRef.current.get(att.id);
        if (orig && Boolean(att.uncompressed) !== nextChecked) {
          filesToReupload.push(orig);
          idsToReplace.push(att.id);
        }
      }
      if (filesToReupload.length > 0) {
        void uploadForumFileList(filesToReupload, target, {
          overrideUncompressed: nextChecked,
          replaceIds: idsToReplace,
        });
      }
    }
  }

  function cancelForumUpload(target: 'new' | 'reply') {
    if (target === 'new') {
      newUploadAbortRef.current?.abort();
      newUploadAbortRef.current = null;
      setUploadingNewFiles(false);
      setNewUploadProgress(null);
    } else {
      replyUploadAbortRef.current?.abort();
      replyUploadAbortRef.current = null;
      setUploadingReplyFiles(false);
      setReplyUploadProgress(null);
    }
  }

  async function handleUploadFiles(
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'new' | 'reply'
  ) {
    const files = Array.from(e.target.files || []);
    await uploadForumFileList(files, target);
  }

  function handleForumDragEnter(e: React.DragEvent, allowed: boolean) {
    if (!allowed || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  }

  function handleForumDragOver(e: React.DragEvent, allowed: boolean) {
    if (!allowed || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }

  function handleForumDragLeave(e: React.DragEvent, allowed: boolean) {
    if (!allowed || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFiles(false);
    }
  }

  function handleForumDrop(e: React.DragEvent, target: 'new' | 'reply', allowed: boolean) {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
    if (!allowed) {
      setError('You do not have permission to upload attachments here.');
      return;
    }
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length === 0) return;
    if (target === 'new' && !showNewPostForm) {
      setShowNewPostForm(true);
    }
    void uploadForumFileList(dropped, target);
  }

  async function submitNewThread() {
    if (creatingThread || uploadingNewFiles) return;
    if (!roomKey) {
      setError('Server encryption key is still loading.');
      return;
    }
    const trimmedTitle = newTitle.trim();
    const trimmedBody = newBody.trim();
    if (trimmedTitle.length < 2) {
      setError('Thread title must be at least 2 characters.');
      return;
    }
    if (!trimmedBody && newAttachments.length === 0) {
      setError('Enter a post message or attach a file.');
      return;
    }

    setCreatingThread(true);
    setError(null);
    try {
      const plaintext = trimmedBody;
      const encrypted = await encryptMessageText(plaintext, roomKey.key);
      const parsedTags = newTagsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await apiRequest<{ thread: ForumThreadSummary }>(`/api/forums/${channel.id}/threads`, {
        method: 'POST',
        token,
        body: {
          title: trimmedTitle,
          tags: parsedTags,
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          algorithm: encrypted.algorithm,
          keyFingerprint: roomKey.fingerprint,
          attachmentIds: newAttachments.map((a) => a.id),
        },
      });

      const hadNewAttachments = newAttachments.length > 0;
      setNewTitle('');
      setNewTagsInput('');
      setNewBody('');
      setNewAttachments([]);
      setShowNewPostForm(false);
      if (hadNewAttachments) onMediaChanged?.();
      await onRefreshThreads();
      if (res.thread?.id) {
        onSelectThread(res.thread.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create forum thread.');
    } finally {
      setCreatingThread(false);
    }
  }

  async function handleCreateThread(e: React.FormEvent) {
    e.preventDefault();
    await submitNewThread();
  }

  async function submitReply() {
    if (sendingReply || uploadingReplyFiles || !activeThread || !roomKey) return;
    const trimmed = replyText.trim();
    if (!trimmed && replyAttachments.length === 0) return;

    setSendingReply(true);
    setError(null);
    try {
      const plaintext = trimmed;
      const encrypted = await encryptMessageText(plaintext, roomKey.key);
      await apiRequest(`/api/forum-threads/${activeThread.id}/posts`, {
        method: 'POST',
        token,
        body: {
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          algorithm: encrypted.algorithm,
          keyFingerprint: roomKey.fingerprint,
          attachmentIds: replyAttachments.map((a) => a.id),
        },
      });
      const hadReplyAttachments = replyAttachments.length > 0;
      setReplyText('');
      setReplyAttachments([]);
      if (hadReplyAttachments) onMediaChanged?.();
      await onRefreshPosts();
      await onRefreshThreads();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post reply.');
    } finally {
      setSendingReply(false);
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    await submitReply();
  }

  async function handleToggleThreadFlag(flag: 'pinned' | 'locked' | 'solved') {
    if (!activeThread) return;
    setError(null);
    try {
      await apiRequest(`/api/forum-threads/${activeThread.id}`, {
        method: 'PATCH',
        token,
        body: { [flag]: !activeThread[flag] },
      });
      await onRefreshThreads();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update thread.');
    }
  }

  async function handleDeleteThread() {
    if (!activeThread) return;
    setError(null);
    try {
      await apiRequest(`/api/forum-threads/${activeThread.id}`, {
        method: 'DELETE',
        token,
      });
      onSelectThread(null);
      await onRefreshThreads();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete thread.');
    }
  }

  async function handleDeletePost(postId: string) {
    setError(null);
    try {
      await apiRequest(`/api/forum-posts/${postId}`, {
        method: 'DELETE',
        token,
      });
      await onRefreshPosts();
      await onRefreshThreads();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete reply.');
    }
  }

  async function handleToggleReaction(postId: string, emoji: string) {
    setPickerPostId(null);
    try {
      await apiRequest(`/api/forum-posts/${postId}/reactions`, {
        method: 'POST',
        token,
        body: { emoji },
      });
      await onRefreshPosts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reaction failed.');
    }
  }

  const canCreateThread =
    effectivePermissions.createForumThreads && effectivePermissions.sendMessages && !isTimedOut;
  const canLockThread = effectivePermissions.manageChannels || effectivePermissions.deleteMessages;
  const canBypassLock = effectivePermissions.manageChannels;

  // ============================================================================
  // THREAD DETAIL VIEW
  // ============================================================================
  if (activeThread) {
    const canDeleteThread =
      activeThread.authorId === user.id ||
      effectivePermissions.deleteMessages ||
      effectivePermissions.manageChannels ||
      user.globalRole === 'admin';
    const replyDisabled =
      !effectivePermissions.sendMessages ||
      isTimedOut ||
      (activeThread.locked && !canBypassLock);

    const canDropOnReply = !replyDisabled && effectivePermissions.uploadAttachments;

    return (
      <div
        className="relative flex-1 flex flex-col min-w-0 bg-[var(--rn-bg-main)] overflow-hidden"
        onDragEnter={(e) => handleForumDragEnter(e, canDropOnReply)}
        onDragOver={(e) => handleForumDragOver(e, canDropOnReply)}
        onDragLeave={(e) => handleForumDragLeave(e, canDropOnReply)}
        onDrop={(e) => handleForumDrop(e, 'reply', canDropOnReply)}
      >
        {isDraggingFiles && canDropOnReply && (
          <div
            data-testid="forum-file-drop-overlay"
            className="pointer-events-none absolute inset-3 z-30 rounded-2xl border-2 border-dashed border-[var(--rn-accent)] bg-[var(--rn-bg-main)]/90 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-center p-6"
          >
            <div className="w-12 h-12 rounded-xl bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] flex items-center justify-center">
              <Upload className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-[var(--rn-text-primary)]">
              Drop files to attach to your forum reply
            </p>
            <p className="text-xs text-[var(--rn-text-muted)]">
              Images, videos, audio, and archives stream directly to your TrueNAS dataset.
            </p>
          </div>
        )}
        {/* Thread sub-header */}
        <div className="px-4 sm:px-6 py-3 border-b border-[var(--rn-border)] bg-[var(--rn-bg-sidebar)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onSelectThread(null)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Posts</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {activeThread.solved && (
                  <span
                    data-testid="thread-solved-badge"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#16A34A]/15 text-[#16A34A] text-[11px] font-semibold"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    Solved
                  </span>
                )}
                {activeThread.pinned && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--rn-accent)]">
                    <Pin className="w-3 h-3" />
                    Pinned
                  </span>
                )}
                {activeThread.locked && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F59E0B]">
                    <Lock className="w-3 h-3" />
                    Locked
                  </span>
                )}
                <h2 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                  {activeThread.title}
                </h2>
              </div>
              {activeThread.tags.length > 0 && (
                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                  {activeThread.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded bg-[var(--rn-bg-elevated)] text-[10px] font-medium text-[var(--rn-text-secondary)]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canDeleteThread && (
              <button
                type="button"
                onClick={() => handleToggleThreadFlag('solved')}
                data-testid="toggle-thread-solved"
                aria-pressed={activeThread.solved}
                aria-label={activeThread.solved ? 'Mark thread as unsolved' : 'Mark thread as solved'}
                title={activeThread.solved ? 'Reopen as unsolved' : 'Mark thread as solved'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                  activeThread.solved
                    ? 'border-[#16A34A]/50 bg-[#16A34A]/15 text-[#16A34A]'
                    : 'border-[var(--rn-border)] text-[var(--rn-text-muted)] hover:text-[#16A34A] hover:border-[#16A34A]/40'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{activeThread.solved ? 'Solved' : 'Mark Solved'}</span>
              </button>
            )}
            {effectivePermissions.pinMessages && (
              <button
                type="button"
                onClick={() => handleToggleThreadFlag('pinned')}
                aria-label={activeThread.pinned ? 'Unpin thread' : 'Pin thread'}
                title={activeThread.pinned ? 'Unpin thread' : 'Pin thread'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                  activeThread.pinned
                    ? 'border-[var(--rn-accent)]/50 bg-[var(--rn-accent)]/10 text-[var(--rn-accent)]'
                    : 'border-[var(--rn-border)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
                <span>{activeThread.pinned ? 'Unpin' : 'Pin'}</span>
              </button>
            )}
            {canLockThread && (
              <button
                type="button"
                onClick={() => handleToggleThreadFlag('locked')}
                aria-label={activeThread.locked ? 'Unlock thread' : 'Lock thread'}
                title={activeThread.locked ? 'Unlock thread' : 'Lock thread'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                  activeThread.locked
                    ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                    : 'border-[var(--rn-border)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                }`}
              >
                {activeThread.locked ? (
                  <LockOpen className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>{activeThread.locked ? 'Unlock' : 'Lock'}</span>
              </button>
            )}
            {canDeleteThread && (
              <button
                type="button"
                onClick={handleDeleteThread}
                aria-label="Delete thread"
                title="Delete thread"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DC2626]/30 text-xs font-medium text-[#EF4444] hover:bg-[#DC2626]/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            )}
          </div>
        </div>

        {/* Thread posts list */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5] flex items-center justify-between"
            >
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {posts.map((post) => {
            const plaintext = decryptedPosts[post.id] ?? 'Decrypting...';
            const visibleText = resolveVisibleMessageText(plaintext, post.attachments.length);
            const inspecting = inspectedPostId === post.id;
            const canDeletePost =
              !post.isStarter &&
              (post.authorId === user.id ||
                effectivePermissions.deleteMessages ||
                user.globalRole === 'admin');

            return (
              <article
                key={post.id}
                className={`group p-4 rounded-xl border ${
                  post.isStarter
                    ? 'bg-[var(--rn-bg-surface)] border-[var(--rn-accent)]/35'
                    : 'bg-[var(--rn-bg-surface)]/60 border-[var(--rn-border)]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenUserProfile?.(post.authorId)}
                    aria-label={`View profile of ${post.authorDisplayName}`}
                    className="rounded-full shrink-0 hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--rn-accent)]"
                  >
                    <CustomIconImg
                      iconId={post.authorIconId}
                      token={token}
                      fallbackText={post.authorDisplayName.slice(0, 2).toUpperCase()}
                      fallbackBg={post.authorAvatarColor}
                      alt={post.authorDisplayName}
                      className="w-9 h-9 rounded-full text-xs"
                    />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onOpenUserProfile?.(post.authorId)}
                          className="text-sm font-semibold text-[var(--rn-text-primary)] hover:underline text-left"
                        >
                          {post.authorDisplayName}
                        </button>
                        {post.authorRoleName && (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-medium"
                            style={{ color: post.authorRoleColor || 'var(--rn-text-muted)' }}
                          >
                            <RoleIconInline
                              iconId={post.authorRoleIconId}
                              token={token}
                              roleName={post.authorRoleName}
                            />
                            <span>{post.authorRoleName}</span>
                          </span>
                        )}
                        {post.isStarter && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-[var(--rn-accent)]/15 text-[var(--rn-accent)]">
                            OP
                          </span>
                        )}
                        <span className="text-[11px] text-[var(--rn-text-muted)] font-mono tabular-nums">
                          {formatDateTime(post.createdAt)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                        {effectivePermissions.addReactions && !isTimedOut && (
                          <button
                            type="button"
                            onClick={() => setPickerPostId(pickerPostId === post.id ? null : post.id)}
                            aria-label={`Add reaction to post by ${post.authorDisplayName}`}
                            className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                          >
                            <SmilePlus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setInspectedPostId(inspecting ? null : post.id)}
                          aria-label={`Inspect encryption for post ${post.id}`}
                          title="Verify AES-256-GCM ciphertext stored on NAS"
                          className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canDeletePost && (
                          <button
                            type="button"
                            onClick={() => handleDeletePost(post.id)}
                            aria-label={`Delete reply by ${post.authorDisplayName}`}
                            className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[#EF4444] hover:bg-[#DC2626]/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {visibleText.length > 0 && (
                      <div className="mt-2">
                        <MessageMarkdown
                          text={visibleText}
                          currentUsername={user.username}
                          currentRoleNames={currentRoleNames}
                          roles={roles}
                        />
                      </div>
                    )}

                    {inspecting && (
                      <div className="mt-2.5 p-2.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-[11px] font-mono text-[var(--rn-text-muted)] space-y-1">
                        <div className="text-[#16A34A] font-sans font-medium">
                          Encrypted at rest ({post.algorithm} · Key {post.keyFingerprint.slice(0, 8)})
                        </div>
                        <div className="truncate">IV: {post.iv}</div>
                        <div className="truncate">Ciphertext: {post.ciphertext}</div>
                      </div>
                    )}

                    {/* Attachments (with clickable lightbox previews, inline audio, and compressed downloads) */}
                    {post.attachments.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-3">
                        {post.attachments.map((att) => (
                          <ForumPostAttachmentItem
                            key={att.id}
                            att={att}
                            token={token}
                            onOpenLightbox={onOpenLightbox}
                          />
                        ))}
                      </div>
                    )}

                    {/* Reaction picker */}
                    {pickerPostId === post.id && (
                      <div className="mt-2 p-2.5 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] shadow-lg space-y-2 max-w-md">
                        <div className="flex items-center flex-wrap gap-1">
                          {QUICK_EMOJIS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleToggleReaction(post.id, emoji)}
                              className="w-7 h-7 rounded-md hover:bg-[var(--rn-hover)] text-sm flex items-center justify-center"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                        {availableCustomReactions.length > 0 && (
                          <div className="pt-1.5 border-t border-[var(--rn-border)] flex items-center flex-wrap gap-1.5">
                            {availableCustomReactions.map((cr) => (
                              <button
                                key={cr.id}
                                type="button"
                                onClick={() => handleToggleReaction(post.id, `custom:${cr.id}`)}
                                title={`:${cr.name}: (${cr.mediaKind})`}
                                aria-label={`React with custom ${cr.name}`}
                                className="p-1 rounded-md hover:bg-[var(--rn-hover)] border border-transparent hover:border-[var(--rn-border)]"
                              >
                                <CustomReactionMedia reaction={cr} token={token} sizeClass="w-6 h-6" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Reactions */}
                    {post.reactions.length > 0 && (
                      <div className="mt-2.5 flex items-center flex-wrap gap-1.5">
                        {post.reactions.map((r) => {
                          const reactedByMe = r.userIds.includes(user.id);
                          const customId = r.emoji.startsWith('custom:') ? r.emoji.slice(7) : null;
                          const customObj = customId ? customReactionMap.get(customId) : undefined;
                          return (
                            <button
                              key={r.emoji}
                              type="button"
                              onClick={() => handleToggleReaction(post.id, r.emoji)}
                              title={`Reacted by ${r.usernames.join(', ')}`}
                              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs transition-colors ${
                                reactedByMe
                                  ? 'bg-[var(--rn-accent)]/15 border-[var(--rn-accent)]/50 text-[var(--rn-text-primary)]'
                                  : 'bg-[var(--rn-bg-main)] border-[var(--rn-border)] text-[var(--rn-text-secondary)] hover:border-[var(--rn-accent)]/40'
                              }`}
                            >
                              {customObj ? (
                                <CustomReactionMedia
                                  reaction={customObj}
                                  token={token}
                                  sizeClass="w-5 h-5"
                                />
                              ) : (
                                <span>{customId ? '✨' : r.emoji}</span>
                              )}
                              <span className="font-mono text-[11px] tabular-nums">{r.count}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Staged reply attachments */}
        {replyUploadProgress && (
          <UploadProgressBar
            progress={replyUploadProgress}
            onCancel={() => cancelForumUpload('reply')}
            className="mx-4 sm:mx-6 mb-2"
          />
        )}

        {replyAttachments.length > 0 && (
          <div className="mx-4 sm:mx-6 mb-2 p-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex flex-wrap gap-2">
            {replyAttachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-xs"
              >
                {att.mimeType.startsWith('image/') ? (
                  <ForumCoverImage
                    attachmentId={att.id}
                    token={token}
                    alt={att.originalName}
                    className="w-7 h-7 rounded object-contain bg-[var(--rn-bg-rail)] shrink-0"
                  />
                ) : (
                  <FileArchive className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                )}
                <span className="max-w-[160px] truncate text-[var(--rn-text-primary)]">
                  {att.originalName}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setReplyAttachments((prev) => prev.filter((item) => item.id !== att.id))
                  }
                  aria-label={`Remove attachment ${att.originalName}`}
                >
                  <X className="w-3 h-3 text-[var(--rn-text-muted)]" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Reply Composer with @mention autocomplete & clipboard paste */}
        <form onSubmit={handleSendReply} className="px-4 sm:px-6 pb-4 pt-1 shrink-0 relative">
          {activeMention && mentionSuggestions.length > 0 && (
            <MentionAutocomplete
              suggestions={mentionSuggestions}
              activeIndex={Math.min(mentionIndex, mentionSuggestions.length - 1)}
              token={token}
              query={activeMention.query}
              onSelect={handleSelectReplyMention}
              onHoverIndex={setMentionIndex}
            />
          )}
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] focus-within:border-[var(--rn-accent)]">
            <input
              ref={replyFileInputRef}
              type="file"
              multiple
              onChange={(e) => void handleUploadFiles(e, 'reply')}
              aria-label="Attach files to forum reply"
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingReplyFiles || replyDisabled || !effectivePermissions.uploadAttachments}
              onClick={() => replyFileInputRef.current?.click()}
              title="Attach compressed files to reply"
              aria-label="Attach files to reply"
              className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] disabled:opacity-40 shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <textarea
              ref={replyTextareaRef}
              rows={Math.min(5, Math.max(1, replyText.split('\n').length))}
              value={replyText}
              onChange={(e) => {
                const nextVal = e.target.value;
                setReplyText(nextVal);
                updateReplyMentionTrigger(nextVal, e.target.selectionStart ?? nextVal.length);
              }}
              onClick={(e) => {
                updateReplyMentionTrigger(
                  e.currentTarget.value,
                  e.currentTarget.selectionStart ?? e.currentTarget.value.length
                );
              }}
              onPaste={(e) => {
                if (replyDisabled || !effectivePermissions.uploadAttachments) return;
                const pasted = extractClipboardFiles(e.clipboardData?.items, e.clipboardData?.files);
                if (pasted.length > 0) {
                  if (!e.clipboardData.getData('text/plain')) e.preventDefault();
                  void uploadForumFileList(pasted, 'reply');
                }
              }}
              onBlur={() => {
                setTimeout(() => setActiveMention(null), 120);
              }}
              onKeyDown={(e) => {
                const hasMenu = Boolean(activeMention && mentionSuggestions.length > 0);
                const action = classifyComposerKeyAction({
                  key: e.key,
                  code: e.code,
                  shiftKey: e.shiftKey,
                  ctrlKey: e.ctrlKey,
                  altKey: e.altKey,
                  metaKey: e.metaKey,
                  isComposing: e.nativeEvent.isComposing,
                  hasMentionMenu: hasMenu,
                });
                if (action === 'mention_next') {
                  e.preventDefault();
                  setMentionIndex((prev) => (prev + 1) % mentionSuggestions.length);
                  return;
                }
                if (action === 'mention_prev') {
                  e.preventDefault();
                  setMentionIndex(
                    (prev) => (prev - 1 + mentionSuggestions.length) % mentionSuggestions.length
                  );
                  return;
                }
                if (action === 'mention_select') {
                  e.preventDefault();
                  const chosen =
                    mentionSuggestions[Math.min(mentionIndex, mentionSuggestions.length - 1)];
                  if (chosen) handleSelectReplyMention(chosen);
                  return;
                }
                if (action === 'mention_close') {
                  e.preventDefault();
                  setActiveMention(null);
                  return;
                }
                if (action === 'submit') {
                  e.preventDefault();
                  if (!replyDisabled) {
                    void submitReply();
                  }
                }
              }}
              disabled={replyDisabled}
              placeholder={
                activeThread.locked && !canBypassLock
                  ? 'This thread is locked'
                  : isTimedOut
                    ? 'You are temporarily timed out in this server'
                    : uploadingReplyFiles
                      ? 'Streaming & compressing attachments to NAS...'
                      : 'Write an encrypted reply (Type @ for people, roles, or everyone)...'
              }
              aria-label="Forum thread reply input"
              aria-autocomplete="list"
              aria-expanded={Boolean(activeMention && mentionSuggestions.length > 0)}
              className="flex-1 bg-transparent text-sm text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none min-w-0 resize-none leading-5 py-1 max-h-36 overflow-y-auto"
            />
            <button
              type="submit"
              disabled={
                sendingReply ||
                uploadingReplyFiles ||
                replyDisabled ||
                (!replyText.trim() && replyAttachments.length === 0)
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-40 text-xs font-medium text-white shrink-0 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Reply</span>
            </button>
          </div>
          {!replyDisabled && effectivePermissions.uploadAttachments && (
            <div className="mt-1.5 px-1 flex items-center justify-between gap-2 text-[11px] text-[var(--rn-text-muted)]">
              <label
                className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-[var(--rn-text-secondary)]"
                title="Skip lossy WebP conversion to preserve lossless PNGs and pixel art"
              >
                <input
                  type="checkbox"
                  checked={sendUncompressed}
                  disabled={uploadingReplyFiles}
                  onChange={(e) => handleToggleForumSendUncompressed(e.target.checked, 'reply')}
                  data-testid="forum-reply-send-uncompressed"
                  className="rounded border-[var(--rn-border)] accent-[var(--rn-accent)]"
                />
                <span>Send uncompressed</span>
              </label>
            </div>
          )}
        </form>
      </div>
    );
  }

  // ============================================================================
  // FORUM BOARD VIEW (THREAD LIST + NEW POST)
  // ============================================================================
  const canDropOnBoard = canCreateThread && effectivePermissions.uploadAttachments;

  return (
    <div
      className="relative flex-1 flex flex-col min-w-0 bg-[var(--rn-bg-main)] overflow-hidden"
      onDragEnter={(e) => handleForumDragEnter(e, canDropOnBoard)}
      onDragOver={(e) => handleForumDragOver(e, canDropOnBoard)}
      onDragLeave={(e) => handleForumDragLeave(e, canDropOnBoard)}
      onDrop={(e) => handleForumDrop(e, 'new', canDropOnBoard)}
    >
      {isDraggingFiles && canDropOnBoard && (
        <div
          data-testid="forum-file-drop-overlay"
          className="pointer-events-none absolute inset-3 z-30 rounded-2xl border-2 border-dashed border-[var(--rn-accent)] bg-[var(--rn-bg-main)]/90 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-center p-6"
        >
          <div className="w-12 h-12 rounded-xl bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] flex items-center justify-center">
            <Upload className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-[var(--rn-text-primary)]">
            {showNewPostForm
              ? 'Drop files to attach to your new forum post'
              : 'Drop files to start a new forum post'}
          </p>
          <p className="text-xs text-[var(--rn-text-muted)]">
            Images, videos, audio, and archives stream directly to your TrueNAS dataset.
          </p>
        </div>
      )}
      {/* Toolbar: Search + New Post */}
      <div className="px-4 sm:px-6 py-4 border-b border-[var(--rn-border)] bg-[var(--rn-bg-sidebar)] space-y-3 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[var(--rn-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search posts in ${channel.name}...`}
              aria-label="Search forum threads"
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
          </div>

          {/* Discord Forum View Switcher: Gallery (Big Picture) vs List */}
          <div
            role="group"
            aria-label="Forum layout style"
            className="inline-flex items-center p-0.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] shrink-0"
          >
            <button
              type="button"
              onClick={() => handleChangeViewMode('gallery')}
              aria-label="Gallery view"
              aria-pressed={viewMode === 'gallery'}
              title="Gallery view (big picture cards)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'gallery'
                  ? 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]'
                  : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Gallery</span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeViewMode('list')}
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              title="List view (compact rows)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'list'
                  ? 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]'
                  : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">List</span>
            </button>
          </div>

          <button
            type="button"
            disabled={!canCreateThread}
            onClick={() => {
              setShowNewPostForm((v) => !v);
              setError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Post</span>
          </button>
        </div>

        {/* Solved Status & Tag filter bar */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div
            role="group"
            aria-label="Filter threads by solved status"
            className="inline-flex items-center p-0.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] shrink-0"
          >
            {(['all', 'unsolved', 'solved'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setSolvedFilter(status)}
                aria-pressed={solvedFilter === status}
                data-testid={`forum-filter-${status}`}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors capitalize ${
                  solvedFilter === status
                    ? status === 'solved'
                      ? 'bg-[#16A34A]/20 text-[#16A34A]'
                      : 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]'
                    : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                }`}
              >
                {status === 'all' ? `All (${threads.length})` : status}
              </button>
            ))}
          </div>

          {allTags.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <Tag className="w-3.5 h-3.5 text-[var(--rn-text-muted)] mr-0.5" />
              <button
                type="button"
                onClick={() => setActiveTag(null)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  activeTag === null
                    ? 'bg-[var(--rn-accent)] text-white'
                    : 'bg-[var(--rn-bg-surface)] text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
                }`}
              >
                All Tags
              </button>
              {allTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    activeTag === tag
                      ? 'bg-[var(--rn-accent)] text-white'
                      : 'bg-[var(--rn-bg-surface)] text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Board Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5] flex items-center justify-between"
          >
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Inline New Thread Form */}
        {showNewPostForm && (
          <form
            onSubmit={handleCreateThread}
            className="p-5 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-accent)]/45 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                Create Encrypted Forum Post
              </h3>
              <button
                type="button"
                onClick={() => setShowNewPostForm(false)}
                aria-label="Close new post form"
                className="p-1 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="forum-thread-title"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                >
                  Post title
                </label>
                <input
                  id="forum-thread-title"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. ZFS snapshot replication schedule best practices"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="forum-thread-tags"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                >
                  Tags (comma-separated)
                </label>
                <input
                  id="forum-thread-tags"
                  type="text"
                  value={newTagsInput}
                  onChange={(e) => setNewTagsInput(e.target.value)}
                  placeholder="ZFS, Guide, Help"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="forum-thread-body"
                className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
              >
                Opening post (AES-256-GCM encrypted)
              </label>
              <textarea
                id="forum-thread-body"
                rows={Math.min(8, Math.max(4, newBody.split('\n').length))}
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                onKeyDown={(e) => {
                  const action = classifyComposerKeyAction({
                    key: e.key,
                    code: e.code,
                    shiftKey: e.shiftKey,
                    ctrlKey: e.ctrlKey,
                    altKey: e.altKey,
                    metaKey: e.metaKey,
                    isComposing: e.nativeEvent.isComposing,
                  });
                  if (action === 'submit') {
                    e.preventDefault();
                    void submitNewThread();
                  }
                }}
                onPaste={(e) => {
                  if (!effectivePermissions.uploadAttachments) return;
                  const pasted = extractClipboardFiles(e.clipboardData?.items, e.clipboardData?.files);
                  if (pasted.length > 0) {
                    if (!e.clipboardData.getData('text/plain')) e.preventDefault();
                    void uploadForumFileList(pasted, 'new');
                  }
                }}
                placeholder="Write your guide, question, or discussion topic... (Enter to post, Shift+Enter for new line, Ctrl+V to paste screenshots)"
                className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)] resize-y"
              />
            </div>

            {newUploadProgress && (
              <UploadProgressBar
                progress={newUploadProgress}
                onCancel={() => cancelForumUpload('new')}
              />
            )}

            {newAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2.5">
                {newAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-xs"
                  >
                    {att.mimeType.startsWith('image/') ? (
                      <ForumCoverImage
                        attachmentId={att.id}
                        token={token}
                        alt={att.originalName}
                        className="w-8 h-8 rounded object-contain bg-[var(--rn-bg-rail)] shrink-0"
                      />
                    ) : (
                      <FileArchive className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                    )}
                    <span className="truncate max-w-[160px] text-[var(--rn-text-primary)]">
                      {att.originalName}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setNewAttachments((prev) => prev.filter((item) => item.id !== att.id))
                      }
                      aria-label={`Remove ${att.originalName}`}
                    >
                      <X className="w-3 h-3 text-[var(--rn-text-muted)]" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <input
                  ref={coverImageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleUploadFiles(e, 'new')}
                  aria-label="Upload cover picture for forum post"
                  className="hidden"
                />
                <input
                  ref={newFileInputRef}
                  type="file"
                  multiple
                  onChange={(e) => void handleUploadFiles(e, 'new')}
                  aria-label="Attach files to new forum post"
                  className="hidden"
                />
                {effectivePermissions.uploadAttachments && (
                  <>
                    <button
                      type="button"
                      disabled={uploadingNewFiles}
                      onClick={() => coverImageInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] text-xs font-medium text-[var(--rn-text-primary)] hover:opacity-90"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                      <span>{uploadingNewFiles ? 'Uploading...' : 'Add Cover Image'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={uploadingNewFiles}
                      onClick={() => newFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] text-xs font-medium text-[var(--rn-text-primary)] hover:opacity-90"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      <span>Attach Files</span>
                    </button>
                    <label
                      className="inline-flex items-center gap-1.5 text-xs text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] cursor-pointer select-none ml-1"
                      title="Skip lossy WebP conversion to preserve lossless PNGs and pixel art"
                    >
                      <input
                        type="checkbox"
                        checked={sendUncompressed}
                        disabled={uploadingNewFiles}
                        onChange={(e) => handleToggleForumSendUncompressed(e.target.checked, 'new')}
                        data-testid="forum-new-send-uncompressed"
                        className="rounded border-[var(--rn-border)] accent-[var(--rn-accent)]"
                      />
                      <span>Send uncompressed</span>
                    </label>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewPostForm(false)}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingThread || uploadingNewFiles}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-50 text-xs font-medium text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{creatingThread ? 'Posting...' : 'Publish Thread'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Thread Cards: Gallery View (Big Picture) vs List View */}
        {filteredThreads.length === 0 ? (
          <div className="py-16 text-center">
            <MessageSquare className="w-8 h-8 text-[var(--rn-text-muted)] mx-auto mb-3 opacity-60" />
            <p className="text-sm font-medium text-[var(--rn-text-primary)]">
              {threads.length === 0 ? `No threads in ${channel.name} yet` : 'No matching threads'}
            </p>
            <p className="text-xs text-[var(--rn-text-muted)] mt-1">
              {threads.length === 0
                ? 'Start a new encrypted forum thread to organize guides, issues, or discussions.'
                : 'Try clearing your search or tag filter.'}
            </p>
          </div>
        ) : viewMode === 'gallery' ? (
          <div
            data-testid="forum-gallery-grid"
            className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
          >
            {filteredThreads.map((t) => {
              const preview = previewMap[t.id] || '';
              return (
                <article
                  key={t.id}
                  className="group flex flex-col text-left rounded-xl overflow-hidden bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] hover:border-[var(--rn-accent)]/70 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onSelectThread(t.id)}
                    className="flex flex-col flex-1 text-left focus:outline-none"
                  >
                    {/* Big Cover Picture (Uncropped contain inside definite box) */}
                    {t.coverAttachmentId ? (
                      <div className="relative h-52 w-full bg-[var(--rn-bg-rail)] border-b border-[var(--rn-border)] flex items-center justify-center p-1.5">
                        <ForumCoverImage
                          attachmentId={t.coverAttachmentId}
                          token={token}
                          alt={t.title}
                          className="max-w-full max-h-full w-auto h-auto object-contain"
                        />
                        {(t.solved || t.pinned || t.locked) && (
                          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                            {t.solved && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#16A34A]/90 backdrop-blur-sm text-[11px] font-semibold text-white">
                                <CheckCircle2 className="w-3 h-3" />
                                Solved
                              </span>
                            )}
                            {t.pinned && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-[11px] font-medium text-white">
                                <Pin className="w-3 h-3 text-[var(--rn-accent)]" />
                                Pinned
                              </span>
                            )}
                            {t.locked && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-[11px] font-medium text-[#F59E0B]">
                                <Lock className="w-3 h-3" />
                                Locked
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="px-4 pt-4 pb-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          {t.solved && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#16A34A]/15 text-[11px] font-semibold text-[#16A34A]">
                              <CheckCircle2 className="w-3 h-3" />
                              Solved
                            </span>
                          )}
                          {t.pinned && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--rn-accent)]">
                              <Pin className="w-3 h-3" />
                              Pinned
                            </span>
                          )}
                          {t.locked && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F59E0B]">
                              <Lock className="w-3 h-3" />
                              Locked
                            </span>
                          )}
                          {!t.solved && !t.pinned && !t.locked && (
                            <span className="text-[10px] font-mono uppercase tracking-wide text-[var(--rn-text-muted)]">
                              Encrypted Post
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Card Body */}
                    <div className="p-4 pb-3 flex-1 flex flex-col">
                      <h3 className="text-sm font-semibold text-[var(--rn-text-primary)] line-clamp-2 leading-snug group-hover:text-[var(--rn-accent)] transition-colors">
                        {t.title}
                      </h3>

                      {t.tags.length > 0 && (
                        <div className="mt-2 flex items-center gap-1 flex-wrap">
                          {t.tags.map((tag) => (
                            <span
                              key={tag}
                              className="px-1.5 py-0.5 rounded bg-[var(--rn-bg-elevated)] text-[10px] font-medium text-[var(--rn-text-secondary)]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {preview && (
                        <p
                          className={`mt-2 text-xs text-[var(--rn-text-secondary)] leading-relaxed ${
                            t.coverAttachmentId ? 'line-clamp-2' : 'line-clamp-4'
                          }`}
                        >
                          {preview}
                        </p>
                      )}
                    </div>
                  </button>

                  {/* Card Footer */}
                  <div className="px-4 py-3 flex items-center justify-between gap-2 border-t border-[var(--rn-border)]/70 text-[11px] text-[var(--rn-text-muted)]">
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile?.(t.authorId)}
                      aria-label={`View profile of ${t.authorDisplayName}`}
                      className="inline-flex items-center gap-1.5 min-w-0 hover:underline text-left"
                    >
                      <CustomIconImg
                        iconId={t.authorIconId}
                        token={token}
                        fallbackText={t.authorDisplayName.slice(0, 2).toUpperCase()}
                        fallbackBg={t.authorAvatarColor}
                        alt={t.authorDisplayName}
                        className="w-5 h-5 rounded-full text-[9px]"
                      />
                      <span className="font-medium text-[var(--rn-text-secondary)] truncate">
                        {t.authorDisplayName}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectThread(t.id)}
                      className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums hover:text-[var(--rn-text-primary)]"
                    >
                      {t.reactionCount > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Heart className="w-3 h-3" />
                          <span>{t.reactionCount}</span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="w-3 h-3" />
                        <span>{t.replyCount}</span>
                      </span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div data-testid="forum-list-stack" className="space-y-2.5">
            {filteredThreads.map((t) => {
              const preview = previewMap[t.id] || '';
              return (
                <article
                  key={t.id}
                  className="w-full text-left p-4 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] hover:border-[var(--rn-accent)]/60 transition-colors"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onSelectThread(t.id)}
                        className="w-full text-left focus:outline-none"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          {t.solved && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#16A34A]/15 text-[11px] font-semibold text-[#16A34A]">
                              <CheckCircle2 className="w-3 h-3" />
                              Solved
                            </span>
                          )}
                          {t.pinned && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--rn-accent)]">
                              <Pin className="w-3 h-3" />
                              Pinned
                            </span>
                          )}
                          {t.locked && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F59E0B]">
                              <Lock className="w-3 h-3" />
                              Locked
                            </span>
                          )}
                          <h3 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                            {t.title}
                          </h3>
                        </div>

                        {preview && (
                          <p className="mt-1.5 text-xs text-[var(--rn-text-secondary)] line-clamp-2 leading-relaxed">
                            {preview}
                          </p>
                        )}
                      </button>

                      <div className="mt-3 flex items-center gap-3 flex-wrap text-[11px] text-[var(--rn-text-muted)]">
                        <button
                          type="button"
                          onClick={() => onOpenUserProfile?.(t.authorId)}
                          aria-label={`View profile of ${t.authorDisplayName}`}
                          className="inline-flex items-center gap-1.5 hover:underline"
                        >
                          <CustomIconImg
                            iconId={t.authorIconId}
                            token={token}
                            fallbackText={t.authorDisplayName.slice(0, 2).toUpperCase()}
                            fallbackBg={t.authorAvatarColor}
                            alt={t.authorDisplayName}
                            className="w-4 h-4 rounded-full text-[8px]"
                          />
                          <span className="font-medium text-[var(--rn-text-secondary)]">
                            {t.authorDisplayName}
                          </span>
                        </button>
                        <span className="font-mono tabular-nums">
                          {formatDateTime(t.lastActivityAt)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <MessageSquare className="w-3 h-3" />
                          <span>{t.replyCount}</span>
                        </span>
                        {t.tags.length > 0 && (
                          <div className="flex items-center gap-1 flex-wrap">
                            {t.tags.map((tag) => (
                              <span
                                key={tag}
                                className="px-1.5 py-0.5 rounded bg-[var(--rn-bg-elevated)] text-[10px] font-medium text-[var(--rn-text-secondary)]"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {t.coverAttachmentId ? (
                      <button
                        type="button"
                        onClick={() => onSelectThread(t.id)}
                        aria-label={`Open thread ${t.title}`}
                        className="w-20 h-20 rounded-lg bg-[var(--rn-bg-rail)] border border-[var(--rn-border)] flex items-center justify-center p-0.5 shrink-0"
                      >
                        <ForumCoverImage
                          attachmentId={t.coverAttachmentId}
                          token={token}
                          alt={t.title}
                          className="max-w-full max-h-full w-auto h-auto object-contain"
                        />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectThread(t.id)}
                        aria-label={`Open thread ${t.title}`}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-xs font-mono tabular-nums text-[var(--rn-text-secondary)] shrink-0"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[var(--rn-text-muted)]" />
                        <span>{t.replyCount}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
