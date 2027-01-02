const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/js/inquiry-support.js'), 'utf8');
const details = { form_id: 'booking-form', lead_type: 'contact_form' };

function storage(seed = {}, denied = false) {
  const data = { ...seed };
  return {
    data,
    getItem(key) { if (denied) throw new Error('Storage denied'); return data[key] ?? null; },
    setItem(key, value) { if (denied) throw new Error('Storage denied'); data[key] = value; }
  };
}

function environment(options = {}) {
  const events = { document: {}, window: {} };
  const requests = [], meta = [], clarity = [], timers = new Map();
  let now = 1800000000000, serial = 0;
  const location = new URL(options.url || 'https://denalitechs.com/contact/');
  const sessionStorage = options.sessionStorage || storage({}, options.denied);
  const localStorage = options.localStorage || storage({}, options.denied);
  const document = {
    referrer: options.referrer || '', readyState: 'complete',
    addEventListener(name, fn) { (events.document[name] ||= []).push(fn); },
    removeEventListener() {},
    getElementById() { return null; },
    createElement() { return {}; },
    getElementsByTagName() { return [{ parentNode: { insertBefore() {} } }]; }
  };
  class FormData {
    constructor(form) { this.values = new Map(Object.entries(form.fields || {})); }
    set(key, value) { this.values.set(key, value); }
    delete(key) { this.values.delete(key); }
    get(key) { return this.values.get(key) ?? null; }
  }
  const window = {
    location, sessionStorage, localStorage, FormData, AbortController,
    crypto: { randomUUID: () => options.fixedId || `00000000-0000-4000-8000-${String(++serial).padStart(12, '0')}` },
    dataLayer: [], uetq: [],
    clarity: (...args) => clarity.push(args),
    fbq: (...args) => meta.push(args),
    addEventListener(name, fn) { (events.window[name] ||= []).push(fn); },
    setTimeout(fn) { const id = timers.size + 1; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    fetch: async (url, request) => {
      requests.push({ url, request });
      if (options.fetch) return options.fetch(url, request);
      return { ok: true, json: async () => ({ success: true }) };
    }
  };
  const context = vm.createContext({
    window, document, URL, URLSearchParams,
    Date: { now: () => now },
    setTimeout: window.setTimeout,
    requestIdleCallback: fn => fn()
  });
  vm.runInContext(source, context);
  return {
    window, document, context, events, requests, meta, clarity, timers,
    api: window.denaliLeads,
    advance(ms) { now += ms; },
    form(fields = {}) { return { action: 'https://api.web3forms.com/submit', fields }; },
    leadEvents() { return window.dataLayer.filter(value => value.event === 'generate_lead'); }
  };
}

test('one accepted response emits one canonical lead per system with a submission identifier', async () => {
  const env = environment();
  const result = await env.api.submit(env.form({ name: 'Example Person', email: 'person@example.test' }), details);
  assert.equal(result.success, true);
  assert.equal(env.leadEvents().length, 1);
  assert.equal(env.window.uetq.filter(value => value === 'generate_lead').length, 1);
  assert.equal(env.meta.filter(value => value[1] === 'Lead').length, 1);
  assert.equal(env.meta[0][3].eventID, result.submission_id);
  assert.equal(env.requests[0].request.body.get('submission_id'), result.submission_id);
  assert.equal(env.requests[0].url, 'https://api.web3forms.com/submit');
  assert.equal(env.requests[0].request.headers.Accept, 'application/json');
  assert.ok(env.clarity.some(value => value[1] === 'form_submit_success'));
  assert.equal(env.timers.size, 0);
});

test('a double-click shares one in-flight request and one accepted lead', async () => {
  let release;
  const env = environment({ fetch: () => new Promise(resolve => { release = resolve; }) });
  const form = env.form();
  const first = env.api.submit(form, details);
  const second = env.api.submit(form, details);
  assert.equal(first, second);
  assert.equal(env.requests.length, 1);
  release({ ok: true, json: async () => ({ success: true }) });
  await Promise.all([first, second]);
  assert.equal(env.leadEvents().length, 1);
});

for (const scenario of [
  { name: 'HTTP failure despite a success-shaped body', response: { ok: false, json: async () => ({ success: true }) } },
  { name: 'provider rejection', response: { ok: true, json: async () => ({ success: false }) } },
  { name: 'invalid JSON', response: { ok: true, json: async () => { throw new Error('invalid JSON'); } } },
  { name: 'string success instead of boolean acceptance', response: { ok: true, json: async () => ({ success: 'true' }) } }
]) {
  test(`${scenario.name} produces failure, not a lead`, async () => {
    const env = environment({ fetch: async () => scenario.response });
    const result = await env.api.submit(env.form(), details);
    assert.equal(result.success, false);
    assert.equal(env.leadEvents().length, 0);
    assert.equal(env.meta.length, 0);
    assert.ok(env.clarity.some(value => value[1] === 'form_submit_failure'));
  });
}

test('network failure and timeout emit failure and release the pending request', async () => {
  const env = environment({ fetch: async () => { throw new TypeError('Failed to fetch'); } });
  const form = env.form();
  await assert.rejects(env.api.submit(form, details), /Failed to fetch/);
  await assert.rejects(env.api.submit(form, details), /Failed to fetch/);
  assert.equal(env.requests.length, 2);
  assert.equal(env.leadEvents().length, 0);
  assert.equal(env.timers.size, 0);

  const timeout = environment({ fetch: (url, request) => new Promise((resolve, reject) => {
    request.signal.addEventListener('abort', () => {
      const error = new Error('Aborted'); error.name = 'AbortError'; reject(error);
    });
  }) });
  const promise = timeout.api.submit(timeout.form(), details);
  timeout.timers.values().next().value();
  await assert.rejects(promise, { name: 'AbortError' });
  assert.equal(timeout.leadEvents().length, 0);
  assert.ok(timeout.window.dataLayer.some(value => value.reason === 'timeout'));
});

test('accepted response remains accepted when analytics integrations throw', async () => {
  const env = environment();
  env.window.dataLayer = { push() { throw new Error('Analytics unavailable'); } };
  env.window.uetq = { push() { throw new Error('Analytics unavailable'); } };
  env.window.clarity = () => { throw new Error('Analytics unavailable'); };
  env.window.fbq = () => { throw new Error('Analytics unavailable'); };
  assert.equal((await env.api.submit(env.form(), details)).success, true);
});

test('denied storage does not break submission and keeps same-page deduplication', async () => {
  const env = environment({ denied: true, fixedId: 'one-accepted-submission' });
  assert.equal((await env.api.submit(env.form(), details)).success, true);
  assert.equal((await env.api.submit(env.form(), details)).success, true);
  assert.equal(env.leadEvents().length, 1);
});

test('corrupt or wrong-shaped storage is discarded safely', async () => {
  const env = environment({
    sessionStorage: storage({ denali_lead_attribution_v1: '{broken', denali_accepted_leads_v1: '{}' }),
    localStorage: storage({ form_submission_history: '{broken' })
  });
  assert.equal((await env.api.submit(env.form(), details)).success, true);
  const limiter = env.api.createRateLimiter({ key: 'form_submission_history', max: 3, minIntervalMs: 5000, windowMs: 3600000 });
  assert.equal(limiter.check().allowed, true);
  limiter.record();
  assert.equal(limiter.check().allowed, false);
});

test('readable storage with denied writes still retains the current rate history in memory', () => {
  const localStorage = { getItem: () => '[]', setItem() { throw new Error('Quota exceeded'); } };
  const env = environment({ localStorage });
  const limiter = env.api.createRateLimiter({ key: 'form_submission_history', max: 3, minIntervalMs: 5000, windowMs: 3600000 });
  limiter.record();
  assert.equal(limiter.check().allowed, false);
});

for (const denied of [false, true]) {
  test(`three-per-hour rate history stays current (${denied ? 'denied storage' : 'normal storage'})`, () => {
    const env = environment({ denied });
    const limiter = env.api.createRateLimiter({ key: 'form_submission_history', max: 3, minIntervalMs: 5000, windowMs: 3600000 });
    for (let i = 0; i < 3; i += 1) {
      assert.equal(limiter.check().allowed, true);
      limiter.record();
      assert.equal(limiter.check().allowed, false);
      env.advance(6000);
    }
    assert.equal(limiter.check().allowed, false);
    if (!denied) assert.equal(JSON.parse(env.window.localStorage.getItem('form_submission_history')).length, 3);
    env.advance(3600000);
    assert.equal(limiter.check().allowed, true);
  });
}

test('safe campaign and guide attribution persists across pages into the inquiry only', async () => {
  const session = storage();
  environment({ sessionStorage: session, url: 'https://denalitechs.com/blogs/lutron-smart-lighting-guide/?utm_source=google&utm_campaign=lighting_fall&guide=lutron&gclid=abcdef0123456789abcdef', referrer: 'https://www.google.com/search?q=private+search' });
  const env = environment({ sessionStorage: session, url: 'https://denalitechs.com/contact/?source=site-navigation' });
  await env.api.submit(env.form({ email: 'private@example.test', phone: '3125551212', project_details: 'Private details' }), { ...details, email: 'private@example.test', source: 'private@example.test' });
  const body = env.requests[0].request.body;
  assert.equal(body.get('utm_campaign'), 'lighting_fall');
  assert.equal(body.get('guide'), 'lutron');
  assert.equal(body.get('landing_page'), '/blogs/lutron-smart-lighting-guide/');
  assert.equal(body.get('source'), 'site-navigation');
  assert.equal(body.get('referrer_host'), 'www.google.com');
  assert.equal(body.get('referrer'), null);
  assert.equal(body.get('email'), 'private@example.test');
  const analytics = JSON.stringify([env.window.dataLayer, env.window.uetq, env.meta, env.clarity]);
  for (const privateValue of ['private@example.test', '3125551212', 'Private details', 'lighting_fall', 'abcdef0123456789abcdef', 'private+search']) {
    assert.ok(!analytics.includes(privateValue), privateValue);
  }
});

test('email, phone, unsafe paths, raw referrers and unknown fields are not persisted as attribution', async () => {
  const env = environment({ url: 'https://denalitechs.com/contact/?source=person%40example.test&utm_campaign=call-312-555-1212&guide=https%3A%2F%2Fevil.test%2F&email=private%40example.test', referrer: 'https://example.com/path/person@example.test?token=secret' });
  const attribution = env.api.captureAttribution();
  assert.equal(attribution.source, undefined);
  assert.equal(attribution.utm_campaign, undefined);
  assert.equal(attribution.guide, undefined);
  assert.equal(attribution.email, undefined);
  assert.equal(attribution.landing_page, '/contact/');
  assert.equal(attribution.referrer_host, 'example.com');
  const form = env.form({ utm_source: 'person@example.test', referrer: 'https://secret.test/?email=person@example.test', landing_page: 'https://secret.test/?password=x' });
  await env.api.submit(form, details);
  assert.equal(env.requests[0].request.body.get('utm_source'), null);
  assert.equal(env.requests[0].request.body.get('referrer'), null);
  assert.equal(env.requests[0].request.body.get('landing_page'), '/contact/');
  assert.ok(!JSON.stringify(env.window.sessionStorage.data).includes('@'));
});

test('contact clicks are intent only and initialization does not duplicate listeners', () => {
  const env = environment();
  vm.runInContext(source, env.context);
  assert.equal(env.events.document.click.length, 1);
  for (const href of ['https://wa.me/13124397500?text=Private', 'mailto:private@example.test', 'tel:3125551212', '/contact/']) {
    env.events.document.click[0]({ target: { closest: () => ({ href }) } });
  }
  assert.equal(env.leadEvents().length, 0);
  assert.deepEqual(env.window.dataLayer.filter(value => value.event === 'denali_contact_intent').map(value => value.contact_method), ['email', 'phone', 'form']);
  assert.ok(!JSON.stringify(env.window.dataLayer).includes('Private'));
});

test('local preview does not emit production analytics events', async () => {
  const env = environment({ url: 'http://localhost:8765/contact/' });
  env.api.track('form_start', details);
  await env.api.submit(env.form(), details);
  assert.equal(env.window.dataLayer.length, 0);
  assert.equal(env.window.uetq.length, 0);
  assert.equal(env.meta.length, 0);
  assert.equal(env.clarity.length, 0);
});

function inlineScripts(relative) {
  const html = fs.readFileSync(path.join(root, relative), 'utf8');
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(match => !/src=|application\/ld\+json/i.test(match[1])).map(match => match[2]);
}

function namedFunction(relative, name) {
  const html = fs.readFileSync(path.join(root, relative), 'utf8');
  let start = html.indexOf('async function ' + name + '(');
  if (start === -1) start = html.indexOf('function ' + name + '(');
  assert.ok(start !== -1);
  const opening = html.indexOf('{', start);
  let depth = 1, end = opening + 1;
  while (depth > 0 && end < html.length) {
    if (html[end] === '{') depth += 1;
    if (html[end] === '}') depth -= 1;
    end += 1;
  }
  return html.slice(start, end);
}

function inquirySender(relative = 'contact/index.html') {
  const handoff = relative === 'contact/index.html' ? namedFunction(relative, 'control4GuideHandoff') : '';
  return handoff + '\n' + namedFunction(relative, 'sendValidatedInquiry');
}

function contactSubmitHandler() {
  const html = fs.readFileSync(path.join(root, 'contact/index.html'), 'utf8');
  const marker = "bookingForm.addEventListener('submit', ";
  const start = html.indexOf(marker) + marker.length;
  assert.ok(start >= marker.length);
  const end = html.indexOf('\n                });', start);
  assert.ok(end > start);
  return html.slice(start, end).trim() + '\n}';
}

function domNode(tag = 'div') {
  const classes = new Set(), listeners = {};
  let text = '';
  const node = {
    tagName: tag.toUpperCase(), children: [], dataset: {}, style: {}, hidden: false, attributes: {},
    classList: { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value) },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; },
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this); },
    addEventListener(name, callback) { (listeners[name] ||= []).push(callback); },
    dispatch(name) { if (typeof this['on' + name] === 'function') this['on' + name](); for (const callback of listeners[name] || []) callback(); },
    scrollIntoView() {}, focus() {}
  };
  Object.defineProperty(node, 'textContent', {
    get() { return text + this.children.map(child => child.textContent).join(''); },
    set(value) { text = String(value); this.children = []; }
  });
  return node;
}

