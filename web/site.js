"use strict";

const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
const progressBar = document.querySelector(".scroll-progress");
const currentPath = location.pathname;
for (const link of document.querySelectorAll(".site-nav nav a")) {
  if (link.pathname === currentPath) link.setAttribute("aria-current", "page");
}

if (progressBar) {
  let frame = 0;
  function updateProgress() {
    frame = 0;
    const distance = document.documentElement.scrollHeight - innerHeight;
    const progress = distance > 0 ? Math.max(0, Math.min(1, scrollY / distance)) : 0;
    progressBar.style.transform = `scaleX(${progress})`;
  }
  const scheduleProgress = () => {
    if (!frame) frame = requestAnimationFrame(updateProgress);
  };
  addEventListener("scroll", scheduleProgress, {passive:true});
  addEventListener("resize", scheduleProgress);
  addEventListener("load", scheduleProgress, {once:true});
  updateProgress();
}

if ("IntersectionObserver" in window) {
  const reveal = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      if (!motionPreference.matches && entry.target.animate) {
        entry.target.animate([
          {opacity:.25, transform:"translateY(15px)"},
          {opacity:1, transform:"translateY(0)"}
        ], {duration:500, easing:"cubic-bezier(.22,1,.36,1)"});
      }
      reveal.unobserve(entry.target);
    }
  }, {threshold:.12});
  document.querySelectorAll("[data-reveal]").forEach(item => reveal.observe(item));
}

const menu = document.querySelector(".nav-toggle");
if (menu) {
  const header = menu.closest(".site-nav");
  const mobileMenu = matchMedia("(max-width: 630px)");
  header.dataset.menuEnabled = "";

  function setMenu(open) {
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }

  menu.addEventListener("click", event => {
    const open = menu.getAttribute("aria-expanded") !== "true";
    setMenu(open);
    if (open && event.detail === 0) header.querySelector("nav a")?.focus();
  });
  header.querySelector("nav").addEventListener("click", event => {
    if (event.target.closest("a")) setMenu(false);
  });
  addEventListener("pointerdown", event => {
    if (!header.contains(event.target)) setMenu(false);
  });
  addEventListener("keydown", event => {
    if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
      setMenu(false);
      menu.focus();
    }
  });
  mobileMenu.addEventListener("change", () => setMenu(false));
  menu.hidden = false;
}
