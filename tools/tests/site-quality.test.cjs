const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('existing rack and panel projects lead to cleanup, not a prewire article', () => {
  const projects = read('projects/index.html');
  const services = read('services/index.html');
  for (const id of ['structured-wiring-project', 'structured-wiring-transformation']) {
    const card = projects.split('id="' + id + '"')[1]?.split('</article>')[0];
    assert.ok(card?.includes('href="/services/#rack-cleanup"'), id);
  }
  const tiles = services.split('svc-foundation-points"')[1].split('</nav>')[0];
  assert.ok(tiles.includes('href="#rack-cleanup"'));
  const section = services.split('id="rack-cleanup"')[1].split('</section>')[0];
  for (const slug of ['av-rack-size-guide', 'wirepath-structured-wiring-prewire-guide']) {
    assert.ok(section.includes('href="/blogs/' + slug + '/"'));
    assert.ok(fs.existsSync(path.join(root, 'blogs', slug, 'index.html')));
  }
  const href = section.match(/href="(\/contact\/[^"]+)"/)[1].replaceAll('&amp;', '&');
  const link = new URL(href, 'https://denalitechs.com');
  assert.equal(link.pathname + link.hash, '/contact/#booking');
  assert.equal(link.searchParams.get('source'), 'rack-cleanup');
  const service = link.searchParams.get('service');
  assert.equal(service, 'AV rack & panel cleanup');
  assert.ok(read('contact/index.html').replaceAll('&amp;', '&').includes('<option value="' + service + '">'));
});

function buildNavigationForTest(legacyListener = false) {
  class Element {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.attributes = {};
      this.listeners = {};
      const classes = new Set();
      this.classList = {
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        contains: name => classes.has(name),
        toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name)
      };
    }
    appendChild(child) { this.children.push(child); }
    querySelector(tag) { return this.children.map(child => child.tagName === tag ? child : child.querySelector(tag)).find(Boolean); }
    contains(el) { return this === el || this.children.some(child => child.contains(el)); }
    focus() { document.activeElement = this; }
    setAttribute(name, value) { this.attributes[name] = value; }
    getAttribute(name) { return this.attributes[name]; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
  }
  let breakpointListener;
  const query = { matches: true };
  query[legacyListener ? 'addListener' : 'addEventListener'] = (...args) => { breakpointListener = args.at(-1); };
  const document = {
    body: new Element('body'),
    createElement: tag => new Element(tag),
    listeners: {},
    addEventListener(name, callback) { this.listeners[name] = callback; }
  };
  const source = read('assets/js/site-chrome.js');
  const functions = source.slice(source.indexOf('  function makeElement'), source.indexOf('  function appendFooterColumn'));
  const header = vm.runInNewContext(functions + '; buildHeader();', {
    document,
    window: { location: { pathname: '/', origin: 'https://denalitechs.com' }, matchMedia: () => query },
    URL,
    navItems: [{ label: 'Home', href: '/' }],
    projectPlanHref: '/contact/?source=site-navigation#booking',
    navigationLogo: '/Video/Denali-Tech-Logo-144.webp'
  });
  const controls = header.children[0].children;
  const button = controls.find(child => child.tagName === 'button');
  const links = controls.find(child => child.tagName === 'ul');
  return { document, header, button, links, controls, query, resize: () => breakpointListener() };
}

test('mobile menu precedes its links in tab order and restores focus on Escape only while open', () => {
  const { document, button, links, controls } = buildNavigationForTest();
  assert.equal(controls.indexOf(button) + 1, controls.indexOf(links));
  assert.equal(button.getAttribute('aria-controls'), links.id);
  button.listeners.click();
  const link = links.children[0].children[0];
  link.focus();
  document.listeners.focusin({ target: link });
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  document.listeners.keydown({ key: 'Escape' });
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, button);
  assert.equal(document.body.classList.contains('dt-site-menu-lock'), false);
  button.listeners.click();
  document.body.focus();
  document.listeners.focusin({ target: document.body });
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(document.body.classList.contains('dt-site-menu-lock'), false);
  document.listeners.keydown({ key: 'Escape' });
  assert.equal(document.activeElement, document.body, 'Escape must not steal focus from the page');
});

