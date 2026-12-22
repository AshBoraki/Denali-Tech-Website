const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const schemas = html => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
  .map(match => JSON.parse(match[1]));

test('city pages describe one public home base and separate service areas', () => {
  const home = schemas(read('index.html')).find(s => s['@type'].includes('LocalBusiness'));
  const cities = [...read('sitemap.xml').matchAll(/<loc>https:\/\/denalitechs\.com\/(services\/[^/]+\/)<\/loc>/g)];
  assert.ok(cities.length > 0);
  const areas = new Set();
  for (const [, dir] of cities) {
    const service = schemas(read(dir + 'index.html')).find(s => s['@type'] === 'Service');
    for (const key of ['@id', 'name', 'url', 'telephone', 'email', 'address']) {
      assert.deepEqual(service.provider[key], home[key], dir + key);
    }
    assert.equal(service.provider.address.addressLocality, 'Mount Prospect');
    assert.equal(service.areaServed['@type'], 'City');
    areas.add(service.areaServed.name);
  }
  assert.equal(areas.size, cities.length);
});

test('Sonos FAQ structured data matches visible answers', () => {
  const html = read('sonos-installer-chicago/index.html');
  const faq = schemas(html).find(s => s['@type'] === 'FAQPage');
  const visible = [...html.matchAll(/<li class="faq-item"><strong>(.*?)<\/strong><p>(.*?)<\/p>/g)];
  assert.ok(visible.length > 0);
  assert.deepEqual(faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), visible.map(m => m.slice(1)));
});

test('project video metadata references the embedded player or a real local video file', () => {
  for (const slug of [
    'araknis-access-point-placement-guide', 'mcintosh-bowers-wilkins-listening-room-guide',
    'mcintosh-mc452-salamander-cabinet-guide', 'plex-media-server-build-guide',
    'salamander-oslo-mc255-av-cabinet-guide'
  ]) {
    const html = read('blogs/' + slug + '/index.html');
    const video = schemas(html).find(s => s['@type'] === 'VideoObject');
    assert.ok(video.embedUrl || video.contentUrl, slug);
    if (video.embedUrl) assert.ok(html.includes('<iframe src="' + video.embedUrl + '"'), slug);
    if (video.contentUrl) {
      const source = html.match(/<source src="([^"]+)" type="video\/mp4"/);
      assert.ok(source, slug);
      assert.equal(video.contentUrl, new URL(source[1], 'https://denalitechs.com/blogs/' + slug + '/').href);
      assert.ok(fs.existsSync(path.join(root, new URL(video.contentUrl).pathname)), slug);
    }
  }
});
