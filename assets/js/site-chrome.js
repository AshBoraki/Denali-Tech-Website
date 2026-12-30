(function () {
  "use strict";

  var navigationLogo = "/Video/Denali-Tech-Logo-144.webp";
  var projectPlanHref = "/contact/?source=site-navigation#booking";
  var phoneHref = "tel:+13124397500";

  // Match the page's own inquiry buttons only on dedicated service pages.
  // Never carry arbitrary query parameters or a previous visit into a new plan.
  var pageService = {
    "/control4-installer-chicago/": "Control4 / Smart Home",
    "/smart-home-control/": "Control4 / Smart Home",
    "/urc-programming-chicago/": "URC Remote / Programming",
    "/home-theater-room/": "Home Theater / TV / AV",
    "/video-distribution/": "Home Theater / TV / AV",
    "/residential-wifi-network/": "WiFi & Networking",
    "/security-cameras/": "Cameras & Security",
    "/smart-lighting-shades/": "Lutron Lighting / Shades",
    "/sonos-installer-chicago/": "Sonos / Whole-Home Audio"
  }[normalizePath(window.location.pathname)];
  if (pageService) {
    projectPlanHref = "/contact/?source=site-navigation&service=" + encodeURIComponent(pageService) + "#booking";
  }

  // Keep non-sensitive enquiry context across pages. This local helper is
  // optional: loading it must never delay navigation or the contact form.
  function loadLeadContext() {
    if (window.denaliLeads || document.querySelector('script[src*="/assets/js/inquiry-support.js"]')) return;
    var script = document.createElement("script");
    script.src = "/assets/js/inquiry-support.js?v=20261119-contact";
    script.async = true;
    document.head.appendChild(script);
  }

  function loadPublicAnalytics() {
    try {
      if (!/^(?:www\.)?denalitechs\.com$/i.test(window.location.hostname)) return;
      if (window.denaliPublicAnalyticsScheduled || document.querySelector('script[src*="/assets/js/public-analytics.js"]')) return;
      var script = document.createElement("script");
      script.src = "/assets/js/public-analytics.js?v=20260906";
      script.async = true;
      document.head.appendChild(script);
    } catch (error) { /* Optional analytics must not interrupt navigation construction. */ }
  }

  var navItems = [
    { label: "Home", href: "/" },
    { label: "Services", href: "/services/" },
    { label: "Projects", href: "/projects/" },
    { label: "About Us", href: "/about/" },
    { label: "Blog", href: "/blogs/" },
    { label: "Contact", href: "/contact/" }
  ];

  var footerGroups = [
    {
      title: "Solutions",
      links: [
        { label: "Smart Home Control", href: "/smart-home-control/" },
        { label: "Home Theater", href: "/home-theater-room/" },
        { label: "WiFi & Networking", href: "/residential-wifi-network/" },
        { label: "Security Cameras", href: "/security-cameras/" },
        { label: "Lighting & Shades", href: "/smart-lighting-shades/" },
        { label: "Sonos Installer", href: "/sonos-installer-chicago/" },
        { label: "Whole-Home Audio", href: "/services/#audio" }
      ]
    },
    {
      title: "Company",
      links: [
        { label: "About Us", href: "/about/" },
        { label: "Projects", href: "/projects/" },
        { label: "Blog", href: "/blogs/" },
        { label: "FAQ", href: "/faq.html" },
        { label: "Contact", href: "/contact/" },
        { label: "Privacy", href: "/privacy/" }
      ]
    },
    {
      title: "Platforms We Install",
      links: [
        { label: "Our Brands", href: "/brands/" },
        { label: "Control4 Installer", href: "/control4-installer-chicago/" },
        { label: "URC Programming", href: "/urc-programming-chicago/" },
        { label: "Sonos Installer", href: "/sonos-installer-chicago/" },
        { label: "Smart Home Control", href: "/smart-home-control/" }
      ]
    }
  ];

  function makeElement(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  function normalizePath(pathname) {
    if (!pathname || pathname === "/index.html") return "/";
    return pathname.replace(/\/index\.html$/, "/");
  }

  function isCurrent(href) {
    var current = normalizePath(window.location.pathname);
    var target = normalizePath(new URL(href, window.location.origin).pathname);

    if (target === "/") return current === "/";
    return current === target || current.indexOf(target) === 0;
  }

  function addLogoImage(parent) {
    var picture = document.createElement("picture");
    var img = document.createElement("img");

    img.src = navigationLogo;
    img.alt = "Denali Tech";
    img.width = 48;
    img.height = 48;
    img.decoding = "async";
    img.loading = "eager";

    picture.appendChild(img);
    parent.appendChild(picture);
  }

  function hideExistingChrome() {
    var selectors = [
      "body > header",
      "main > header",
      "header.top",
      ".header:not(.dt-site-header)",
      ".prestige-footer",
      ".footer:not(.dt-site-footer)",
      "body > footer",
      "main > footer"
    ];

    var seen = [];
    selectors.forEach(function (selector) {
      document.querySelectorAll(selector).forEach(function (node) {
        if (node.matches("[data-denali-chrome]")) return;
        if (seen.indexOf(node) !== -1) return;
        seen.push(node);
        node.classList.add("dt-chrome-retired");
        node.setAttribute("aria-hidden", "true");
      });
    });
  }

  function buildHeader() {
    var header = makeElement("header", "dt-site-header");
    header.setAttribute("data-denali-chrome", "site-header");

    var nav = makeElement("nav", "dt-site-nav");
    nav.setAttribute("aria-label", "Main navigation");

    var brand = makeElement("a", "dt-site-brand");
    brand.href = "/";
    brand.setAttribute("aria-label", "Denali Tech home");
    addLogoImage(brand);
    brand.appendChild(makeElement("span", "", "Denali Tech"));

    var links = makeElement("ul", "dt-site-nav-links");
    links.id = "dt-site-nav-links";
    navItems.forEach(function (item) {
      var li = document.createElement("li");
      var a = makeElement("a", "", item.label);
      a.href = item.href;
      if (isCurrent(item.href)) a.setAttribute("aria-current", "page");
      li.appendChild(a);
      links.appendChild(li);
    });

    var mobileLi = document.createElement("li");
    var mobileCta = makeElement("a", "dt-site-mobile-cta", "Get a Project Plan");
    mobileCta.href = projectPlanHref;
    mobileLi.appendChild(mobileCta);
    links.appendChild(mobileLi);

    var cta = makeElement("a", "dt-site-cta", "Get a Project Plan");
    cta.href = projectPlanHref;

    var button = makeElement("button", "dt-site-menu-button");
    button.type = "button";
    button.setAttribute("aria-label", "Open navigation menu");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", "dt-site-nav-links");
    button.appendChild(document.createElement("span"));

    button.addEventListener("click", function () {
      var open = button.getAttribute("aria-expanded") === "true";
      button.setAttribute("aria-expanded", String(!open));
      button.setAttribute("aria-label", open ? "Open navigation menu" : "Close navigation menu");
      header.classList.toggle("dt-menu-open", !open);
      document.body.classList.toggle("dt-site-menu-lock", !open);
    });

    function closeMenu() {
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-label", "Open navigation menu");
      header.classList.remove("dt-menu-open");
      document.body.classList.remove("dt-site-menu-lock");
    }

    links.addEventListener("click", function (event) {
      if (!event.target.closest("a")) return;
      closeMenu();
    });

    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape" || button.getAttribute("aria-expanded") !== "true") return;
      closeMenu();
      button.focus();
    });

    document.addEventListener("focusin", function (event) {
      if (button.getAttribute("aria-expanded") === "true" && !nav.contains(event.target)) closeMenu();
    });

    if (window.matchMedia) {
      var mobileMenuQuery = window.matchMedia("(max-width: 1120px)");
      var mobileLayout = mobileMenuQuery.matches;
      var displacedFocus = null;
      // A control hidden by CSS can lose focus before the breakpoint event fires.
      nav.addEventListener("focusout", function (event) {
        if (!event.relatedTarget && mobileLayout !== mobileMenuQuery.matches) {
          displacedFocus = event.target;
        }
      });
      var syncMenuLayout = function () {
        var active = document.activeElement === document.body ? displacedFocus : document.activeElement;
        displacedFocus = null;
        mobileLayout = mobileMenuQuery.matches;
        if (mobileLayout) {
          if (active === cta || links.contains(active)) button.focus({ preventScroll: true });
        } else {
          closeMenu();
          if (active === mobileCta) cta.focus({ preventScroll: true });
          if (active === button) links.querySelector("a").focus({ preventScroll: true });
        }
      };
      if (mobileMenuQuery.addEventListener) mobileMenuQuery.addEventListener("change", syncMenuLayout);
      else if (mobileMenuQuery.addListener) mobileMenuQuery.addListener(syncMenuLayout);
    }

    nav.appendChild(brand);
    nav.appendChild(button);
    nav.appendChild(links);
    nav.appendChild(cta);
    header.appendChild(nav);
    return header;
  }

  function appendFooterColumn(parent, group) {
    var column = makeElement("section", "dt-site-footer-column");
    var heading = makeElement("h2", "", group.title);
    var list = document.createElement("ul");

    group.links.forEach(function (item) {
      var li = document.createElement("li");
      var a = makeElement("a", "", item.label);
      a.href = item.href;
      li.appendChild(a);
      list.appendChild(li);
    });

    column.appendChild(heading);
    column.appendChild(list);
    parent.appendChild(column);
  }

  function appendSimpleLink(parent, label, href) {
    var a = makeElement("a", "", label);
    a.href = href;
    parent.appendChild(a);
  }

  function buildFooterLinkGroup(title, links) {
    var group = makeElement("div", "dt-site-footer-link-group");
    var heading = makeElement("h3", "", title);
    var list = makeElement("div", "dt-site-footer-link-list");

    links.forEach(function (item) {
      appendSimpleLink(list, item.label, item.href);
    });

    group.appendChild(heading);
    group.appendChild(list);
    return group;
  }

  function buildProofList(items) {
    var list = makeElement("ul", "dt-site-footer-proof-list");

    items.forEach(function (item) {
      var li = document.createElement("li");
      li.appendChild(makeElement("strong", "", item.title));
      li.appendChild(makeElement("span", "", item.copy));
      list.appendChild(li);
    });

    return list;
  }

  function buildFooter() {
    var footer = makeElement("footer", "dt-site-footer");
    footer.setAttribute("data-denali-chrome", "site-footer");

    var inner = makeElement("div", "dt-site-footer-inner");
    var close = makeElement("section", "dt-site-footer-close");
    close.setAttribute("aria-labelledby", "dt-footer-title");

    var closeCopy = makeElement("div", "dt-site-footer-close-copy");

    var logo = makeElement("a", "dt-site-footer-logo");
    logo.href = "/";
    logo.setAttribute("aria-label", "Denali Tech home");
    addLogoImage(logo);
    logo.appendChild(makeElement("span", "", "Denali Tech"));

    var kicker = makeElement("p", "dt-site-footer-kicker", "Chicago-area home automation, WiFi, AV, and control services");
    var title = makeElement("h2", "", "Plan the right system from the start.");
    title.id = "dt-footer-title";
    var description = makeElement(
      "p",
      "dt-site-footer-lead",
      "Send the room, the system, or the upgrade you want. We will help you map the right next step before the work starts."
    );

    var actions = makeElement("div", "dt-site-footer-actions");
    var cta = makeElement("a", "dt-site-cta", "Send Project Details");
    cta.href = projectPlanHref;
    var call = makeElement("a", "dt-site-footer-secondary", "Call (312) 439-7500");
    call.href = phoneHref;
    actions.appendChild(cta);
    actions.appendChild(call);

    var proof = makeElement("aside", "dt-site-footer-proof");
    proof.appendChild(makeElement("h3", "", "Why homeowners call Denali Tech"));
    proof.appendChild(buildProofList([
      {
        title: "Clear scope first",
        copy: "We map the right system, equipment, and project path before recommending work."
      },
      {
        title: "Clean installs",
        copy: "WiFi, theater, lighting, cameras, audio, shades, and control work built to be usable."
      },
      {
        title: "Local support",
        copy: "Mount Prospect based and serving Chicago-area homes."
      }
    ]));

    closeCopy.appendChild(logo);
    closeCopy.appendChild(kicker);
    closeCopy.appendChild(title);
    closeCopy.appendChild(description);
    closeCopy.appendChild(actions);
    close.appendChild(closeCopy);
    close.appendChild(proof);

    var linkBar = makeElement("nav", "dt-site-footer-linkbar");
    linkBar.setAttribute("aria-label", "Footer navigation");
    linkBar.appendChild(buildFooterLinkGroup("Services", [
      { label: "Smart Home Control", href: "/smart-home-control/" },
      { label: "Home Theater", href: "/home-theater-room/" },
      { label: "WiFi & Networking", href: "/residential-wifi-network/" },
      { label: "Lighting & Shades", href: "/smart-lighting-shades/" },
      { label: "Sonos Installer", href: "/sonos-installer-chicago/" }
    ]));
    linkBar.appendChild(buildFooterLinkGroup("Proof", [
      { label: "Projects", href: "/projects/" },
      { label: "About Us", href: "/about/" },
      { label: "Control4 Installer", href: "/control4-installer-chicago/" },
      { label: "URC Programming", href: "/urc-programming-chicago/" },
      { label: "Sonos Installer", href: "/sonos-installer-chicago/" }
    ]));
    linkBar.appendChild(buildFooterLinkGroup("Start", [
      { label: "Contact", href: "/contact/" },
      { label: "Planning tools", href: "/planning/" },
      { label: "Blog", href: "/blogs/" },
      { label: "FAQ", href: "/faq.html" },
      { label: "Smart Home Control", href: "/smart-home-control/" }
    ]));

    var bottom = makeElement("div", "dt-site-footer-bottom");
    bottom.appendChild(makeElement("span", "", "Copyright " + new Date().getFullYear() + " Denali Tech Inc."));
    bottom.appendChild(makeElement("span", "", "Mount Prospect based. Serving Chicago and nearby suburbs."));
    var legal = makeElement("span", "");
    var privacy = makeElement("a", "", "Privacy & Terms");
    privacy.href = "/privacy/";
    legal.appendChild(privacy);
    legal.appendChild(document.createTextNode(" · "));
    var editorial = makeElement("a", "", "Editorial Standards");
    editorial.href = "/editorial-policy/";
    legal.appendChild(editorial);
    bottom.appendChild(legal);

    inner.appendChild(close);
    inner.appendChild(linkBar);
    inner.appendChild(bottom);
    footer.appendChild(inner);
    return footer;
  }

  function init() {
    if (document.body.dataset.denaliChromeReady === "true") return;
    loadLeadContext();
    loadPublicAnalytics();
    document.body.dataset.denaliChromeReady = "true";
    document.body.classList.add("dt-unified-chrome", "light-theme");
    document.documentElement.setAttribute("data-theme", "light");

    hideExistingChrome();
    var header = buildHeader();
    var spacer = makeElement("div", "dt-site-header-spacer");
    spacer.setAttribute("aria-hidden", "true");
    spacer.setAttribute("data-denali-chrome", "site-header-spacer");
    document.body.insertBefore(header, document.body.firstChild);
    document.body.insertBefore(spacer, header.nextSibling);
    // Keep the skip link first in keyboard order after injecting navigation.
    var mainContent = document.querySelector("main");
    if (mainContent) {
      var skipLink = document.querySelector("a.skip-link") || makeElement("a", "skip-link", "Skip to main content");
      if (!mainContent.id) mainContent.id = "dt-main-content";
      if (!mainContent.hasAttribute("tabindex")) mainContent.setAttribute("tabindex", "-1");
      // Some legacy pages use <base href="/">; a bare fragment would target home.
      skipLink.href = window.location.pathname + window.location.search + "#" + mainContent.id;
      document.body.insertBefore(skipLink, header);
    }
    document.body.appendChild(buildFooter());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
