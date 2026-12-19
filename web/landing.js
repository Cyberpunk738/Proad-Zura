"use strict";

const stages = [
  ["brief", "Specify the board.", "Choose the circuit, board size, connector edge, and mounting-hole pattern."],
  ["schematic", "Inspect the connections.", "Proad draws the DS1621, header, pull-ups, and bypass capacitor as an editable KiCad schematic."],
  ["route", "Watch copper traces connect the parts.", "This replay shows the recorded trace geometry. Gold marks front copper and blue marks back copper."],
  ["repair", "Review a real KiCad finding.", "KiCad flagged a courtyard overlap. Proad moved R1 by 1.52 mm, left H1 in place, and rerouted before running the checks again."],
  ["assembly", "Inspect the assembled board in 3D.", "Rotate the actual KiCad export, toggle the component bodies, or select a part to see its footprint."],
  ["export", "Take the verified files into KiCad.", "The corrected run passed with zero electrical and layout violations. The package includes the editable design and the full audit trail."]
];
const buttons = document.querySelectorAll("[data-tour]");
const play = document.querySelector("#play-tour");
const routing = document.querySelector("[data-routing]");
const assembly = document.querySelector("#tour-assembly");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
assembly.addEventListener("model-ready", () => {
  if (!reducedMotion.matches) assembly.replay();
});
const scrollTour = matchMedia("(min-height: 510px)");
const rail = document.querySelector("#tour-rail");
const railItems = Array.from(rail.children);
const resume = document.querySelector("#follow-scroll");
const tourCopy = document.querySelector("#tour-copy");
const tourVisual = document.querySelector("#tour-visual");
const stageLabel = document.querySelector("#tour-step-label");
const stageMeter = document.querySelector("#tour-meter-fill");
const stageTabs = document.querySelector(".tour-steps");
let current = 0;
let timer;
let watchingScroll = true;
let scrollFrame = 0;
let transition;

function showStage(index) {
  current = index;
  stageLabel.textContent = `${index + 1} / ${stages.length} · ${buttons[index].textContent}`;
  stageMeter.style.width = `${(index + 1) * 100 / stages.length}%`;
  const tab = buttons[index];
  if (stageTabs.scrollWidth > stageTabs.clientWidth) {
    stageTabs.scrollLeft += tab.getBoundingClientRect().left - stageTabs.getBoundingClientRect().left
      - (stageTabs.clientWidth - tab.offsetWidth) / 2;
  }
  for (const [i, item] of railItems.entries()) {
    if (i === index) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  }
  for (const [i, [name]] of stages.entries()) {
    buttons[i].setAttribute("aria-pressed", String(i === index));
    document.getElementById("tour-" + name).hidden = i !== index;
  }
  const [name, title, description] = stages[index];
  document.querySelector("#tour-title").textContent = title;
  document.querySelector("#tour-description").textContent = description;
  if (name === "route") routing.src = reducedMotion.matches ? "/example-board.svg" : "/example-routing.svg";
  else routing.removeAttribute("src");
  if (name === "assembly") {
    assembly.setAttribute("src", "/example-sensor.glb");
    import("/board-viewer.js").catch(() => {
      assembly.textContent = "The 3D viewer could not load. The sample files are available in Export.";
    });
  } else {
    assembly.removeAttribute("src");
  }
  if (!reducedMotion.matches && tourVisual.animate) {
    transition?.cancel();
    transition = tourVisual.animate([{opacity:.4},{opacity:1}], {duration:320,easing:"ease-out"});
  }
}

function pause() {
  clearTimeout(timer);
  timer = undefined;
  play.textContent = "Play walkthrough";
}

function advance() {
  if (current === stages.length - 1) {
    pause();
    return;
  }
  showStage(current + 1);
  timer = setTimeout(advance, 4600);
}

function updateScrollTour() {
  scrollFrame = 0;
  if (rail.hidden || !watchingScroll) return;
  const railBounds = rail.getBoundingClientRect();
  const readingLine = innerHeight * .59;
  if (railBounds.top > readingLine || railBounds.bottom < 0) return;
  let index = 0;
  for (const [i, item] of railItems.entries()) {
    if (item.getBoundingClientRect().top <= readingLine) index = i;
  }
  if (index !== current) showStage(index);
}

function scheduleScrollTour() {
  if (!scrollFrame && watchingScroll && !rail.hidden) scrollFrame = requestAnimationFrame(updateScrollTour);
}

function configureScrollTour() {
  const enabled = scrollTour.matches && !reducedMotion.matches;
  rail.hidden = !enabled;
  document.querySelector("#scroll-tour-hint").hidden = !enabled;
  resume.hidden = !enabled || watchingScroll;
  tourCopy.setAttribute("aria-live", enabled && watchingScroll ? "off" : "polite");
  scheduleScrollTour();
}

function stopFollowingScroll() {
  watchingScroll = false;
  configureScrollTour();
}

resume.addEventListener("click", () => {
  pause();
  watchingScroll = true;
  configureScrollTour();
  buttons[current].focus({preventScroll:true});
});

scrollTour.addEventListener("change", configureScrollTour);
reducedMotion.addEventListener("change", configureScrollTour);
addEventListener("scroll", scheduleScrollTour, {passive:true});
configureScrollTour();
showStage(0);

buttons.forEach((button, index) => button.addEventListener("click", () => {
  stopFollowingScroll();
  pause();
  showStage(index);
}));
play.addEventListener("click", () => {
  if (timer) {
    pause();
    return;
  }
  stopFollowingScroll();
  if (current === stages.length - 1) showStage(0);
  play.textContent = "Pause walkthrough";
  timer = setTimeout(advance, 4600);
});


for (const reel of document.querySelectorAll("[data-product-reel]")) {
  const scenes = Array.from(reel.querySelectorAll("[data-reel-scene]"));
  const picks = Array.from(reel.querySelectorAll(".reel-controls button"));
  const controls = reel.querySelector(".reel-controls");
  const route = reel.querySelector("[data-reel-route]");
  let active = 0;
  let manuallySelected = false;
  let inView = false;
  let clock;

  function changeScene(index) {
    active = index;
    for (const [i, scene] of scenes.entries()) {
      scene.hidden = i !== index;
      picks[i].setAttribute("aria-pressed", String(i === index));
    }
    if (scenes[index].dataset.reelScene === "Routing") route.src = reducedMotion.matches ? "/example-board.svg" : "/example-routing.svg";
    else route.removeAttribute("src");
    if (!reducedMotion.matches && scenes[index].animate) {
      scenes[index].animate([{opacity:.35,transform:"translateY(5px)"},{opacity:1,transform:"translateY(0)"}],
        {duration:300,easing:"ease-out"});
    }
  }

  function schedule() {
    clearTimeout(clock);
    if (manuallySelected || reducedMotion.matches || !inView || document.hidden ||
        active === scenes.length - 1) return;
    clock = setTimeout(() => {
      changeScene(active + 1);
      schedule();
    }, active === 0 ? 4500 : 3400);
  }

  for (const [index, pick] of picks.entries()) pick.addEventListener("click", () => {
    manuallySelected = true;
    changeScene(index);
    schedule();
  });
  reducedMotion.addEventListener("change", () => {
    if (scenes[active].dataset.reelScene === "Routing") changeScene(active);
    schedule();
  });
  document.addEventListener("visibilitychange", schedule);
  if ("IntersectionObserver" in window) {
    const visibility = new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= .3;
      schedule();
    }, {threshold:.3});
    visibility.observe(reel);
  }
  controls.hidden = false;
}
