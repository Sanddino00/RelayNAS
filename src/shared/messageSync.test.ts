import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileFetchedMessages, upsertMessageInList } from './messageSync';

interface MockMessage {
  id: string;
  createdAt: number;
  text: string;
}

test('upsertMessageInList appends new messages without duplicating existing IDs', () => {
  const first: MockMessage = { id: 'm1', createdAt: 1000, text: 'hello' };
  const second: MockMessage = { id: 'm2', createdAt: 2000, text: 'world' };

  const afterFirst = upsertMessageInList<MockMessage>([], first);
  assert.deepEqual(afterFirst, [first]);

  const afterDup = upsertMessageInList(afterFirst, { ...first, text: 'hello edited' });
  assert.equal(afterDup.length, 1);
  assert.equal(afterDup[0].text, 'hello edited');

  const afterSecond = upsertMessageInList(afterDup, second);
  assert.deepEqual(
    afterSecond.map((m) => m.id),
    ['m1', 'm2']
  );
});

test('upsertMessageInList preserves chronological ordering when out-of-order message arrives', () => {
  const m1: MockMessage = { id: 'm1', createdAt: 1000, text: 'first' };
  const m3: MockMessage = { id: 'm3', createdAt: 3000, text: 'third' };
  const m2: MockMessage = { id: 'm2', createdAt: 2000, text: 'second' };

  const next = upsertMessageInList([m1, m3], m2);
  assert.deepEqual(
    next.map((m) => m.id),
    ['m1', 'm2', 'm3']
  );
});

test('reconcileFetchedMessages keeps first message created while initial empty GET was in flight', () => {
  const firstMsg: MockMessage = { id: 'm1', createdAt: 5000, text: 'first message in new chat' };
  const reconciled = reconcileFetchedMessages<MockMessage>([], [firstMsg]);
  assert.deepEqual(reconciled, [firstMsg]);
});

test('reconcileFetchedMessages does not duplicate messages already present in fetched response', () => {
  const serverVersion: MockMessage = { id: 'm1', createdAt: 5000, text: 'from server' };
  const localVersion: MockMessage = { id: 'm1', createdAt: 5000, text: 'from ws' };
  const newerLocal: MockMessage = { id: 'm2', createdAt: 6000, text: 'sent during fetch' };

  const reconciled = reconcileFetchedMessages([serverVersion], [localVersion, newerLocal]);
  assert.equal(reconciled.length, 2);
  assert.equal(reconciled[0].text, 'from server');
  assert.equal(reconciled[1].id, 'm2');
});
