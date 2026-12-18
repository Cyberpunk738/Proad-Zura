import * as THREE from "./vendor/three.module.min.js";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { GLTFLoader } from "./vendor/GLTFLoader.js";

const cameras = {
  iso: new THREE.Vector3(1, 0.9, 1.3),
  top: new THREE.Vector3(0, 1, 0.001),
  bottom: new THREE.Vector3(0, -1, 0.001)
};

class BoardViewer extends HTMLElement {
  static observedAttributes = ["src"];

  connectedCallback() {
    this.innerHTML = `
      <div class="model-toolbar" aria-label="3D board controls">
        <button type="button" class="quiet button" data-camera="iso" aria-pressed="true">Isometric</button>
        <button type="button" class="quiet button" data-camera="top" aria-pressed="false">Top</button>
        <button type="button" class="quiet button" data-camera="bottom" aria-pressed="false">Bottom</button>
        <button type="button" class="quiet button" data-bare aria-pressed="false">Bare board</button>
        <button type="button" class="quiet button" data-replay>Replay assembly</button>
      </div>
      <div class="model-stage"></div>
      <div class="model-footer">
        <label>Inspect part <select><option value="">Choose a part</option></select></label>
        <span class="model-part" role="status"></span>
      </div>
      <p class="model-status" role="status"></p>`;
    this.canvasHost = this.querySelector(".model-stage");
    this.status = this.querySelector(".model-status");
    this.partStatus = this.querySelector(".model-part");
    this.select = this.querySelector("select");
    this.bare = this.querySelector("[data-bare]");
    this.querySelectorAll("[data-camera]").forEach(button => {
      button.addEventListener("click", () => this.orient(button.dataset.camera));
    });
    this.bare.addEventListener("click", () => this.setBare(this.bare.getAttribute("aria-pressed") !== "true"));
    this.querySelector("[data-replay]").addEventListener("click", () => this.replay());
    this.select.addEventListener("change", () => this.inspect(this.select.value));
    this.load();
  }

  disconnectedCallback() {
    this.reset();
  }

  attributeChangedCallback() {
    if (this.isConnected && this.canvasHost) this.load();
  }

  reset() {
    this.request?.abort();
    cancelAnimationFrame(this.animation);
    this.resize?.disconnect();
    this.controls?.dispose();
    this.box?.geometry.dispose();
    this.box?.material.dispose();
    this.disposeModel(this.model);
    this.renderer?.dispose();
    this.canvasHost?.replaceChildren();
    this.model = this.box = this.renderer = undefined;
    this.scene = this.camera = this.controls = undefined;
    this.parts = new Map();
  }

  disposeModel(model) {
    model?.traverse(node => {
      node.geometry?.dispose();
      if (Array.isArray(node.material)) node.material.forEach(material => material.dispose());
      else node.material?.dispose();
    });
  }

  async load() {
    this.reset();
    this.select.replaceChildren(new Option("Choose a part", ""));
    this.partStatus.textContent = "";
    this.select.disabled = false;
    this.bare.setAttribute("aria-pressed", "false");
    const src = this.getAttribute("src");
    this.status.textContent = src ? "Loading 3D board…" : "";
    if (!src) return;
    const request = new AbortController();
    this.request = request;
    let model;
    try {
      const response = await fetch(src, { signal: request.signal });
      if (!response.ok) throw new Error("Model unavailable");
      const bytes = await response.arrayBuffer();
      ({ scene: model } = await new GLTFLoader().parseAsync(bytes, ""));
      if (request.signal.aborted) {
        this.disposeModel(model);
        return;
      }
      this.model = model;
      this.begin();
      this.status.textContent = "";
      this.dispatchEvent(new Event("model-ready"));
    } catch (error) {
      if (!request.signal.aborted) {
        this.reset();
        this.status.textContent = "3D preview unavailable in this browser. The board files remain available.";
      }
    }
  }

