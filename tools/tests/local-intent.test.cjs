const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');
const contact = read('contact/index.html');
const code = contact.slice(contact.indexOf('const urlParams = new URLSearchParams(window.location.search);', contact.indexOf('// Pre-fill service type')), contact.indexOf('// Debounced validation'));
const guides = [
  'control4-smart-thermostat-guide',
  'control4-smart-lock-access-control-guide',
  'control4-connect-subscription-guide',
  'control4-halo-remote-review',
  'control4-t5-vs-t4-touchscreen-size-guide'
];

function selection(search, value = '') {
  const select = {value, options: [{value: 'WiFi & Networking', text: 'WiFi & Networking'}]};
  vm.runInNewContext(code, {
    window: {location: {search}}, URLSearchParams, setTimeout() {},
    document: {getElementById: id => id === 'booking-service' ? select : null}
  });
  return select.value;
}

test('the five Control4 guides still lead to booking with an editable service suggestion', () => {
  assert.ok(contact.includes('<option value="Control4 / Smart Home">'));
  for (const slug of guides) {
    const query = '?source=blog-guide&guide=' + slug;
    assert.ok(read('blogs/' + slug + '/index.html').replaceAll('&amp;', '&').includes('/contact/' + query + '#booking'));
    assert.equal(selection(query), 'Control4 / Smart Home');
  }
});

test('Control4 project requests keep their guide, original source and editable service', () => {
  for (const slug of [
    'control4-halo-button-remote-review',
    'control4-remote-review',
    'control4-x4-homeowner-guide',
    'control4-neeo-remote-review',
    'control4-chime-video-doorbell-planning-guide',
    'control4-climate-control-system-guide',
    'control4-intercom-anywhere-planning-guide',
    'control4-water-leak-detection-shutoff-guide',
    'control4-irrigation-landscape-automation-guide',
    'control4-heated-driveway-snow-melt-guide',
    'control4-generator-backup-power-planning-guide',
    'control4-indoor-air-quality-humidity-ventilation-guide',
    'control4-essential-lighting-controls-guide',
  ]) {
    const legacy = ['control4-remote-review', 'control4-neeo-remote-review'].includes(slug);
    const query = '?source=' + (legacy ? slug : 'blog-guide') + '&guide=' + slug;
    const article = read('blogs/' + slug + '/index.html').replaceAll('&amp;', '&');
    assert.ok(article.includes('href="/contact/' + query + '#booking"'), slug);
    assert.equal(selection(query), 'Control4 / Smart Home', slug);
    assert.equal(selection('?source=blog-guide&guide=' + slug), 'Control4 / Smart Home');
    assert.equal(selection(query, 'WiFi & Networking'), 'WiFi & Networking');
    assert.equal(selection(query + '&service=WiFi%20%26%20Networking'), 'WiFi & Networking');
    assert.equal(selection(query + '&planner=existing'), '');
    assert.equal(selection(query + '&guide=other'), '');
    assert.equal(selection(query + '&source=other'), '');
  }
});

test('comparisons, mixed trades and mismatched remote links never guess a platform', () => {
  for (const slug of [
    'control4-vs-urc-comparison',
    'control4-lighting-system-comparison',
    'motorized-shades-blinds-drapery-control4-guide',
    'control4-security-system-planning-guide',
    'lutron-homeworks-radiora3-control4-lighting-comparison',
  ]) {
    assert.ok(read('blogs/' + slug + '/index.html').includes('href="/contact/"'), slug);
    assert.equal(selection('?source=blog-guide&guide=' + slug), '');
  }
  assert.equal(selection('?source=control4-remote-review&guide=control4-neeo-remote-review'), '');
});

test('product guide suggestions match actual choices and are always editable', () => {
  for (const [slug, category] of [
    ['control4-chime-pro-video-doorbell-guide', 'Control4 / Smart Home'],
    ['lux-by-control4-keypad-guide', 'Control4 / Smart Home'],
    ['episode-whole-home-audio-planning-guide', 'Sonos / Whole-Home Audio'],
    ['luma-camera-model-comparison', 'Cameras & Security'],
    ['araknis-access-point-model-comparison', 'WiFi & Networking']
  ]) {
    const query = '?source=blog-guide&guide=' + slug;
    assert.ok(read('blogs/' + slug + '/index.html').replaceAll('&amp;', '&').includes('/contact/' + query + '#booking'));
    assert.ok(contact.replaceAll('&amp;', '&').includes('<option value="' + category + '">'));
    assert.equal(selection(query), category);
    assert.equal(selection(query, 'Existing System Help / Not Sure'), 'Existing System Help / Not Sure');
    assert.equal(selection(query + '&planner=1'), '');
    assert.equal(selection(query + '&service='), '');
  }
  assert.equal(selection('?source=blog-guide&guide=control4-vs-urc-comparison'), '');
  assert.equal(selection('?source=blog-guide&guide=constructor'), '');
});

test('a guide hint never takes priority over a planner, explicit selection, or restored value', () => {
  const query = '?source=blog-guide&guide=' + guides[0];
  assert.equal(selection(query + '&planner=existing'), '');
  assert.equal(selection(query + '&service=WiFi%20%26%20Networking'), 'WiFi & Networking');
  assert.equal(selection(query, 'Lutron Lighting / Shades'), 'Lutron Lighting / Shades');
  assert.equal(selection('?source=unrelated&guide=' + guides[0]), '');
  assert.equal(selection(query + '-different'), '');
  assert.equal(selection(''), '');
});

