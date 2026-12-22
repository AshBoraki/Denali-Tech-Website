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

test('a guide hint never takes priority over a planner, explicit selection, or restored value', () => {
  const query = '?source=blog-guide&guide=' + guides[0];
  assert.equal(selection(query + '&planner=existing'), '');
  assert.equal(selection(query + '&service=WiFi%20%26%20Networking'), 'WiFi & Networking');
  assert.equal(selection(query, 'Lutron Lighting / Shades'), 'Lutron Lighting / Shades');
  assert.equal(selection('?source=unrelated&guide=' + guides[0]), '');
  assert.equal(selection(query + '-different'), '');
  assert.equal(selection(''), '');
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
