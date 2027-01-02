import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLlmProfilesService, validateOutboundProfileUrl } from '../src/daemon/llm-profiles-service.mjs';
import {
  applyProviderCompatHeaders,
  DEFAULT_LLM_USER_AGENT,
  isHtmlFirewallBlock,
  profileFailure,
} from '../src/daemon/llm-profiles-ops.mjs';
import { formatDockHumanError } from '../src/daemon/dock-human-errors.mjs';
import { verifyOutboundUrlSafety } from '../src/security/net-guard.mjs';
import { ThoughtTranslatorService } from '../vendor/thought-translator/translator-service.mjs';
import { requestSuggesterCompletion } from '../vendor/prompt-suggester/suggester-llm-adapter.mjs';

const profile = {
  id: 'lan', baseUrl: 'http://192.168.2.5:3000/v1', protocol: 'openai-compat',
  defaultModel: 'local-chat', useProxy: true, allowInsecureHttp: true,
};

test('#437 LAN model opt-in is limited to explicit private IPv4 application endpoints', async () => {
  for (const host of ['10.0.0.5', '192.168.2.5', '172.16.1.5', '100.64.1.5']) {
    const url = 'http://' + host + ':3000/v1';
    await assert.rejects(validateOutboundProfileUrl(url));
    await assert.rejects(verifyOutboundUrlSafety(url));
    const result = await validateOutboundProfileUrl(url, { allowInsecureHttp: true });
    assert.deepEqual(result.resolvedAddresses, [host]);
  }
  for (const endpoint of [...[0, 22, 25, 135, 139, 445, 3389, 6379].map(port => '10.0.0.1:' + port), '169.254.1.2', '169.254.169.254:3000', '100.100.100.200:3000',
    '198.18.0.1:3000', '[::ffff:192.168.0.1]:3000', 'metadata.google.internal:3000', 'internal.example:3000']) {
    await assert.rejects(validateOutboundProfileUrl('http://' + endpoint, {
      allowInsecureHttp: true, dnsLookup: async () => [{ address: '192.168.2.5', family: 4 }],
    }), /blocked/i);
  }
});

test('#437 LAN profile save, model discovery and prompt completion use the configured IP without proxy', async (t) => {
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-lan-'));
  t.after(() => fs.rmSync(configDir, { recursive: true, force: true }));
  const svc = createLlmProfilesService({
    configDir, fetchImpl: async (url, init) => {
      assert.equal(url, profile.baseUrl + '/models');
      assert.equal(init.redirect, 'manual');
      return new Response(JSON.stringify({ data: [{ id: profile.defaultModel }] }));
    },
  });
  assert.equal(svc.saveProfile({ ...profile, allowInsecureHttp: false }).ok, false);
  const saved = await svc.validateAndSaveProfile(profile);
  assert.equal(saved.ok, true, saved.error);
  assert.equal((await svc.fetchModels(saved.profile.id)).ok, true);

  const tr = new ThoughtTranslatorService({ configDir, allowInsecureHttp: false, allowPrivateIp: false });
  tr._resolveProxyForUrlAsync = async () => assert.fail('LAN endpoint must bypass system proxy');
  let calls = 0;
  tr._fetchPinnedDirect = async (url, init, pin, opts) => {
    calls++;
    assert.equal(url, profile.baseUrl + '/chat/completions');
    assert.equal(init.redirect, 'error');
    assert.equal(pin, '192.168.2.5');
    assert.equal(opts.lan, true);
    return new Response(JSON.stringify({ choices: [{ message: { content: 'hello' } }] }));
  };
  const answer = await requestSuggesterCompletion({}, { ...profile, model: profile.defaultModel, tr }, {
    chatMessages: [{ role: 'user', content: 'test' }], secretKeys: [],
  });
  assert.equal(answer.text, 'hello', answer.error);
  assert.equal(calls, 1);
});

test('#437 translator honors service HTTP permission and explicit overrides on port 80', async t => {
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-http-'));
  t.after(() => fs.rmSync(configDir, { recursive: true, force: true }));
  const svc = new ThoughtTranslatorService({ configDir, allowInsecureHttp: true, allowPrivateIp: false });
  svc._resolveProxyForUrlAsync = async () => null;
  let calls = 0;
  svc._fetchPinnedDirect = async (url, init, pin, options) => {
    assert.equal(pin, '192.168.2.5');
    assert.equal(options.lan, true);
    assert.equal(init.redirect, 'error');
    calls++;
  };
  for (const port of ['', ':80', ':3000']) {
    const url = 'http://192.168.2.5' + port + '/v1';
    await assert.rejects(validateOutboundProfileUrl(url));
    await validateOutboundProfileUrl(url, { allowInsecureHttp: true });
    await svc._request(url);
    await assert.rejects(svc._request(url, {}, null, { allowInsecureHttp: false }));
  }
  assert.equal(calls, 3);
});