test('contact warning lasts only until the final field correction and leaves verification messages alone', async () => {
  const messageDiv = domNode();
  messageDiv.querySelector = selector => messageDiv.children.find(child => child.className.split(' ').includes(selector.slice(1)));
  const errors = { 'name-error': domNode(), 'location-error': domNode() };
  const fields = ['booking-name', 'booking-location'].map(id => Object.assign(domNode('input'), {
    id, value: '', type: 'text', hasAttribute: attr => attr === 'required',
    removeAttribute(attr) { delete this.attributes[attr]; }
  }));
  const bookingForm = {
    querySelectorAll: () => fields,
    querySelector(selector) {
      if (selector === '[aria-invalid="true"]') return fields.find(f => f.getAttribute('aria-invalid') === 'true');
      if (selector === '.form-field-summary') return messageDiv.querySelector(selector);
      return null;
    }
  };
  for (const field of fields) field.form = bookingForm;
  let pending;
  const ctx = vm.createContext({
    bookingForm, messageDiv, window: {}, submissionInProgress: false,
    document: { createElement: domNode, getElementById: id => errors[id] },
    validationTimeouts: new Map(), announceToScreenReader() {},
    setTimeout(fn) { pending = fn; return 1; }, clearTimeout() { pending = null; }
  });
  for (const fn of ['getFieldErrorElement', 'validateField']) {
    vm.runInContext(namedFunction('contact/index.html', fn), ctx);
  }
  const submit = vm.runInContext('(' + contactSubmitHandler() + ')', ctx);
  await submit({ preventDefault() {} });
  const warning = messageDiv.textContent;
  assert.match(warning, /highlighted fields/);
  fields[0].value = 'Sample Project';
  ctx.validateField(fields[0], true);
  assert.equal(messageDiv.textContent, warning);
  fields[1].value = '   ';
  ctx.validateField(fields[1], true);
  assert.equal(messageDiv.textContent, warning);
  fields[1].value = '60056';
  ctx.validateField(fields[1]);
  assert.equal(messageDiv.textContent, warning);
  pending();
  assert.equal(messageDiv.textContent, '');
  assert.ok(fields.every(field => field.getAttribute('aria-invalid') === 'false'));

  const verification = domNode();
  verification.className = 'form-error-message';
  verification.textContent = 'Verification needed';
  messageDiv.appendChild(verification);
  ctx.validateField(fields[0], true);
  assert.equal(messageDiv.textContent, 'Verification needed');
});