test('skip link is first, targets the current page and keeps an existing article anchor', () => {
  const source = read('assets/js/site-chrome.js');
  const code = source.slice(source.indexOf('    var mainContent ='), source.indexOf('    document.body.appendChild(buildFooter())'));
  for (const existing of [true, false]) {
    const main = {
      id: existing ? 'article' : '',
      hasAttribute: () => false,
      setAttribute(name, value) { this[name] = value; }
    };
    const link = existing ? { textContent: 'Skip to article' } : null;
    const header = {};
    const children = [header];
    vm.runInNewContext(code, {
      header,
      makeElement: (tag, className, textContent) => ({ tag, className, textContent }),
      document: {
        querySelector: selector => selector === 'main' ? main : link,
        body: { insertBefore: (el, before) => children.splice(children.indexOf(before), 0, el) }
      },
      window: { location: { pathname: '/blogs/example/', search: '?source=guide' } }
    });
    assert.equal(children[1], header);
    assert.equal(main.tabindex, '-1');
    assert.equal(children[0].href, '/blogs/example/?source=guide#' + (existing ? 'article' : 'dt-main-content'));
    if (existing) assert.equal(children[0], link);
    else assert.equal(children[0].textContent, 'Skip to main content');
  }
});

for (const legacyListener of [false, true]) {
  test(`header keeps keyboard focus on a visible control across layouts (${legacyListener ? 'legacy' : 'modern'} listener)`, () => {
    const { button, controls, document, header, links, query, resize } = buildNavigationForTest(legacyListener);
    const home = links.children[0].children[0];
    const mobilePlan = links.children[1].children[0];
    const desktopPlan = controls.at(-1);
    const field = document.createElement('input');
    function cross(target, mobile, expected, blurFirst = false) {
      target.focus();
      query.matches = mobile;
      if (blurFirst) {
        document.body.focus();
        header.children[0].listeners.focusout?.({ target, relatedTarget: null });
      }
      resize();
      assert.equal(document.activeElement, expected, target.className || target.tagName);
      assert.equal(button.getAttribute('aria-expanded'), 'false');
      assert.equal(document.body.classList.contains('dt-site-menu-lock'), false);
    }
    button.listeners.click();
    cross(mobilePlan, false, desktopPlan);
    cross(desktopPlan, true, button, true);
    cross(button, false, home);
    cross(home, true, button);
    button.listeners.click();
    cross(home, false, home);
    cross(desktopPlan, true, button);
    button.listeners.click();
    cross(mobilePlan, false, desktopPlan, true);
    cross(field, true, field);
    cross(field, false, field);
  });

  test(`navigation unlocks scrolling when an open mobile menu becomes desktop (${legacyListener ? 'legacy' : 'modern'} listener)`, () => {
    const nav = buildNavigationForTest(legacyListener);
    nav.button.listeners.click();
    assert.equal(nav.document.body.classList.contains('dt-site-menu-lock'), true);
    assert.equal(nav.header.classList.contains('dt-menu-open'), true);
    assert.equal(nav.button.getAttribute('aria-expanded'), 'true');
    nav.query.matches = false;
    nav.resize();
    assert.equal(nav.document.body.classList.contains('dt-site-menu-lock'), false);
    assert.equal(nav.header.classList.contains('dt-menu-open'), false);
    assert.equal(nav.button.getAttribute('aria-expanded'), 'false');
    assert.equal(nav.button.getAttribute('aria-label'), 'Open navigation menu');
    nav.query.matches = true;
    nav.resize();
    assert.equal(nav.document.body.classList.contains('dt-site-menu-lock'), false);
    assert.equal(nav.button.getAttribute('aria-expanded'), 'false');
    nav.button.listeners.click();
    assert.equal(nav.button.getAttribute('aria-expanded'), 'true');
  });
}

