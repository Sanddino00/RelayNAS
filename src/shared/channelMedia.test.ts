import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChannelMediaItem } from './types';
import {
  classifyChannelMediaTab,
  filterChannelMediaItems,
  summarizeChannelMedia,
} from './channelMedia';

const SAMPLE_ITEMS: ChannelMediaItem[] = [
  {
    id: 'att_1',
    originalName: 'rack-photo.png',
    mimeType: 'image/png',
    originalSize: 200000,
    compressedSize: 180000,
    uploaderId: 'u1',
    uploaderUsername: 'alex',
    uploaderDisplayName: 'Alex Ops',
    uploaderAvatarColor: '#0095D5',
    uploaderIconId: null,
    createdAt: 1700000003000,
    threadId: null,
    threadTitle: null,
  },
  {
    id: 'att_2',
    originalName: 'zfs-demo.mp4',
    mimeType: 'video/mp4',
    originalSize: 1500000,
    compressedSize: 1450000,
    uploaderId: 'u2',
    uploaderUsername: 'elena',
    uploaderDisplayName: 'Elena Vance',
    uploaderAvatarColor: '#10B981',
    uploaderIconId: null,
    createdAt: 1700000002000,
    threadId: 'th_1',
    threadTitle: 'ZFS Pool Benchmarks',
  },
  {
    id: 'att_3',
    originalName: 'docker-compose.yml',
    mimeType: 'text/yaml',
    originalSize: 4096,
    compressedSize: 1200,
    uploaderId: 'u1',
    uploaderUsername: 'alex',
    uploaderDisplayName: 'Alex Ops',
    uploaderAvatarColor: '#0095D5',
    uploaderIconId: null,
    createdAt: 1700000001000,
    threadId: null,
    threadTitle: null,
  },
];

test('classifyChannelMediaTab categorizes images, video/audio, and generic files accurately', () => {
  assert.equal(classifyChannelMediaTab('image/webp', 'shot.webp'), 'images');
  assert.equal(classifyChannelMediaTab('application/octet-stream', 'photo.PNG'), 'images');
  assert.equal(classifyChannelMediaTab('video/webm', 'clip.webm'), 'media');
  assert.equal(classifyChannelMediaTab('audio/mpeg', 'voice.mp3'), 'media');
  assert.equal(classifyChannelMediaTab('application/pdf', 'guide.pdf'), 'files');
});

test('filterChannelMediaItems filters by tab and search across filename, uploader, and thread title', () => {
  assert.equal(filterChannelMediaItems(SAMPLE_ITEMS, { tab: 'all', query: '' }).length, 3);
  assert.deepEqual(
    filterChannelMediaItems(SAMPLE_ITEMS, { tab: 'images', query: '' }).map((i) => i.id),
    ['att_1']
  );
  assert.deepEqual(
    filterChannelMediaItems(SAMPLE_ITEMS, { tab: 'media', query: 'benchmarks' }).map((i) => i.id),
    ['att_2']
  );
  assert.deepEqual(
    filterChannelMediaItems(SAMPLE_ITEMS, { tab: 'files', query: 'alex' }).map((i) => i.id),
    ['att_3']
  );
});

test('summarizeChannelMedia totals category counts and original/compressed bytes', () => {
  assert.deepEqual(summarizeChannelMedia(SAMPLE_ITEMS), {
    totalCount: 3,
    imagesCount: 1,
    mediaCount: 1,
    filesCount: 1,
    totalOriginalBytes: 1704096,
    totalCompressedBytes: 1631200,
  });
});