for (const helperPresent of [true, false]) {
  test(`contact handler serializes two queued CAPTCHA waits (${helperPresent ? 'helper present' : 'helper missing'})`, async () => {
    let releaseResponse, captchaReady = false, recorded = 0;
    const env = environment({ denied: true, fetch: () => new Promise(resolve => { releaseResponse = resolve; }) });
    // A browser Location accepts relative href assignments; Node's URL does not.
    env.window.location = {
      href: env.window.location.href, origin: env.window.location.origin,
      hostname: env.window.location.hostname, search: env.window.location.search
    };
    if (!helperPresent) delete env.window.denaliLeads;
    const captchaWaits = [], messages = [], results = [];
    const buttonText = { textContent: 'Send Project Details' };
    const buttonLoader = { style: {} };
    const classes = new Set();
    const button = {
      disabled: false, style: {},
      classList: { add: value => classes.add(value), remove: value => classes.delete(value) },
      querySelector: selector => selector === '.btn-text' ? buttonText : buttonLoader
    };
    const form = Object.assign(env.form({ email: 'customer@example.test' }), {
      querySelectorAll: () => [],
      querySelector(selector) {
        if (selector === 'textarea[name="h-captcha-response"]') return captchaReady ? { value: 'offline-captcha-token' } : null;
        if (selector === 'button[type="submit"]') return button;
        return null;
      }
    });
    const messageDiv = {
      textContent: '', style: {},
      appendChild: node => messages.push(node.textContent),
      scrollIntoView() {}
    };
    env.document.createElement = () => ({ textContent: '', className: '' });
    const limiter = helperPresent ? env.api.createRateLimiter({ key: 'race-test-rate', max: 3, minIntervalMs: 5000, windowMs: 3600000 }) : null;
    Object.assign(env.context, {
      bookingForm: form, messageDiv, leadDetails: details, submissionInProgress: false,
      validateField: () => true,
      checkRateLimit: () => limiter ? limiter.check() : { allowed: true },
      recordSubmission() { recorded += 1; if (limiter) limiter.record(); },
      formAnalytics: { trackSubmission: result => results.push(result) },
      fetch: env.window.fetch, FormData: env.window.FormData, AbortController,
      clearTimeout: env.window.clearTimeout,
      setTimeout(fn, delay) {
        if (delay === 500) { captchaWaits.push(fn); return 0; }
        return env.window.setTimeout(fn, delay);
      }
    });
    vm.runInContext(inquirySender(), env.context);
    const handler = vm.runInContext('(' + contactSubmitHandler() + ')', env.context);
    const first = handler({ preventDefault() {} });
    const second = handler({ preventDefault() {} });
    assert.equal(captchaWaits.length, 2);
    assert.equal(env.requests.length, 0);
    captchaReady = true;
    captchaWaits.forEach(resolve => resolve());
    // Let both complete their CAPTCHA wait; keep the first network request pending.
    for (let step = 0; step < 4; step += 1) await Promise.resolve();
    assert.equal(env.requests.length, 1);
    assert.equal(recorded, 0, 'an in-flight attempt must not consume the accepted-submission quota');
    assert.equal(button.disabled, true);
    assert.deepEqual(messages, ['Processing your request...']);
    releaseResponse({ ok: true, json: async () => ({ success: true }) });
    await Promise.all([first, second]);
    assert.equal(recorded, 1, 'the accepted inquiry is recorded once');
    assert.deepEqual(results, [true]);
    assert.equal(env.context.submissionInProgress, false);
    assert.equal(env.window.location.href, '/thank-you/');
    assert.equal(env.leadEvents().length, helperPresent ? 1 : 0);
  });
}

