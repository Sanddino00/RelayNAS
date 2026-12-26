import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatWindowTitleBadge,
  parseNativeDesktopEvent,
  serializeRustHostAction,
  serializeRustPttConfig,
  serializeRustUnreadCount,
  serializeRustVoiceState,
} from './desktopBridge';

describe('desktopBridge pure IPC helpers', () => {
  it('parses valid Rust native desktop events and ignores unknown payloads', () => {
    assert.deepEqual(parseNativeDesktopEvent({ type: 'ptt_down' }), { type: 'ptt_down' });
    assert.deepEqual(parseNativeDesktopEvent({ type: 'ptt_up' }), { type: 'ptt_up' });
    assert.deepEqual(parseNativeDesktopEvent({ type: 'tray_toggle_mute' }), { type: 'tray_toggle_mute' });
    assert.deepEqual(parseNativeDesktopEvent({ type: 'tray_toggle_deafen' }), { type: 'tray_toggle_deafen' });
    assert.deepEqual(parseNativeDesktopEvent({ type: 'tray_leave_voice' }), { type: 'tray_leave_voice' });
    assert.equal(parseNativeDesktopEvent({ type: 'unknown_event' }), null);
    assert.equal(parseNativeDesktopEvent('ptt_down'), null);
    assert.equal(parseNativeDesktopEvent(null), null);
  });

  it('serializes PTT config, voice state, host actions, and unread count for Rust IPC', () => {
    const ptt = serializeRustPttConfig({
      enabled: true,
      keyCode: 'KeyV',
      releaseDelayMs: 180,
      voiceConnected: true,
    });
    assert.ok(ptt.startsWith('ptt_config:'));
    assert.deepEqual(JSON.parse(ptt.slice('ptt_config:'.length)), {
      enabled: true,
      keyCode: 'KeyV',
      releaseDelayMs: 180,
      voiceConnected: true,
    });

    const voice = serializeRustVoiceState({
      connected: true,
      muted: true,
      deafened: false,
      channelName: 'Raid Voice',
    });
    assert.ok(voice.startsWith('voice_state:'));
    assert.deepEqual(JSON.parse(voice.slice('voice_state:'.length)), {
      connected: true,
      muted: true,
      deafened: false,
      channelName: 'Raid Voice',
    });

    assert.equal(serializeRustUnreadCount(5), 'unread_count:5');
    assert.equal(serializeRustUnreadCount(-4), 'unread_count:0');
    assert.equal(serializeRustUnreadCount(12000), 'unread_count:9999');

    assert.equal(serializeRustHostAction('open_config_dir'), 'open_config_dir');
    assert.equal(serializeRustHostAction('open_app_dir'), 'open_app_dir');
    assert.equal(serializeRustHostAction('open_settings'), 'open_settings');
  });

  it('formats window title badge with unread count cap', () => {
    assert.equal(formatWindowTitleBadge('RelayNAS', 0), 'RelayNAS');
    assert.equal(formatWindowTitleBadge('RelayNAS', 3), '(3) RelayNAS');
    assert.equal(formatWindowTitleBadge('RelayNAS', 150), '(99+) RelayNAS');
  });
});