test('contact preference stays in natural keyboard order between location and service', () => {
  const html = read('contact/index.html');
  const location = html.indexOf('id="booking-location"');
  const preference = html.indexOf('id="booking-contact-preference"');
  const service = html.indexOf('id="booking-service"');
  assert.ok(location > 0 && location < preference && preference < service);
  assert.doesNotMatch(html, /formSteps\.forEach/);
  assert.doesNotMatch(html, /lastField\?\.addEventListener\('keydown'/);
});

test('contact page offers a real call link before form entry', () => {
  const html = read('contact/index.html');
  const call = html.indexOf('<p class="contact-call-option"><a href="tel:+13124397500">');
  assert.ok(call > html.indexOf('id="booking"') && call < html.indexOf('id="booking-form"'));
  assert.match(html, /\.contact-call-option a\s*\{[^}]*min-height: 44px/);
});

test('network product visuals preserve the whole product rather than cover-cropping', () => {
  const html = read('residential-wifi-network/index.html');
  const imageStyle = html.match(/\.asset-strip img\s*\{([^}]+)\}/)?.[1];
  assert.match(imageStyle, /object-fit:\s*contain/);
  assert.match(imageStyle, /height:\s*auto/);
  assert.match(html, /arakhnis-network-overview-header\.png[^>]+width="1025" height="400"/);
  assert.match(html, /snapav-wattbox-800-ipvm-power-management\.jpg[^>]+width="1000" height="311"/);
});

test('projects content has one main landmark and keeps the modal outside it', () => {
  const html = read('projects/index.html');
  assert.equal((html.match(/<main\b/g) || []).length, 1);
  assert.equal((html.match(/<\/main>/g) || []).length, 1);
  assert.ok(html.indexOf('<main id="main-content">') < html.indexOf('<h1>Real Project Work</h1>'));
  assert.ok(html.indexOf('</main>') < html.indexOf('id="projectModal"'));
});

test('rack illustrations use existing high-resolution assets with accurate labels', () => {
  const binary = read('blogs/binary-video-distribution-hdmi-matrix-guide/index.html');
  const strong = read('blogs/strong-av-rack-mounting-guide/index.html');
  assert.match(binary, /strong-rack-cables-1100\.jpg[^>]+width="1100" height="733"/);
  assert.match(binary, /Cable-management example\./);
  assert.match(strong, /strong-fs-27u-hq-navy\.webp[^>]+alt="Strong FS 27U enclosed equipment rack"/);
});

test('620 power specification links to the exact model datasheet', () => {
  const html = read('blogs/araknis-network-switch-comparison/index.html');
  assert.match(html, /620-Series%20L3-Managed-Multi-Gigabit%20PoE_Switch-Data%20Sheets_092223\.pdf/);
  assert.match(html, /specifies 240W for the 8-port model and 720W for the 24-port model/);
});

test('shared orange CTA labels meet normal-text contrast at both gradient ends', () => {
  const css = read('assets/css/site-chrome.css');
  for (const selector of [/\.dt-site-cta\s*\{([^}]+)\}/, /\.dt-site-cta:focus-visible\s*\{([^}]+)\}/, /\.dt-site-nav-links \.dt-site-mobile-cta\s*\{([^}]*color:[^}]+)\}/]) {
    assert.match(css.match(selector)?.[1] || '', /color:\s*#111827\s*!important/);
  }
  const luminance = hex => {
    const [r, g, b] = hex.match(/../g).map(value => parseInt(value, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return r * 0.2126 + g * 0.7152 + b * 0.0722;
  };
  const text = luminance('111827');
  for (const background of ['f97316', 'ea580c']) assert.ok((luminance(background) + 0.05) / (text + 0.05) >= 4.5);
});