test('failed sends return focus beside verification without interrupting an edit', () => {
  const messageDiv = domNode(), recovery = domNode();
  recovery.hidden = true;
  recovery.replaceChildren = node => { recovery.textContent = ''; recovery.appendChild(node); };
  const document = {
    body: domNode('body'),
    getElementById: id => id === 'booking-retry-message' ? recovery : null,
    createTextNode: text => ({ textContent: text }),
    createElement(tag) {
      const node = domNode(tag);
      node.focus = () => { document.activeElement = node; };
      return node;
    }
  };
  const ctx = vm.createContext({ document, messageDiv });
  vm.runInContext(namedFunction('contact/index.html', 'showSubmissionError'), ctx);
  document.activeElement = document.body;
  ctx.showSubmissionError('Not sent.', true);
  assert.equal(recovery.hidden, false);
  assert.equal(document.activeElement, recovery.children[0]);
  assert.equal(document.activeElement.tabIndex, -1);
  assert.match(recovery.textContent, /Not sent.*call/);
  document.activeElement = { id: 'booking' };
  ctx.showSubmissionError('Not sent.', true);
  assert.equal(document.activeElement, recovery.children[0]);
  const editing = domNode('textarea');
  document.activeElement = editing;
  ctx.showSubmissionError('Delivery uncertain.', true);
  assert.equal(document.activeElement, editing);
  assert.match(recovery.textContent, /Delivery uncertain/);
  assert.doesNotMatch(recovery.textContent, /Not sent/);
  ctx.showSubmissionError('Wait before resending.');
  assert.match(messageDiv.textContent, /Wait before resending/);
});

for (const failure of ['provider', 'network']) {
  test(`three ${failure} failures preserve the inquiry and do not lock out a valid retry`, async () => {
    let attempts = 0, recorded = 0, captchaResets = 0;
    const env = environment({ fetch: async () => {
      attempts += 1;
      if (attempts <= 3) {
        if (failure === 'network') throw new TypeError('Failed to fetch');
        return { ok: false, json: async () => ({ success: false }) };
      }
      return { ok: true, json: async () => ({ success: true }) };
    } });
    env.window.location = { href: env.window.location.href, origin: env.window.location.origin, hostname: env.window.location.hostname, search: env.window.location.search };
    const messages = [], recoveryLinks = [], results = [], token = { value: 'offline-captcha-token' };
    const captchaError = domNode();
    env.window.hcaptcha = { reset() { captchaResets += 1; } };
    const buttonText = { textContent: 'Send Project Details' }, buttonLoader = { style: {} };
    const classes = new Set();
    const button = {
      disabled: false, style: {},
      classList: { add: value => classes.add(value), remove: value => classes.delete(value) },
      querySelector: selector => selector === '.btn-text' ? buttonText : buttonLoader
    };
    const form = Object.assign(env.form({ email: 'customer@example.test', project_details: 'Keep this inquiry while retrying.' }), {
      querySelectorAll: () => [],
      querySelector(selector) {
        if (selector === 'textarea[name="h-captcha-response"]') return token;
        if (selector === 'button[type="submit"]') return button;
        return null;
      }
    });
    const messageDiv = {
      textContent: '', style: {}, scrollIntoView() {},
      appendChild(node) {
        messages.push(node.textContent);
        recoveryLinks.push(...node.children.filter(child => child.tagName === 'A'));
      }
    };
    env.document.createElement = tag => domNode(tag);
    env.document.createTextNode = text => ({ textContent: text });
    env.document.getElementById = id => id === 'captcha-error' ? captchaError : null;
    const limiter = env.api.createRateLimiter({ key: 'failed-attempt-regression', max: 3, minIntervalMs: 5000, windowMs: 3600000 });
    Object.assign(env.context, {
      bookingForm: form, messageDiv, leadDetails: details, submissionInProgress: false,
      validateField: () => true, checkRateLimit: () => limiter.check(),
      recordSubmission() { recorded += 1; limiter.record(); },
      formAnalytics: { trackSubmission: result => results.push(result) }
    });
    vm.runInContext(inquirySender(), env.context);
    vm.runInContext(namedFunction('contact/index.html', 'resetInquiryVerification'), env.context);
    vm.runInContext(namedFunction('contact/index.html', 'showSubmissionError'), env.context);
    const handler = vm.runInContext('(' + contactSubmitHandler() + ')', env.context);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      token.value = 'fresh-offline-captcha-token-' + attempt;
      await handler({ preventDefault() {} });
      assert.equal(button.disabled, false);
      assert.equal(env.context.submissionInProgress, false);
      assert.equal(form.fields.project_details, 'Keep this inquiry while retrying.');
      assert.equal(token.value, '', 'a rejected or uncertain send clears the consumed CAPTCHA token');
      assert.equal(captchaError.getAttribute('aria-hidden'), 'false');
      env.advance(6000);
    }
    assert.equal(env.requests.length, 3);
    assert.equal(recorded, 0, 'unsent inquiries do not use the hourly quota');
    assert.equal(limiter.check().allowed, true);
    assert.equal(env.leadEvents().length, 0);
    assert.equal(captchaResets, 3);
    token.value = 'fresh-offline-captcha-token-final';
    await handler({ preventDefault() {} });
    assert.equal(env.requests.length, 4);
    assert.equal(recorded, 1);
    assert.equal(env.leadEvents().length, 1);
    assert.equal(env.window.location.href, '/thank-you/');
    assert.equal(form.fields.project_details, 'Keep this inquiry while retrying.');
    assert.equal(results.at(-1), true);
    assert.equal(captchaError.getAttribute('aria-hidden'), 'true', 'fresh verification clears stale CAPTCHA errors');
    assert.equal(captchaError.textContent, '');
    assert.ok(messages.some(message => message.includes('call (312) 439-7500')));
    assert.equal(recoveryLinks.length, 3);
    assert.ok(recoveryLinks.every(link => link.href === 'tel:+13124397500'));
  });
}

