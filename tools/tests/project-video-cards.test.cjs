const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(root, 'projects/index.html'), 'utf8');
const collection = html.slice(html.indexOf('<div class="project-video-collection"'), html.indexOf('<!-- FILTER SECTION -->'));
const cards = [...collection.matchAll(/<article class="project-video-card"[^>]*>([\s\S]*?)<\/article>/g)].map(m => m[1]);

test('all four supporting video cards have concise balanced copy and a relevant guide', () => {
  assert.equal(cards.length, 4);
  for (const card of cards) {
    assert.equal((card.match(/<h3\b[^>]*>/g) || []).length, 1);
    const paragraphs = [...card.matchAll(/<p>([^<]+)<\/p>/g)];
    assert.equal(paragraphs.length, 1);
    const words = paragraphs[0][1].trim().split(/\s+/).length;
    assert.ok(words >= 14 && words <= 24, `Keep card summaries short: ${words} words`);
    const links = [...card.matchAll(/<a class="video-card-link" href="([^"]+)">([^<]+)<\/a>/g)];
    assert.equal(links.length, card.includes('id="compact-rack-project-title"') ? 2 : 1);
    assert.ok(fs.existsSync(path.join(root, links[0][1], 'index.html')), links[0][1]);
  }
});

test('the finished 15U rack links back to cleanup after its video and guide', () => {
  const services = fs.readFileSync(path.join(root, 'services/index.html'), 'utf8');
  const cleanup = services.split('id="rack-cleanup"')[1].split('</section>')[0];
  assert.ok(cleanup.includes('href="/projects/#compact-rack-project">See a finished AV rack</a>'));
  const card = collection.split('id="compact-rack-project"')[1].split('</article>')[0];
  assert.deepEqual([...card.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(m => m[1]), [
    'https://www.youtube.com/watch?v=VUuqk9xgQ98',
    '/blogs/sanus-15u-mini-rack-guide/',
    '/services/#rack-cleanup'
  ]);
  assert.ok(card.includes('href="/services/#rack-cleanup">Need help with an existing rack?</a>'));
  assert.equal(collection.split('href="/services/#rack-cleanup"').length - 1, 1);
});

test('rack guide links match the video in their card and outdoor link covers access points', () => {
  const routes = [
    '/blogs/araknis-access-point-model-comparison/',
    '/blogs/sanus-15u-mini-rack-guide/',
    '/blogs/middle-atlantic-av-rack-build-guide/',
    '/blogs/sanus-cfr2127-rack-guide/'
  ];
  cards.forEach((card, i) => {
    assert.ok(card.includes(`href="${routes[i]}"`));
    const target = fs.readFileSync(path.join(root, routes[i], 'index.html'), 'utf8');
    if (i === 0) assert.match(target, /Outdoor/);
    else assert.ok(target.includes(card.match(/data-video-id="([^"]+)"/)[1]));
  });
});

test('card layout aligns links without truncating the descriptions', () => {
  assert.match(html, /\.project-video-collection \.video-card-copy\s*\{[^}]*flex:\s*1;/);
  assert.match(html, /\.project-video-collection \.video-card-link\s*\{[^}]*min-height:\s*44px;[^}]*margin-top:\s*auto;/);
  assert.doesNotMatch(collection, /line-clamp|text-overflow/);
});

test('the three homepage projects have a focusable anchor on the matching video card', () => {
  const destinations = {
    'structured-wiring-project': 'c1XsFCtvaUI',
    'outdoor-wifi-project': 'oZtPCCqB3I4',
    'compact-rack-project': 'VUuqk9xgQ98'
  };
  for (const [id, video] of Object.entries(destinations)) {
    const marker = `id="${id}"`;
    assert.equal(html.split(marker).length - 1, 1);
    const cardStart = html.lastIndexOf('<article', html.indexOf(marker));
    const card = html.slice(cardStart, html.indexOf('</article>', cardStart));
    assert.ok(card.startsWith(`<article class="project-video-card" id="${id}" tabindex="-1" aria-labelledby="${id}-title">`));
    assert.ok(card.includes(`<h3 id="${id}-title">`));
    assert.ok(card.includes(`data-video-id="${video}"`));
  }
  assert.match(html, /\.project-video-card\[id\]\s*\{[^}]*scroll-margin-top:\s*calc\(var\(--header-height, 90px\) \+ 2rem\)/);
});
