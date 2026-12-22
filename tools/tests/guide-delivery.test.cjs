const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('keyboard-accessible FAQ answers and search metadata agree', () => {
  const html = read('faq.html');
  const markup = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => JSON.parse(m[1])).find(s => s['@type'] === 'FAQPage');
  const questions = new Map(markup.mainEntity.map(q => [q.name, q.acceptedAnswer.text]));
  const rows = [...html.matchAll(/<details class="faq-item"[^>]*>\s*<summary[^>]*>\s*<span>(.*?)<\/span>[\s\S]*?<\/summary>\s*<div class="faq-answer">\s*<p>(.*?)<\/p>/g)];
  assert.ok(rows.length >= 12);
  assert.equal(rows.length, questions.size);
  for (const [, question, answer] of rows) {
    assert.equal(questions.get(question), answer, question);
    questions.delete(question);
  }
});

test('optimized guide pictures keep original image fallbacks and lighter WebP sources', () => {
  const pages = read('sitemap.xml').matchAll(/<loc>https:\/\/denalitechs\.com\/(blogs\/[^/]+\/)<\/loc>/g);
  let pictures = 0;
  for (const [, dir] of pages) {
    const html = read(dir + 'index.html');
    const base = new URL(html.match(/<base href="([^"]*)"/)?.[1] || '', 'https://denalitechs.com/' + dir);
    const file = url => path.join(root, decodeURIComponent(new URL(url, base).pathname));
    for (const [, body] of html.matchAll(/<picture class="guide-image-sources">([\s\S]*?)<\/picture>/g)) {
      pictures++;
      const img = body.match(/<img\b[^>]+>/)[0];
      const original = file(img.match(/\bsrc="([^"]+)"/)[1]);
      const bytes = fs.statSync(original).size;
      assert.match(img, /\bwidth="\d+"/);
      assert.match(img, /\bheight="\d+"/);
      assert.ok(!img.includes('loading="lazy"') || !img.includes('fetchpriority="high"'), original);
      const sources = [...body.matchAll(/<source[^>]*type="image\/webp" srcset="([^"]+)"/g)];
      assert.ok(sources.length > 0, original);
      for (const [, source] of sources) {
        const data = fs.readFileSync(file(source));
        assert.equal(data.toString('ascii', 8, 12), 'WEBP', source);
        assert.ok(data.length < bytes, source);
      }
    }
  }
  assert.ok(pictures > 0);
});