  begin() {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.setClearColor(0xe8f1eb);
    renderer.domElement.setAttribute("aria-label", "Interactive 3D PCB");
    renderer.domElement.setAttribute("role", "img");
    this.canvasHost.append(renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.add(this.model, new THREE.HemisphereLight(0xffffff, 0x526960, 2.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.3);
    key.position.set(0.4, 0.7, 0.3);
    this.scene.add(key);

    const bounds = new THREE.Box3().setFromObject(this.model);
    this.center = bounds.getCenter(new THREE.Vector3());
    this.size = bounds.getSize(new THREE.Vector3()).length();
    this.camera = new THREE.PerspectiveCamera(35, 1, this.size / 100, this.size * 30);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enablePan = false;
    this.controls.minDistance = this.size * 0.65;
    this.controls.maxDistance = this.size * 5;
    this.controls.addEventListener("change", () => this.draw());
    this.controls.addEventListener("start", () => this.markCamera());
    const details = JSON.parse(this.dataset.parts || "{}");
    this.details = details;
    this.model.traverse(node => {
      if (!Object.hasOwn(details, node.name)) return;
      this.parts.set(node.name, { node, height: node.position.y });
      this.select.add(new Option(node.name + " · " + details[node.name].value, node.name));
    });

    this.resize = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = this.canvasHost;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.draw();
    });
    this.resize.observe(this.canvasHost);
    this.orient("iso");
    this.bindPicking(renderer.domElement);
  }

  draw() {
    this.renderer?.render(this.scene, this.camera);
  }

  markCamera(view) {
    this.querySelectorAll("[data-camera]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.camera === view));
    });
  }

  orient(view) {
    if (!this.renderer) return;
    this.markCamera(view);
    this.controls.target.copy(this.center);
    this.camera.position.copy(this.center).addScaledVector(cameras[view].clone().normalize(), this.size * 1.65);
    this.controls.update();
    this.draw();
  }

  setBare(bare) {
    cancelAnimationFrame(this.animation);
    this.inspect("");
    this.bare.setAttribute("aria-pressed", String(bare));
    this.select.disabled = bare;
    for (const { node, height } of this.parts.values()) {
      node.visible = !bare;
      node.position.y = height;
    }
    this.draw();
  }

  replay() {
    if (!this.renderer) return;
    this.setBare(false);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    const tick = now => {
      const duration = 1200;
      const remaining = Math.max(0, 1 - (now - start) / duration);
      for (const { node, height } of this.parts.values()) {
        node.position.y = height + this.size * 0.32 * remaining ** 2;
      }
      this.draw();
      if (remaining) this.animation = requestAnimationFrame(tick);
    };
    tick(start);
  }

  inspect(ref) {
    if (this.box) {
      this.scene.remove(this.box);
      this.box.geometry.dispose();
      this.box.material.dispose();
      this.box = undefined;
    }
    this.select.value = ref;
    const part = this.parts.get(ref);
    const detail = this.details?.[ref];
    this.partStatus.textContent = detail ? `${ref} · ${detail.value} · ${detail.footprint}` : "";
    if (part) {
      this.box = new THREE.BoxHelper(part.node, 0xd76c33);
      this.scene.add(this.box);
    }
    this.draw();
  }

  bindPicking(canvas) {
    let origin;
    canvas.addEventListener("pointerdown", event => { origin = [event.clientX, event.clientY]; });
    canvas.addEventListener("pointerup", event => {
      if (!origin || Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) > 4 || this.select.disabled) return;
      const bounds = canvas.getBoundingClientRect();
      const point = new THREE.Vector2((event.clientX - bounds.left) / bounds.width * 2 - 1,
        1 - (event.clientY - bounds.top) / bounds.height * 2);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(point, this.camera);
      const hit = ray.intersectObject(this.model, true)[0];
      let node = hit?.object;
      while (node && !this.parts.has(node.name)) node = node.parent;
      this.inspect(node?.name || "");
    });
  }
}

customElements.define("board-viewer", BoardViewer);
