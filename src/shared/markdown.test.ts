import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMentions,
  highlightCodeLine,
  isUserMentioned,
  messageMatchesSearch,
  parseInlineMarkdown,
  parseMessageMarkdown,
  sanitizeExternalUrl,
} from './markdown';

test('parseMessageMarkdown parses fenced code blocks, blockquotes, and paragraphs safely', () => {
  const input = [
    'Check **TrueNAS** `zfs list` config:',
    '> Always cap ARC on 64 GB hosts',
    '```yaml',
    'services:',
    '  relaynas:',
    '    port: 3000',
    '```',
  ].join('\n');

  const blocks = parseMessageMarkdown(input);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, 'paragraph');
  assert.equal(blocks[1].type, 'blockquote');
  assert.equal(blocks[2].type, 'codeblock');
  if (blocks[2].type === 'codeblock') {
    assert.equal(blocks[2].language, 'yaml');
    assert.ok(blocks[2].code.includes('relaynas:'));
  }
});

test('parseMessageMarkdown supports Discord headings, subtext, single-line code blocks, lists, and multi-line quotes', () => {
  const input = [
    '# Server Maintenance',
    '## Storage Pool',
    '### Snapshot Schedule',
    '-# Runs automatically every night',
    '```zfs status -v```',
    '- First check',
    '- Second check',
    '1. Step one',
    '2. Step two',
    '>>> Multi-line quote start',
    'Second quoted line',
  ].join('\n');

  const blocks = parseMessageMarkdown(input);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[0].type === 'heading' && blocks[0].level, 1);
  assert.equal(blocks[1].type, 'heading');
  assert.equal(blocks[1].type === 'heading' && blocks[1].level, 2);
  assert.equal(blocks[2].type, 'heading');
  assert.equal(blocks[2].type === 'heading' && blocks[2].level, 3);
  assert.equal(blocks[3].type, 'subtext');
  assert.equal(blocks[4].type, 'codeblock');
  if (blocks[4].type === 'codeblock') {
    assert.equal(blocks[4].code, 'zfs status -v');
  }
  assert.equal(blocks[5].type, 'list');
  if (blocks[5].type === 'list') {
    assert.equal(blocks[5].ordered, false);
    assert.equal(blocks[5].items.length, 2);
  }
  assert.equal(blocks[6].type, 'list');
  if (blocks[6].type === 'list') {
    assert.equal(blocks[6].ordered, true);
    assert.equal(blocks[6].items.length, 2);
  }
  assert.equal(blocks[7].type, 'blockquote');
  if (blocks[7].type === 'blockquote') {
    assert.equal(blocks[7].lines.length, 2);
  }
});

test('parseInlineMarkdown supports spoilers, underline, bold italic, underscore italic, and inline triple-backtick code without breaking snake_case', () => {
  const nodes = parseInlineMarkdown(
    'Secret ||spoiler|| and __underlined__ and ***combo*** and _italic_ with my_snake_var and ```inline code```'
  );
  assert.ok(nodes.some((n) => n.type === 'spoiler'));
  assert.ok(nodes.some((n) => n.type === 'underline'));
  assert.ok(
    nodes.some(
      (n) =>
        n.type === 'bold' &&
        n.children.length === 1 &&
        n.children[0].type === 'italic'
    )
  );
  assert.ok(nodes.some((n) => n.type === 'italic'));
  assert.ok(nodes.some((n) => n.type === 'code' && n.value === 'inline code'));
  // snake_case identifier must remain plain text
  assert.ok(nodes.some((n) => n.type === 'text' && n.value.includes('my_snake_var')));
});

test('sanitizeExternalUrl allows http/https and blocks javascript/data URLs', () => {
  assert.equal(sanitizeExternalUrl('https://truenas.com/docs'), 'https://truenas.com/docs');
  assert.equal(sanitizeExternalUrl('http://192.168.1.20:3000'), 'http://192.168.1.20:3000/');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), null);

  const inline = parseInlineMarkdown('Safe [docs](https://example.com) and [bad](javascript:alert(1))');
  const links = inline.filter((n) => n.type === 'link');
  assert.equal(links.length, 1);
  assert.equal(links[0].type === 'link' && links[0].href, 'https://example.com/');
});

test('extractMentions and isUserMentioned detect @username and @everyone accurately', () => {
  const m1 = extractMentions('Hey @maya and @Devon, please check @everyone');
  assert.equal(m1.everyone, true);
  assert.deepEqual(m1.usernames, ['maya', 'devon']);

  assert.equal(isUserMentioned('Ping @maya about ZFS scrub', 'maya'), true);
  assert.equal(isUserMentioned('Ping @maya about ZFS scrub', 'devon'), false);
  assert.equal(isUserMentioned('Notice @everyone maintenance at 2am', 'devon'), true);
  assert.equal(isUserMentioned('Alert @NAS-Operator check pool health', 'maya', ['NAS Operator']), true);
  assert.equal(isUserMentioned('Alert @NAS-Operator check pool health', 'devon', ['Moderator']), false);
  // Emails must not trigger @mentions
  assert.deepEqual(extractMentions('Email admin@nas.local for access').usernames, []);
});

test('highlightCodeLine tokenizes comments, YAML keys, strings, and numbers', () => {
  const commentTokens = highlightCodeLine('# ZFS comment', 'yaml');
  assert.equal(commentTokens[0].kind, 'comment');

  const yamlTokens = highlightCodeLine('  port: 3000', 'yaml');
  assert.ok(yamlTokens.some((t) => t.kind === 'key' && t.text === 'port'));
  assert.ok(yamlTokens.some((t) => t.kind === 'number' && t.text === '3000'));
});

test('messageMatchesSearch matches plaintext and author names case-insensitively', () => {
  assert.equal(messageMatchesSearch('ZFS ARC capped at 40GB', 'Maya Lin', 'maya', 'arc'), true);
  assert.equal(messageMatchesSearch('Hello world', 'Maya Lin', 'maya', 'maya'), true);
  assert.equal(messageMatchesSearch('Hello world', 'Maya Lin', 'maya', 'cloudflare'), false);
});