test('landing form failure offers the phone link without changing the submission', () => {
  const env = environment();
  const formMessage = domNode();
  env.document.createElement = tag => domNode(tag);
  env.document.createTextNode = text => ({ textContent: text });
  Object.assign(env.context, { formMessage });
  vm.runInContext(namedFunction('landing/network-consultation/index.html', 'setMessage'), env.context);
  vm.runInContext(namedFunction('landing/network-consultation/index.html', 'setSubmissionError'), env.context);
  env.context.setSubmissionError('The request timed out. Please try again.');
  assert.equal(formMessage.className, 'form-message error');
  assert.equal(formMessage.textContent, 'The request timed out. Please try again. You can also call (312) 439-7500.');
  assert.equal(formMessage.children[0].href, 'tel:+13124397500');
  assert.equal(env.requests.length, 0);
});

function captchaLoaderEnvironment(options = {}) {
  const head = domNode('head'), captcha = domNode(), form = domNode('form');
  const recovery = domNode(), retry = domNode('button'), status = domNode();
  recovery.hidden = true;
  form.fields = { email: 'customer@example.test', project_details: 'Keep my project details.' };
  let hasFrame = !!options.existingFrame, serial = 0;
  const timers = new Map(), observers = [], intersections = [];
  captcha.querySelector = selector => selector === 'iframe' && hasFrame ? { tagName: 'IFRAME' } : null;
  class MutationObserver {
    constructor(callback) { this.callback = callback; this.active = false; observers.push(this); }
    observe() { this.active = true; }
    disconnect() { this.active = false; }
  }
  class IntersectionObserver {
    constructor(callback) { this.callback = callback; this.active = false; intersections.push(this); }
    observe() { this.active = true; }
    disconnect() { this.active = false; }
  }
  const elements = { 'booking-form': form, 'captcha-recovery': recovery, 'captcha-retry': retry, 'captcha-load-status': status };
  const document = {
    head,
    querySelector(selector) {
      if (selector === '.h-captcha') return captcha;
      if (selector === 'script[data-web3forms-captcha]') return head.children.find(node => node.dataset.web3formsCaptcha) || null;
      return null;
    },
    getElementById: id => elements[id] || null,
    createElement: tag => domNode(tag)
  };
  const window = { MutationObserver };
  if (options.observeViewport) window.IntersectionObserver = IntersectionObserver;
  const context = vm.createContext({
    window, document, MutationObserver, IntersectionObserver,
    setTimeout(callback, delay) { const id = ++serial; timers.set(id, { callback, delay }); return id; },
    clearTimeout(id) { timers.delete(id); }
  });
  const loader = inlineScripts('contact/index.html').find(script => script.includes("script.src = 'https://web3forms.com/client/script.js'"));
  assert.ok(loader, 'the contact page retains the deferred CAPTCHA loader');
  vm.runInContext(loader, context);
  return {
    head, form, recovery, retry, status, timers, observers,
    frameArrives() { hasFrame = true; for (const observer of observers.filter(item => item.active)) observer.callback(); },
    entersViewport() { for (const observer of intersections.filter(item => item.active)) observer.callback([{ isIntersecting: true }]); },
    runTimeouts() { for (const [id, timer] of [...timers]) { timers.delete(id); timer.callback(); } }
  };
}

test('a failed CAPTCHA script can be retried without clearing fields or loading duplicate widgets', () => {
  const env = captchaLoaderEnvironment();
  assert.equal(env.head.children.length, 1);
  const first = env.head.children[0];
  assert.equal(first.src, 'https://web3forms.com/client/script.js');
  env.form.dispatch('focusin');
  env.form.dispatch('pointerenter');
  assert.equal(env.head.children.length, 1, 'repeated interaction shares the pending wrapper');
  first.dispatch('error');
  assert.equal(env.head.children.length, 0);
  assert.equal(env.timers.size, 0);
  assert.equal(env.recovery.hidden, false);
  assert.equal(env.retry.hidden, false);
  assert.match(env.status.textContent, /could not load/i);
  assert.equal(env.observers.filter(observer => observer.active).length, 0);
  env.retry.dispatch('click');
  assert.equal(env.head.children.length, 1);
  assert.notEqual(env.head.children[0], first);
  assert.equal(env.recovery.hidden, true);
  assert.equal(env.form.fields.project_details, 'Keep my project details.');
  env.retry.dispatch('click');
  assert.equal(env.head.children.length, 1);
  env.frameArrives();
  assert.equal(env.recovery.hidden, true);
  assert.equal(env.timers.size, 0);
  assert.equal(env.observers.filter(observer => observer.active).length, 0);
});

