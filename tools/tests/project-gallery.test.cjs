const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.resolve(__dirname, '../../projects/index.html'), 'utf8');

test('project dialog and all gallery triggers are keyboard controls', () => {
  assert.match(html, /<dialog [^>]*id="projectModal" aria-labelledby="modalTitle">/);
  assert.match(html, /<button [^>]*id="modalClose" aria-label="Close project"/);
  assert.equal((html.match(/<button [^>]*class="project-open" aria-haspopup="dialog" aria-controls="projectModal"/g) || []).length,
    (html.match(/class="project-card"/g) || []).length);
  assert.match(html, />Control4 Neeo Remote<\/button>/);
  assert.doesNotMatch(html, /Control4 Neo\b/);
});

test('filtered gallery wraps in both directions and keeps image, alt and caption together', () => {
  const el = () => ({
    classList: { toggle() {} },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, handle) { this[name] = handle; },
    focus() { this.focused = true; }
  });
  const fields = {};
  const filters = [...html.matchAll(/data-filter="([^"]+)"/g)].map(([, filter]) => ({ ...el(), dataset: { filter } }));
  const cards = [...html.matchAll(/data-category="([^"]+)" data-id="([^"]+)"/g)].map(([, category, id]) => {
    const parts = { '.project-image': { currentSrc: id + '.webp', alt: id + ' photo' },
      '.project-title': { textContent: id }, '.project-open': el() };
    return { dataset: { category, id }, querySelector: selector => parts[selector] };
  });
  const document = {
    body: { style: {} },
    getElementById: id => fields[id] ||= el(),
    querySelector: () => filters[0],
    querySelectorAll: selector => selector === '.filter-btn' ? filters : cards
  };
  const modal = document.getElementById('projectModal');
  Object.assign(modal, { showModal() {}, querySelector: () => ({}) });
  const script = html.slice(html.indexOf('// Project Filtering'), html.lastIndexOf('});'));
  vm.runInNewContext(script, { document });
  const automation = filters.find(button => button.dataset.filter === 'automation');
  automation.click();
  assert.equal(automation['aria-pressed'], 'true');
  const opener = cards.find(card => card.dataset.id === 'thermostat').querySelector('.project-open');
  opener.click();
  assert.equal(fields.modalPosition.textContent, '3 of 3');
  modal.keydown({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(fields.modalTitle.textContent, 'control4-neo');
  assert.equal(fields.modalImage.src, 'control4-neo.webp');
  assert.equal(fields.modalImage.alt, 'control4-neo photo');
  assert.match(fields.modalDescription.textContent, /Neeo/);
  fields.modalPrevious.click();
  assert.equal(fields.modalTitle.textContent, 'thermostat');
  modal.touchstart({ touches: [{clientX: 190, clientY: 130}] });
  modal.touchend({ changedTouches: [{clientX: 70, clientY: 140}] });
  assert.equal(fields.modalPosition.textContent, '1 of 3');
  fields.modalNext.click();
  assert.equal(fields.modalTitle.textContent, 'control4-remote');
  modal.close();
  assert.equal(opener.focused, true);
  assert.equal(document.body.style.overflow, undefined);
});
