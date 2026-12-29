import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ThoughtTranslatorService,
  buildGeminiThinkingConfig,
  buildNoThinkingParams,
} from '../vendor/thought-translator/translator-service.mjs';
import { buildChatReq, adaptBody } from '../vendor/prompt-enhancer/enhancer-helpers.mjs';

function makeTmpConfigDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-i549-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Issue #549: buildGeminiThinkingConfig maps every official Gemini model family accurately', () => {
  assert.deepEqual(buildGeminiThinkingConfig('gemini-4-carbon'), { thinkingConfig: { includeThoughts: false, thinkingLevel: 'LOW' } });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-4-argon'), { thinkingConfig: { includeThoughts: false, thinkingLevel: 'LOW' } });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-helium'), { thinkingConfig: { includeThoughts: false, thinkingLevel: 'LOW' } });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-3-pro-preview'), { thinkingConfig: { includeThoughts: false, thinkingLevel: 'LOW' } });
  assert.deepEqual(buildGeminiThinkingConfig('models/gemini-3.1-pro'), { thinkingConfig: { includeThoughts: false, thinkingLevel: 'LOW' } });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-3-flash'), { thinkingConfig: { includeThoughts: false, thinkingLevel: 'MINIMAL' } });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-3.5-flash-lite'), { thinkingConfig: { includeThoughts: false, thinkingLevel: 'MINIMAL' } });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-pro'), { thinkingConfig: { includeThoughts: false, thinkingBudget: 128 } });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-flash'), { thinkingConfig: { includeThoughts: false, thinkingBudget: 0 } });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-flash-lite'), { thinkingConfig: { includeThoughts: false, thinkingBudget: 0 } });
  assert.equal(buildGeminiThinkingConfig('gemini-1.5-pro'), null);
  assert.equal(buildGeminiThinkingConfig('gemini-2.0-flash'), null);
  assert.equal(buildNoThinkingParams('gemini-4-carbon', 'https://generativelanguage.googleapis.com', 'gemini').thinkingConfig.thinkingLevel, 'LOW');
  assert.equal(buildNoThinkingParams('gemini-2.0-flash', 'https://generativelanguage.googleapis.com', 'gemini'), null);
});

test('Issue #549: Gemini _buildChatRequest, reply extraction, SSE scanner, and Anthropic thinking filter', (t) => {
  const svc = new ThoughtTranslatorService({ configDir: makeTmpConfigDir(t), fetchImpl: async () => new Response('{}', { status: 200 }) });
  const req = svc._buildChatRequest({
    baseUrl: 'https://generativelanguage.googleapis.com',
    apiKey: 'k-test',
    protocol: 'gemini',
    model: 'gemini-3-flash',
    messages: [{ role: 'user', content: 'hi' }],
    extraBody: buildGeminiThinkingConfig('gemini-3-flash'),
  });
  assert.deepEqual(req.body.generationConfig.thinkingConfig, { includeThoughts: false, thinkingLevel: 'MINIMAL' });
  assert.equal(req.body.reasoning_effort, undefined);

  const reply = svc._extractProtoReplyText({
    candidates: [{ content: { parts: [{ thought: true, text: 'secret reasoning' }, { text: '你好' }, { text: '世界' }] } }],
  }, 'gemini');
  assert.equal(reply, '你好世界');

  const anthReply = svc._extractProtoReplyText({
    content: [{ type: 'thinking', thinking: 'hmm', text: 'skip' }, { type: 'text', text: 'ok' }],
  }, 'anthropic');
  assert.equal(anthReply, 'ok');

  const gemSse = svc._createProtoSseScanner('gemini', 65536, 65536);
  gemSse.push(
    'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"internal"},{"text":"译文"}]}}]}\n\n',
    true
  );
  assert.equal(gemSse.acc, '译文');

  const anthSse = svc._createProtoSseScanner('anthropic', 65536, 65536);
  anthSse.push(
    'data: {"delta":{"type":"thinking_delta","text":"internal"}}\n\n' +
    'data: {"delta":{"type":"text_delta","text":"ok"}}\n\n',
    true
  );
  assert.equal(anthSse.acc, 'ok');
});

test('Issue #549: Gemini _sendWithThinkingFallback downgrades MINIMAL->LOW->null and NEVER sends reasoning_effort', async (t) => {
  const seen = [];
  const svc = new ThoughtTranslatorService({ configDir: makeTmpConfigDir(t), fetchImpl: async () => new Response('{}', { status: 200 }) });

  // Case 1: MINIMAL 400 -> LOW 200 (caches LOW)
  const r1 = await svc._sendWithThinkingFallback(
    'gemini|https://generativelanguage.googleapis.com|gemini-3-flash',
    { thinkingConfig: { includeThoughts: false, thinkingLevel: 'MINIMAL' } },
    async (eb) => {
      seen.push(eb);
      if (eb?.thinkingConfig?.thinkingLevel === 'MINIMAL') return new Response('MINIMAL not supported', { status: 400 });
      return new Response('ok', { status: 200 });
    },
    true,
    'gemini'
  );
  assert.equal(r1.ok, true);
  assert.deepEqual(seen, [
    { thinkingConfig: { includeThoughts: false, thinkingLevel: 'MINIMAL' } },
    { thinkingConfig: { includeThoughts: false, thinkingLevel: 'LOW' } },
  ]);

  // Case 2: LOW 400 -> null (no reasoning_effort!)
  const seen2 = [];
  const r2 = await svc._sendWithThinkingFallback(
    'gemini|https://generativelanguage.googleapis.com|gemini-4-carbon',
    { thinkingConfig: { includeThoughts: false, thinkingLevel: 'LOW' } },
    async (eb) => {
      seen2.push(eb);
      if (eb) return new Response('unknown field thinkingConfig', { status: 400 });
      return new Response('ok', { status: 200 });
    },
    true,
    'gemini'
  );
  assert.equal(r2.ok, true);
  assert.deepEqual(seen2, [
    { thinkingConfig: { includeThoughts: false, thinkingLevel: 'LOW' } },
    null,
  ]);
  assert.ok(seen2.every((x) => !x || x.reasoning_effort === undefined));
});

test('Issue #549: prompt-enhancer Gemini buildChatReq injects safe thinkingConfig and adaptBody downgrades/strips cleanly', () => {
  const rFlash = buildChatReq({ baseUrl: 'https://generativelanguage.googleapis.com', protocol: 'gemini', model: 'gemini-3-flash', messages: [{ role: 'user', content: 'hi' }] });
  assert.deepEqual(rFlash.body.generationConfig.thinkingConfig, { includeThoughts: false, thinkingLevel: 'MINIMAL' });
  const rCarbon = buildChatReq({ baseUrl: 'https://generativelanguage.googleapis.com', protocol: 'gemini', model: 'gemini-4-carbon', messages: [{ role: 'user', content: 'hi' }] });
  assert.deepEqual(rCarbon.body.generationConfig.thinkingConfig, { includeThoughts: false, thinkingLevel: 'LOW' });
  const rLegacy = buildChatReq({ baseUrl: 'https://generativelanguage.googleapis.com', protocol: 'gemini', model: 'gemini-2.0-flash', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(rLegacy.body.generationConfig.thinkingConfig, undefined);

  const down = adaptBody(rFlash.body, 'gemini', 'unsupported thinkingLevel MINIMAL');
  assert.deepEqual(down.generationConfig.thinkingConfig, { includeThoughts: false, thinkingLevel: 'LOW' });
  const stripped = adaptBody(down, 'gemini', 'unknown field thinkingConfig');
  assert.equal(stripped.generationConfig?.thinkingConfig, undefined);
});
