const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.resolve(__dirname, '../../assets/js/blog-reader-tools.js'), 'utf8');

test('wide comparisons get a named tab stop and cue only while they scroll', () => {
  for (const isTable of [true, false]) {
    let resize, cue;
    const attributes = new Map();
    const wrapper = {
      scrollWidth: 620, clientWidth: 340, tagName: 'DIV',
      closest: () => ({querySelector: () => ({textContent: 'Room sizes'})}),
      hasAttribute: name => attributes.has(name),
      getAttribute: name => name === 'data-reader-comparison' && !isTable ? 'Cabinets' : null,
      setAttribute: (name, value) => attributes.set(name, value),
      removeAttribute: name => attributes.delete(name),
      set tabIndex(value) { attributes.set('tabindex', value); },
      classList: {toggle: (name, visible) => assert.equal(visible, wrapper.scrollWidth > wrapper.clientWidth)},
      before(node) { cue = node; }
    };
    const item = isTable ? { tagName: 'TABLE', parentElement: wrapper } : wrapper;
    const main = {querySelectorAll: s => s === 'h2' ? [] : [item]};
    const document = {
      readyState: 'complete',
      getElementById() {},
      createElement: () => ({setAttribute() {}}),
      querySelector: s => s === 'main' ? main : null,
      head: {appendChild() {}}
    };
    const window = {
      location: new URL('https://denalitechs.com/blogs/example/'),
      getComputedStyle: () => ({overflowX: 'auto'}),
      ResizeObserver: class { constructor(cb) { resize = cb; } observe() {} }
    };
    vm.runInNewContext(source, {document, window});
    assert.equal(attributes.get('tabindex'), 0);
    assert.equal(attributes.get('role'), 'region');
    assert.match(attributes.get('aria-label'), isTable ? /Room sizes/ : /Cabinets/);
    assert.equal(cue.hidden, false);
    wrapper.clientWidth = 640;
    resize();
    assert.equal(cue.hidden, true);
    assert.equal(attributes.size, 0);
    wrapper.clientWidth = 375;
    resize();
    assert.equal(attributes.get('tabindex'), 0);
  }
});

function buildGuide(href, readyState = 'complete') {
  const location = new URL(href);
  const base = new URL('/', location).href;
  const created = [];
  class Element {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.id = '';
      this.textContent = '';
      if (tag === 'details') this.open = false;
      this.classList = { add() {} };
      created.push(this);
    }
    appendChild(child) { this.children.push(child); }
    setAttribute(name, value) { this[name] = value; }
    closest() { return null; }
    set href(value) { this.rawHref = value; }
    get href() { return new URL(this.rawHref, base).href; }
  }
  const headings = ['1. Compare the complete proposal', 'Support & service'].map(text => {
    const heading = new Element('h2');
    heading.textContent = text;
    return heading;
  });
  headings[1].id = 'support & service';
  const main = {
    querySelectorAll(selector) {
      if (selector.includes(' > table')) return [];
      assert.equal(selector, 'h2');
      return headings;
    },
    insertBefore(guide, heading) {
      assert.equal(heading, headings[0]);
      this.guide = guide;
    }
  };
  headings.forEach(heading => { heading.parentNode = main; });
  let onReady;
  const document = {
    readyState,
    head: new Element('head'),
    getElementById(id) { return created.find(element => element.id === id); },
    createElement(tag) { return new Element(tag); },
    querySelector(selector) {
      return selector === 'main' ? main : created.find(element => element.className === selector.slice(1));
    },
    addEventListener(event, callback) {
      assert.equal(event, 'DOMContentLoaded');
      onReady = callback;
    }
  };
  vm.runInNewContext(source, { window: { location }, document });
  if (onReady) onReady();
  const nav = created.find(element => element.className === 'dt-blog-reader-links');
  assert.ok(nav, 'The reader guide must be generated');
  return { links: nav.children, headings, main };
}

for (const href of [
  'https://denalitechs.com/blogs/how-to-choose-smart-home-installer/',
  'https://denalitechs.com/blogs/how-to-choose-smart-home-installer/?review=ready#old-section',
  'https://denalitechs.com/blogs/how-to-choose-smart-home-installer/index.html?review=ready#old-section',
  'http://127.0.0.1:4203/blogs/how-to-choose-smart-home-installer/?preview=reader#old-section'
]) {
  test(`reader section links stay on the current article with a root base: ${href}`, () => {
    const { links, headings } = buildGuide(href);
    const current = new URL(href);
    assert.equal(links.length, headings.length);
    links.forEach((link, index) => {
      const target = new URL(link.href);
      assert.equal(target.origin, current.origin);
      assert.equal(target.pathname, current.pathname, 'Do not send the section link to the homepage via <base href="/">');
      assert.equal(target.search, current.search, 'Preserve the current article query');
      assert.equal(decodeURIComponent(target.hash.slice(1)), headings[index].id);
      assert.equal(link.textContent, headings[index].textContent);
    });
  });
}

test('reader section links also stay on the article when initialized after DOMContentLoaded', () => {
  const href = 'https://denalitechs.com/blogs/how-to-choose-smart-home-installer/?review=ready#old-section';
  const { links, main } = buildGuide(href, 'loading');
  assert.ok(main.guide);
  assert.equal(links[0].href, href.split('#')[0] + '#1-compare-the-complete-proposal');
});

test('reader navigation uses a closed native disclosure; the contact link is secondary', () => {
  const { main } = buildGuide('https://denalitechs.com/blogs/how-to-choose-smart-home-installer/');
  const guide = main.guide;
  assert.equal(guide.tagName, 'details');
  assert.equal(guide.open, false);
  assert.deepEqual(guide.children.map(child => child.tagName), ['summary', 'nav', 'a']);
  assert.equal(guide.children[0].textContent, 'Jump to a section');
  assert.equal(guide.children[1]['aria-label'], 'Article sections');
  assert.equal(guide.children[2].href, 'https://denalitechs.com/contact/?source=blog-guide&guide=how-to-choose-smart-home-installer#booking');
});