test('both rack cleanup routes submit the dedicated category and follow changes without writing project details', () => {
  const service = 'AV rack & panel cleanup';
  const generic = 'Existing System Help / Not Sure';
  const guide = '?source=blog-guide&guide=av-rack-wire-management-guide';
  const direct = '?source=rack-cleanup&service=' + encodeURIComponent(service);
  const legacy = '?source=rack-cleanup&service=' + encodeURIComponent(generic);
  for (const search of [guide, direct, legacy, '?service=' + encodeURIComponent(generic), guide + '&planner=existing']) {
    const listeners = {};
    const label = {};
    const option = {text: service, value: service};
    const select = {value: '', options: [option, {text: generic, value: generic}], addEventListener: (event, fn) => { listeners[event] = fn; }};
    const fields = {
      'booking-service': select,
      'booking-service-summary': {querySelector: () => label},
      'details-hint': {textContent: 'Default hint'},
      'booking-details': {value: 'Existing note'}
    };
    vm.runInNewContext(code, {
      window: {location: {hash: '#booking', search}, addEventListener: (event, fn) => { listeners[event] = fn; }},
      document: {getElementById: id => fields[id]}, URLSearchParams
    });
    const rack = search === guide || search === direct || search === legacy;
    assert.equal(select.value, search.includes('planner=') ? '' : rack ? service : generic);
    assert.equal(option.value, service);
    assert.equal(option.label, undefined);
    assert.equal(label.textContent, select.value);
    assert.equal(fields['details-hint'].textContent.includes('Leave cables connected'), rack);
    select.value = 'WiFi & Networking';
    listeners.change();
    assert.equal(label.textContent, select.value);
    assert.equal(fields['details-hint'].textContent, 'Default hint');
    select.value = service;
    listeners.pageshow();
    assert.equal(label.textContent, service);
    assert.equal(fields['booking-details'].value, 'Existing note');
  }
  assert.equal(selection(guide + '&service=WiFi%20%26%20Networking'), 'WiFi & Networking');
  assert.equal(selection(guide, 'Control4 / Smart Home'), 'Control4 / Smart Home');
});

test('both Services actions jump directly to an unselected project form', () => {
  const services = read('services/index.html');
  const actions = [...services.matchAll(/<a [^>]*href="([^"]+)">Start a Project Plan<\/a>/g)];
  assert.deepEqual(actions.map(m => m[1]), Array(2).fill('/contact/?source=services#booking'));
  assert.equal(selection('?source=services'), '');
  assert.match(contact, /id="booking"[^>]*tabindex="-1"/);
  assert.match(contact, /href="#booking-service" aria-label="Change service"/);
});

test('service summary follows the editable choice and never overrides a fragment scroll', () => {
  function visit(hash) {
    const listeners = {};
    const label = {};
    const summary = {hidden: true, querySelector: () => label};
    const select = {value: '', options: [{value: 'WiFi & Networking'}],
      addEventListener: (event, fn) => { listeners[event] = fn; }};
    const scrolls = [];
    const elements = {
      'booking-service': select, 'booking-service-summary': summary,
      booking: {scrollIntoView: options => scrolls.push(options.behavior)}
    };
    vm.runInNewContext(code, {
      window: {location: {hash, search: '?service=WiFi%20%26%20Networking'},
        addEventListener: (event, fn) => { listeners[event] = fn; }},
      document: {getElementById: id => elements[id]}, URLSearchParams
    });
    assert.equal(label.textContent, 'WiFi & Networking');
    assert.equal(summary.hidden, false);
    select.value = 'Control4 / Smart Home';
    listeners.change();
    assert.equal(label.textContent, select.value);
    select.value = '';
    listeners.pageshow();
    assert.equal(summary.hidden, true);
    return scrolls;
  }
  assert.deepEqual(visit('#booking'), []);
  assert.deepEqual(visit('#booking-service'), []);
  assert.deepEqual(visit(''), ['instant']);
});

test('dealer links give four different next steps and lead to existing local services', () => {
  const dealer = read('control4-installer-chicago/index.html');
  const next = [...dealer.matchAll(/<article class="intent-card">[\s\S]*?href="([^"]+)"/g)].map(m => m[1].split('?')[0]);
  assert.equal(new Set(next).size, 4);
  for (const dest of next) assert.ok(read(dest.slice(1) + 'index.html').includes('<h1'));
  for (const town of ['arlington-heights', 'niles', 'schaumburg']) {
    const local = 'services/' + town + '-smart-home/';
    assert.ok(dealer.includes('href="/' + local + '"'));
    const links = [...read(local + 'index.html').matchAll(/href="(\/contact\/\?source=[^"]+#booking)"/g)];
    assert.ok(links.length >= 1);
    for (const [, href] of links) {
      const service = new URL(href.replaceAll('&amp;', '&'), 'https://denalitechs.com').searchParams.get('service');
      assert.ok(service && contact.includes('<option value="' + service + '">'));
    }
  }
});