test('automatic focus, pointer and viewport preloads do not dismiss failed CAPTCHA recovery', () => {
  const env = captchaLoaderEnvironment({ observeViewport: true });
  assert.equal(env.head.children.length, 0);
  env.form.dispatch('focusin');
  assert.equal(env.head.children.length, 1);
  env.head.children[0].dispatch('error');
  assert.equal(env.recovery.hidden, false);
  assert.equal(env.retry.hidden, false);
  env.form.dispatch('pointerenter');
  env.form.dispatch('focusin');
  env.entersViewport();
  assert.equal(env.head.children.length, 0, 'only an explicit retry starts a new attempt after failure');
  assert.equal(env.recovery.hidden, false, 'the recovery panel stays under the pointer');
  assert.equal(env.retry.hidden, false);
  env.retry.dispatch('click');
  assert.equal(env.head.children.length, 1);
  assert.equal(env.recovery.hidden, true);
  assert.equal(env.form.fields.project_details, 'Keep my project details.');
});

test('slow CAPTCHA loading shows contact alternatives without reinjecting a pending wrapper', () => {
  const env = captchaLoaderEnvironment();
  assert.equal([...env.timers.values()][0].delay, 15000);
  env.runTimeouts();
  assert.equal(env.recovery.hidden, false);
  assert.equal(env.retry.hidden, true, 'an uncertain pending script is not injected twice');
  assert.match(env.status.textContent, /taking longer/i);
  env.form.dispatch('focusin');
  env.form.dispatch('pointerenter');
  env.retry.dispatch('click');
  assert.equal(env.head.children.length, 1);
  env.frameArrives();
  assert.equal(env.recovery.hidden, true, 'a late successful widget clears its recovery note');
  assert.equal(env.form.fields.project_details, 'Keep my project details.');
});

test('a ready CAPTCHA widget is not replaced on repeated form interaction', () => {
  const env = captchaLoaderEnvironment({ existingFrame: true });
  env.form.dispatch('focusin');
  env.form.dispatch('pointerenter');
  env.retry.dispatch('click');
  assert.equal(env.head.children.length, 0);
  assert.equal(env.timers.size, 0);
});

test('CAPTCHA recovery offers accessible status and a phone alternative', () => {
  const html = fs.readFileSync(path.join(root, 'contact/index.html'), 'utf8');
  const recovery = html.match(/<div class="captcha-recovery"[\s\S]*?<\/div>/)?.[0] || '';
  assert.match(recovery, /id="captcha-recovery" hidden/);
  assert.match(recovery, /id="captcha-load-status" role="status"/);
  assert.match(recovery, /type="button"[^>]+id="captcha-retry"/);
  assert.match(recovery, /href="tel:\+13124397500"/);
});