test('Issue #604: applyProviderCompatHeaders attaches default User-Agent and preserves explicit User-Agent across probe/chat paths', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-prism-issue-604-ua-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const h1 = applyProviderCompatHeaders({ Accept: 'application/json' }, 'https://inference-api.nousresearch.com/v1');
  assert.equal(h1['User-Agent'], DEFAULT_LLM_USER_AGENT);

  const h2 = applyProviderCompatHeaders({ 'user-agent': 'CustomAgent/1.0' }, 'https://inference-api.nousresearch.com/v1');
  assert.equal(h2['user-agent'], 'CustomAgent/1.0');
  assert.equal(h2['User-Agent'], undefined);

  const h3 = applyProviderCompatHeaders({}, '');
  assert.equal(h3['User-Agent'], DEFAULT_LLM_USER_AGENT);

  const svc = createLlmProfilesService({ configDir: tmpDir });
  let capturedHeaders = null;
  const probeRes = await svc.testProfile(
    { protocol: 'openai-compat', baseUrl: 'https://inference-api.nousresearch.com/v1', apiKey: 'demo-key-placeholder', useProxy: false },
    {
      dnsLookup: async () => [{ address: '104.18.10.66', family: 4 }],
      requestImpl: (reqOpts, onRes) => {
        capturedHeaders = reqOpts.headers;
        const req = new EventEmitter();
        req.destroy = () => {};
        req.end = () => {
          const incoming = new EventEmitter();
          incoming.statusCode = 200;
          incoming.headers = { 'content-type': 'application/json' };
          incoming.complete = true;
          incoming.resume = () => {};
          incoming.destroy = () => {};
          process.nextTick(() => onRes(incoming));
        };
        return req;
      },
    },
  );
  assert.equal(probeRes.ok, true);
  assert.equal(capturedHeaders['User-Agent'], DEFAULT_LLM_USER_AGENT);

  const tt = new ThoughtTranslatorService({ configDir: tmpDir });
  assert.equal(
    tt._buildModelsRequest('https://inference-api.nousresearch.com/v1', 'demo-key-placeholder', 'openai-compat').headers['User-Agent'],
    DEFAULT_LLM_USER_AGENT,
  );
  assert.equal(
    tt._buildChatRequest({
      baseUrl: 'https://inference-api.nousresearch.com/v1',
      apiKey: 'demo-key-placeholder',
      model: 'Hermes-3',
      messages: [{ role: 'user', content: 'hi' }],
    }).headers['User-Agent'],
    DEFAULT_LLM_USER_AGENT,
  );
});

test('Issue #604: HTTP 403 HTML/Cloudflare WAF pages classify as waf_blocked across 12 locales while JSON 403/401 remain auth_invalid', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-prism-issue-604-waf-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const cfHtml = '<!DOCTYPE html> <!--[if lt IE 7]> <html class="no-js ie6 oldie" lang="en-US"> <![endif]-->';
  assert.equal(isHtmlFirewallBlock(403, cfHtml, 'text/html; charset=UTF-8'), true);
  assert.equal(isHtmlFirewallBlock(403, '<html><body>Access denied</body></html>', ''), true);
  assert.equal(isHtmlFirewallBlock(403, 'Access denied', 'text/html'), true);
  assert.equal(isHtmlFirewallBlock(403, '{"error":"invalid api key"}', 'application/json'), false);
  assert.equal(isHtmlFirewallBlock(401, cfHtml, 'text/html'), false);

  const svc = createLlmProfilesService({ configDir: tmpDir });
  const makeMockRequest = (statusCode, contentType, body) => (_reqOpts, onRes) => {
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => {
      const incoming = new EventEmitter();
      incoming.statusCode = statusCode;
      incoming.headers = { 'content-type': contentType };
      incoming.complete = true;
      incoming.resume = () => {};
      incoming.destroy = () => {};
      process.nextTick(() => {
        onRes(incoming);
        incoming.emit('data', Buffer.from(body, 'utf8'));
        incoming.emit('end');
      });
    };
    return req;
  };

  const wafSaved = await svc.validateAndSaveProfile(
    { name: 'Nous', protocol: 'openai-compat', baseUrl: 'https://inference-api.nousresearch.com/v1', apiKey: 'demo-key-placeholder', useProxy: false },
    {
      locale: 'zh-CN',
      dnsLookup: async () => [{ address: '104.18.10.66', family: 4 }],
      requestImpl: makeMockRequest(403, 'text/html; charset=utf-8', cfHtml),
    },
  );
  assert.equal(wafSaved.ok, false);
  assert.equal(wafSaved.code, 'waf_blocked');
  assert.equal(wafSaved.humanError.code, 'waf_blocked');
  assert.equal(wafSaved.humanError.actionId, 'open-proxy');
  assert.match(wafSaved.humanError.what, /防火墙/);

  const json403Saved = await svc.validateAndSaveProfile(
    { name: 'Real403', protocol: 'openai-compat', baseUrl: 'https://api.example.com/v1', apiKey: 'demo-rejected-key', useProxy: false },
    {
      locale: 'zh-CN',
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      requestImpl: makeMockRequest(403, 'application/json', '{"error":{"message":"forbidden"}}'),
    },
  );
  assert.equal(json403Saved.ok, false);
  assert.equal(json403Saved.code, 'auth_invalid');
  assert.equal(json403Saved.humanError.code, 'auth_invalid');

  const directFail = profileFailure({ status: 403, error: `HTTP 403: ${cfHtml}` }, { locale: 'en' });
  assert.equal(directFail.code, 'waf_blocked');
  assert.equal(directFail.humanError.code, 'waf_blocked');

  const nonCjkLocales = ['en', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru'];
  for (const loc of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', ...nonCjkLocales.slice(1)]) {
    const h = formatDockHumanError('waf_blocked', { status: 403 }, loc);
    assert.equal(h.code, 'waf_blocked', loc);
    assert.equal(h.actionId, 'open-proxy', loc);
    assert.ok(h.what && h.why && h.action, loc);
    if (nonCjkLocales.includes(loc)) {
      assert.equal(/[\u4e00-\u9fff]/.test(h.message), false, `CJK leaked in ${loc}: ${h.message}`);
    }
  }
});
