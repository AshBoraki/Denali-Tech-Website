(() => {
  'use strict';
  if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return;

  // A picture may serve a small preview on a phone. Keep the original for the
  // viewer, and never take over links to reviews or other destinations.
  const photos = [];
  const galleryOnly = document.currentScript?.hasAttribute('data-gallery-only');
  const candidates = document.querySelectorAll(galleryOnly
    ? '[data-product-gallery] figure img'
    : 'main img, body > section.wrap figure img');
  for (const img of candidates) {
    const link = img.closest('a');
    if (!img.alt.trim() || img.closest('button, [hidden]')) continue;
    const source = new URL(link ? link.href : img.src, document.baseURI);
    if (source.origin !== location.origin || !/\.(?:webp|png|jpe?g|avif)$/i.test(source.pathname)) continue;
    const trigger = link || img;
    if (!link) {
      img.setAttribute('role', 'button');
      img.tabIndex = 0;
      img.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          img.click();
        }
      });
    }
    trigger.setAttribute('aria-label', 'Enlarge photo: ' + img.alt);
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.classList.add('photo-trigger');
    const index = photos.length;
    photos.push({ url: source.href, label: img.alt, preview: img });
    trigger.addEventListener('click', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(index);
    });
  }
  if (!photos.length) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'photo-viewer';
  dialog.setAttribute('aria-label', 'Product photos');
  dialog.innerHTML = `
    <div class="pv-bar">
      <span class="pv-count"></span>
      <button type="button" class="pv-zoom" aria-pressed="false">Zoom in</button>
      <button type="button" class="pv-close" autofocus>Close</button>
    </div>
    <div class="pv-stage"><img alt=""></div>
    <div class="pv-nav">
      <button type="button" class="pv-back" aria-label="Previous photo">‹</button>
      <p aria-live="polite" aria-atomic="true"></p>
      <button type="button" class="pv-next" aria-label="Next photo">›</button>
    </div>`;
  document.body.append(dialog);
  const stage = dialog.querySelector('.pv-stage');
  const frame = stage.querySelector('img');
  const zoom = dialog.querySelector('.pv-zoom');
  const back = dialog.querySelector('.pv-back');
  const next = dialog.querySelector('.pv-next');
  let active = 0;
  if (photos.length === 1) back.hidden = next.hidden = true;

  function setZoom(enlarged) {
    stage.classList.toggle('pv-zoomed', enlarged);
    zoom.setAttribute('aria-pressed', String(enlarged));
    zoom.textContent = enlarged ? 'Fit photo' : 'Zoom in';
    stage.tabIndex = enlarged ? 0 : -1;
    stage.scrollLeft = enlarged ? (stage.scrollWidth - stage.clientWidth) / 2 : 0;
    stage.scrollTop = enlarged ? (stage.scrollHeight - stage.clientHeight) / 2 : 0;
  }
  function show(index) {
    active = (index + photos.length) % photos.length;
    const item = photos[active];
    const count = (active + 1) + ' / ' + photos.length;
    dialog.querySelector('.pv-count').textContent = count;
    dialog.querySelector('.pv-nav p').textContent = item.label;
    const filename = new URL(item.url).pathname.split('/').pop();
    stage.classList.toggle('pv-upright', !!item.preview.closest('figure.upright'));
    stage.classList.toggle('pv-tabletop', filename.startsWith('control4-t4-tabletop-') || !!item.preview.closest('figure.tabletop'));
    // These square catalog files have transparent space above and below the unit.
    stage.style.setProperty('--pv-inset', {
      't5-11-black-front.webp': '17%',
      't5-11-black-rear.webp': '17%',
      't5-11-black-angle.webp': '9%',
      't5-8-white-angle.webp': '9%'
    }[filename] || (item.preview.closest('figure.wide') ? '30%' : '0%'));
    frame.alt = item.label;
    frame.src = item.url;
    setZoom(false);
  }
  function open(index) {
    dialog.showModal();
    show(index);
  }
  frame.addEventListener('error', () => {
    const fallback = photos[active].preview.currentSrc;
    if (fallback && fallback !== frame.src) frame.src = fallback;
  });
  dialog.querySelector('.pv-close').addEventListener('click', () => dialog.close());
  back.addEventListener('click', () => show(active - 1));
  next.addEventListener('click', () => show(active + 1));
  zoom.addEventListener('click', () => setZoom(!stage.classList.contains('pv-zoomed')));
  frame.addEventListener('click', () => zoom.click());
  dialog.addEventListener('keydown', event => {
    if (stage.classList.contains('pv-zoomed')) return;
    if (event.key === 'ArrowLeft') show(active - 1);
    if (event.key === 'ArrowRight') show(active + 1);
  });

  // Swipe only in the fitted view. When zoomed, native scrolling moves the photo.
  let start;
  stage.addEventListener('touchstart', event => {
    start = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  stage.addEventListener('touchend', event => {
    if (!start || stage.classList.contains('pv-zoomed')) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - start.clientX;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(end.clientY - start.clientY) * 1.5) {
      show(active + (dx < 0 ? 1 : -1));
    }
    start = null;
  }, { passive: true });

  const title = document.querySelector('h1');
  if (!galleryOnly && title && photos.length > 1) {
    const launch = document.createElement('button');
    launch.type = 'button';
    launch.className = 'open-photos';
    launch.setAttribute('aria-haspopup', 'dialog');
    launch.innerHTML = '<svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 8V2h6m4 0h6v6M2 12v6h6m4 0h6v-6"/></svg>';
    launch.append('View ' + photos.length + ' photos');
    launch.addEventListener('click', () => open(0));
    title.after(launch);
  }
})();
