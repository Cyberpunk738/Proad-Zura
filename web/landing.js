"use strict";

const board = document.querySelector("#run-board");
const brief = document.querySelector("#run-brief");
const finding = document.querySelector("#run-finding");
const controls = document.querySelectorAll(".run-controls button");
const steps = {
  brief: {
    title: "Board requirements",
    detail: "3.3 V · Two copper layers · Right-edge connector"
  },
  first: {
    image: "/example-before.svg",
    alt: "Initial layout with resistor R1 overlapping the area around H1",
    title: "KiCad found an overlap",
    detail: "R1 resistor and H1 mounting hole · 1 layout violation"
  },
  retry: {
    image: "/example-board.svg",
    alt: "Corrected layout with resistor R1 moved away from H1",
    title: "Placement corrected",
    detail: "R1 moved 1.52 mm · Mounting hole stayed fixed"
  },
  verified: {
    image: "/example-board.svg",
    alt: "Verified layout of the DS1621 board",
    title: "Checks passed",
    detail: "0 electrical violations · 0 layout violations"
  }
};

for (const button of controls) {
  button.addEventListener("click", () => {
    const name = button.dataset.step;
    const { image, alt, title, detail } = steps[name];
    for (const option of controls) {
      option.setAttribute("aria-pressed", String(option === button));
    }
    board.hidden = !image;
    brief.hidden = Boolean(image);
    if (image) {
      board.src = image;
      board.alt = alt;
    }
    finding.dataset.state = name;
    finding.querySelector("strong").textContent = title;
    finding.querySelector("span").textContent = detail;
  });
}