test('contact submit labels meet normal-text contrast on normal and hover gradients', () => {
  const html = fs.readFileSync(path.join(root, 'contact/index.html'), 'utf8');
  const finalStyle = html.match(/<style id="contact-form-final-cleanup">([\s\S]*?)<\/style>/)?.[1] || '';
  const normal = finalStyle.match(/\.booking-form-submit\s*\{([^}]+)\}/)?.[1] || '';
  const hover = finalStyle.match(/\.booking-form-submit:hover\s*\{([^}]+)\}/)?.[1] || '';
  const colorPattern = /(?:^|[;\n])\s*color:\s*#([a-f\d]{6})/i;
  const normalColor = normal.match(colorPattern)?.[1];
  assert.equal(normalColor?.toLowerCase(), '111827');
  function luminance(hex) {
    const [r, g, b] = hex.match(/../g).map(value => parseInt(value, 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return r * 0.2126 + g * 0.7152 + b * 0.0722;
  }
  for (const [state, rule] of [['normal', normal], ['hover', hover]]) {
    const color = rule.match(colorPattern)?.[1] || normalColor;
    const gradient = rule.match(/background:\s*linear-gradient\(([^;]+)\)/)?.[1] || '';
    const backgrounds = [...gradient.matchAll(/#([a-f\d]{6})/gi)].map(match => match[1]);
    assert.equal(backgrounds.length, 2, state + ' keeps the established orange gradient');
    for (const background of backgrounds) {
      const values = [luminance(color), luminance(background)].sort((a, b) => a - b);
      assert.ok((values[1] + 0.05) / (values[0] + 0.05) >= 4.5, state + ' #' + background + ' text contrast');
    }
  }
});

test('network landing cooldown works with denied, malformed, or future storage', () => {
  for (const localStorage of [storage({}, true), storage({ denali_wifi_last_submit: 'corrupt' }), storage({ denali_wifi_last_submit: '999999999999999' })]) {
    const env = environment({ localStorage });
    Object.assign(env.context, { localStorage, lastSuccessfulSubmitAt: 0, COOLDOWN_MS: 45000 });
    vm.runInContext(namedFunction('landing/network-consultation/index.html', 'canSubmitAgain'), env.context);
    vm.runInContext(namedFunction('landing/network-consultation/index.html', 'rememberSubmitTime'), env.context);
    assert.equal(env.context.canSubmitAgain(), true);
    env.context.rememberSubmitTime();
    assert.equal(env.context.canSubmitAgain(), false);
    env.advance(45000);
    assert.equal(env.context.canSubmitAgain(), true);
  }
});

for (const relative of ['contact/index.html', 'landing/network-consultation/index.html']) {
  test(`${relative} still sends a validated inquiry with optional support missing`, async () => {
    for (const accepted of [true, false]) {
      const env = environment({ denied: true, fetch: async () => ({ ok: accepted, json: async () => ({ success: true }) }) });
      delete env.window.denaliLeads;
      Object.assign(env.context, {
        fetch: env.window.fetch, FormData: env.window.FormData, AbortController,
        clearTimeout: env.window.clearTimeout
      });
      vm.runInContext(inquirySender(relative), env.context);
      const result = await env.context.sendValidatedInquiry(env.form({ email: 'customer@example.test' }));
      assert.equal(result.success, accepted);
      assert.equal(env.requests.length, 1);
      assert.equal(env.requests[0].url, 'https://api.web3forms.com/submit');
      assert.equal(env.requests[0].request.body.get('email'), 'customer@example.test');
      assert.equal(env.leadEvents().length, 0);
      assert.equal(env.timers.size, 0);
    }
  });
}

test('contact fallback keeps the takeover request and a fresh ID per attempt without tracking', async () => {
  const env = environment({ denied: true, url: 'https://denalitechs.com/contact/?source=takeover&utm_source=unused#booking' });
  delete env.window.denaliLeads;
  Object.assign(env.context, { fetch: env.window.fetch, FormData: env.window.FormData, AbortController, clearTimeout: env.window.clearTimeout });
  vm.runInContext(inquirySender(), env.context);
  const fields = {
    service_type: 'Existing System Help / Not Sure',
    project_details: 'Changed internet providers. Phone app stopped working. Wall controls still work.'
  };
  const form = env.form({ ...fields, submission_id: 'untrusted', source: 'untrusted', referrer: 'https://example.test/' });
  for (const attempt of [1, 2]) {
    await env.context.sendValidatedInquiry(form);
    assert.equal(env.requests.length, attempt);
    const body = env.requests.at(-1).request.body;
    assert.equal(body.get('service_type'), fields.service_type);
    assert.equal(body.get('project_details'), fields.project_details);
    assert.equal(body.get('source'), 'takeover');
    assert.match(body.get('submission_id'), /^[a-f0-9-]{36}$/i);
    assert.equal(body.get('referrer'), null);
    assert.equal(body.get('utm_source'), null);
  }
  assert.notEqual(env.requests[0].request.body.get('submission_id'), env.requests[1].request.body.get('submission_id'));
  assert.deepEqual([env.window.dataLayer, env.window.uetq, env.meta, env.clarity], [[], [], [], []]);
});

test('contact fallback ignores ambiguous or unapproved sources and works without randomUUID', async () => {
  const env = environment();
  delete env.window.denaliLeads;
  delete env.window.crypto;
  Object.assign(env.context, { fetch: env.window.fetch, FormData: env.window.FormData, AbortController, clearTimeout: env.window.clearTimeout });
  vm.runInContext(inquirySender(), env.context);
  for (const query of [
    '', 'source=Example+Tester', 'source=person%40example.test', 'source=https%3A%2F%2Fexample.test', 'source=takeover&source=other',
    'source=blog-guide&guide=control4-vs-urc-comparison', 'source=blog-guide&guide=unknown',
    'source=blog-guide&guide=person%40example.test', 'source=blog-guide&guide=control4-remote-review&guide=other',
    'source=blog-guide&guide=control4-remote-review&source=other', 'source=control4-remote-review&guide=control4-neeo-remote-review',
    'source=blog-guide&guide=control4-halo-button-remote-review&planner=existing',
    'source=urc-programming-chicago&service=URC+Remote+%2F+Programming&guide=other',
    'source=urc-programming-chicago&service=URC+Remote+%2F+Programming&guide=urc-mx-990-review&guide=other',
    'source=urc-programming-chicago&service=URC+Remote+%2F+Programming&guide=urc-mx-990-review&source=other',
    'source=urc-programming-chicago&service=URC+Remote+%2F+Programming&guide=urc-mx-990-review&planner=existing',
    'source=urc-programming-chicago&service=URC+Remote+%2F+Programming&guide=urc-mx-990-review&service=other',
    'source=site-navigation&service=other&guide=urc-mx-990-review',
    'source=other&service=URC+Remote+%2F+Programming&guide=urc-remote-programming-guide'
  ]) {
    env.window.location.search = query;
    await env.context.sendValidatedInquiry(env.form({ source: 'takeover', guide: 'stale' }));
    const body = env.requests.at(-1).request.body;
    assert.equal(body.get('source'), null);
    assert.equal(body.get('guide'), null);
    assert.match(body.get('submission_id'), /^lead-[a-z0-9]+-[a-z0-9]+$/);
  }
});

test('Sonos referrals survive a blocked helper without overwriting service or visit preferences', async () => {
  const service = 'Sonos / Whole-Home Audio';
  const query = '&service=' + encodeURIComponent(service);
  const installer = 'sonos-installer-chicago';
  const routes = [['/contact/?source=site-navigation' + query + '#booking', 'site-navigation', null]];
  for (const slug of [installer, 'whole-home-audio-sonos-vs-traditional',
    'triad-sa1-streaming-amplifier-guide', 'episode-surroundscape-landscape-speaker-guide']) {
    const page = slug === installer ? slug : 'blogs/' + slug;
    const html = fs.readFileSync(path.join(root, page, 'index.html'), 'utf8');
    const links = [...html.matchAll(/href="(\/contact\/[^"]+)"/g)]
      .map(m => m[1].replaceAll('&amp;', '&')).filter(href => href.includes(query));
    assert.ok(links.length, page);
    for (const href of new Set(links)) {
      routes.push([href, slug === installer ? installer : 'blog-guide', slug === installer ? null : slug]);
    }
  }

  async function check(href, fallback, source, guide, selected, visit) {
    const env = environment({ url: 'https://denalitechs.com' + href, denied: true });
    if (fallback) delete env.window.denaliLeads;
    Object.assign(env.context, { fetch: env.window.fetch, FormData: env.window.FormData, AbortController,
      clearTimeout: env.window.clearTimeout, leadDetails: details });
    vm.runInContext(inquirySender(), env.context);
    const form = env.form({ service_type: selected, visit_request: visit, source: 'stale', guide: 'stale' });
    await env.context.sendValidatedInquiry(form);
    assert.equal(env.requests.length, 1);
    const body = env.requests[0].request.body;
    assert.equal(body.get('source'), source, href);
    assert.equal(body.get('guide'), guide, href);
    assert.equal(body.get('service_type'), selected);
    assert.equal(body.get('visit_request'), visit);
    assert.ok(body.get('submission_id'));
    if (fallback) assert.deepEqual([env.window.dataLayer, env.window.uetq, env.meta, env.clarity], [[], [], [], []]);
  }

  for (const [href, source, guide] of routes) {
    for (const fallback of [false, true]) {
      await check(href, fallback, source, guide, service, '');
      await check(href, fallback, source, guide, 'WiFi & Networking', 'Morning visit requested');
    }
  }
  for (const params of ['source=unknown' + query, 'source=' + installer + '&service=other',
    'source=' + installer + query + '&source=site-navigation', 'source=' + installer + query + query,
    'source=' + installer + query + '&planner=1', 'source=' + installer + query + '&guide=unknown',
    'source=blog-guide' + query + '&guide=unknown',
    'source=blog-guide' + query + '&guide=whole-home-audio-sonos-vs-traditional&guide=other']) {
    await check('/contact/?' + params, true, null, null, service, 'Afternoon visit requested');
  }
});

test('Control4 article links keep the immediate source and guide on the primary and fallback paths', async () => {
  for (const slug of ['control4-halo-button-remote-review', 'control4-climate-control-system-guide',
    'control4-x4-homeowner-guide', 'control4-neeo-remote-review', 'control4-remote-review']) {
    const html = fs.readFileSync(path.join(root, 'blogs', slug, 'index.html'), 'utf8');
    const href = html.match(/href="(\/contact\/[^"]*)"/)[1].replaceAll('&amp;', '&');
    const expected = ['control4-remote-review', 'control4-neeo-remote-review'].includes(slug) ? slug : 'blog-guide';
    for (const fallback of [false, true]) {
      const env = environment({ url: 'https://denalitechs.com' + href, denied: true });
      if (fallback) delete env.window.denaliLeads;
      Object.assign(env.context, { fetch: env.window.fetch, FormData: env.window.FormData, AbortController,
        clearTimeout: env.window.clearTimeout, leadDetails: details });
      vm.runInContext(inquirySender(), env.context);
      const form = env.form({ service_type: 'WiFi & Networking', source: 'stale', guide: 'stale' });
      await env.context.sendValidatedInquiry(form);
      assert.equal(env.requests.length, 1);
      const body = env.requests[0].request.body;
      assert.equal(body.get('source'), expected);
      assert.equal(body.get('guide'), slug);
      assert.equal(body.get('service_type'), 'WiFi & Networking', 'honor a manual edit');
      assert.ok(body.get('submission_id'));
      if (fallback) assert.deepEqual([env.window.dataLayer, env.window.uetq, env.meta, env.clarity], [[], [], [], []]);
    }
  }
});

test('URC service requests carry only the current approved guide to the editable form', async () => {
  const service = 'URC Remote / Programming';
  const base = 'https://denalitechs.com';
  const page = 'urc-programming-chicago/index.html';
  const script = namedFunction(page, 'keepUrcGuide');
  const requests = [...fs.readFileSync(path.join(root, page), 'utf8')
    .matchAll(/href="([^"]+)">Request Service<\/a>/g)].map(m => m[1].replaceAll('&amp;', '&'));
  assert.equal(requests.length, 3);
  const plan = '/contact/?source=site-navigation&service=' + encodeURIComponent(service) + '#booking';
  const routes = [...requests, plan, '/contact/', plan.replace('URC', 'other')];
  function follow(search) {
    const links = routes.map(href => ({ href: new URL(href, base).href }));
    vm.runInNewContext(script + '\nkeepUrcGuide()', {
      URL, URLSearchParams, window: {location: {search}}, document: {querySelectorAll: () => links}
    });
    return links.map(a => new URL(a.href, base));
  }
  for (const slug of ['urc-remote-programming-guide', 'urc-mx-990-review']) {
    const html = fs.readFileSync(path.join(root, 'blogs', slug, 'index.html'), 'utf8');
    const article = new URL(html.match(/href="(\/urc-programming-chicago\/\?[^"]+)"/)[1].replaceAll('&amp;', '&'), base);
    const urls = follow(article.search + '&utm_source=unused&note=ignore');
    for (const [i, url] of urls.entries()) {
      const expected = new URL(routes[i], base);
      if (i < 4) expected.searchParams.set('guide', slug);
      assert.equal(url.href, expected.href);
    }
    for (const url of [urls[0], urls[3]]) {
      const env = environment({ url: url.href, denied: true });
      delete env.window.denaliLeads;
      Object.assign(env.context, { fetch: env.window.fetch, FormData: env.window.FormData, AbortController, clearTimeout: env.window.clearTimeout });
      vm.runInContext(inquirySender(), env.context);
      await env.context.sendValidatedInquiry(env.form({service_type: 'WiFi & Networking', guide: 'stale'}));
      const body = env.requests[0].request.body;
      assert.equal(body.get('service_type'), 'WiFi & Networking');
      assert.equal(body.get('source'), url.searchParams.get('source'));
      assert.equal(body.get('guide'), slug);
      assert.ok(body.get('submission_id'));
      assert.deepEqual([env.window.dataLayer, env.window.uetq, env.meta, env.clarity], [[], [], [], []]);
    }
  }
  const query = '?source=blog-guide&guide=urc-mx-990-review';
  for (const search of ['', '?source=blog-guide&guide=unknown', '?source=other&guide=urc-mx-990-review',
    query + '&guide=other', query + '&source=other', query + '&planner=existing']) {
    assert.deepEqual(follow(search).map(u => u.href), routes.map(href => new URL(href, base).href));
  }
});

test('direct and repeated thank-you loads emit no conversion', () => {
  const sharedSession = storage();
  for (let visit = 0; visit < 2; visit += 1) {
    const env = environment({ url: 'https://denalitechs.com/thank-you/', sessionStorage: sharedSession });
    for (const script of inlineScripts('thank-you/index.html')) vm.runInContext(script, env.context);
    for (const callback of env.events.window.load || []) callback();
    assert.equal(env.leadEvents().length, 0);
    assert.equal(env.meta.filter(value => value[1] === 'Lead').length, 0);
    assert.equal(env.window.uetq.filter(value => value === 'generate_lead').length, 0);
  }
});

test('edited inline scripts parse; required email and delivery routing remain intact', () => {
  for (const relative of ['contact/index.html', 'landing/network-consultation/index.html', 'thank-you/index.html']) {
    for (const script of inlineScripts(relative)) assert.doesNotThrow(() => new vm.Script(script));
  }
  const contact = fs.readFileSync(path.join(root, 'contact/index.html'), 'utf8');
  assert.match(contact, /id="booking-email"[^>]*required/);
  assert.match(contact, /id="booking-form" action="https:\/\/api\.web3forms\.com\/submit"/);
  assert.match(contact, /window\.location\.href = '\/thank-you\/'/);
  for (const preference of ['Email', 'Text message', 'Phone call']) {
    assert.ok(contact.includes(`<option value="${preference}">${preference}</option>`));
  }
  const landing = fs.readFileSync(path.join(root, 'landing/network-consultation/index.html'), 'utf8');
  assert.match(landing, /href="#consultation-form">Describe Your Project<\/a>/);
  assert.ok(!landing.includes('>Send Photos</a>'));
  for (const relative of ['contact/index.html', 'landing/network-consultation/index.html', 'thank-you/index.html', 'assets/js/planning-contact.js', 'assets/js/inquiry-support.js']) {
    const content = fs.readFileSync(path.join(root, relative), 'utf8');
    assert.doesNotMatch(content, /whatsapp|wa\.me/i, relative);
  }
});
