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
assembly.addEventListener("model-ready", () => assembly.replay());
let current = 0;
let timer;

function showStage(index) {
  current = index;
  for (const [i, [name]] of stages.entries()) {
    buttons[i].setAttribute("aria-pressed", String(i === index));
    document.getElementById("tour-" + name).hidden = i !== index;
  }
  const [name, title, description] = stages[index];
  document.querySelector("#tour-title").textContent = title;
  document.querySelector("#tour-description").textContent = description;
  if (name === "route") routing.src = "/example-routing.svg";
  else routing.removeAttribute("src");
  if (name === "assembly") {
    assembly.setAttribute("src", "/example-sensor.glb");
    import("/board-viewer.js").catch(() => {
      assembly.textContent = "The 3D viewer could not load. The sample files are available in Export.";
    });
  } else {
    assembly.removeAttribute("src");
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

buttons.forEach((button, index) => button.addEventListener("click", () => {
  pause();
  showStage(index);
}));
play.addEventListener("click", () => {
  if (timer) {
    pause();
    return;
  }
  if (current === stages.length - 1) showStage(0);
  play.textContent = "Pause walkthrough";
  timer = setTimeout(advance, 4600);
});
