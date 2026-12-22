import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";

// media.js calls window.addEventListener on module load.
globalThis.window = { addEventListener() {}, confirm: () => true, alert: () => {} };

const { openCharacterSession } = await import("../../scripts/state.js");
const { initPortraitControls, renderPortraitMedia } = await import("../../scripts/media.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function createNode(tagName) {
  return {
    tagName,
    className: "",
    dataset: {},
    style: {},
    children: [],
    isConnected: true,
    setAttribute() {},
    addEventListener() {},
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    play() { return Promise.resolve(); },
  };
}

function installDocument() {
  const stage = createNode("div");
  const handlers = {};
  const input = {
    dataset: {},
    value: "",
    addEventListener(type, handler) { if (type === "change") handlers.change = handler; },
  };
  const reset = {
    dataset: {},
    addEventListener(type, handler) { if (type === "click") handlers.reset = handler; },
  };
  const nodes = { portraitStage: stage, portraitFileInput: input, resetPortraitBtn: reset };
  const previousDocument = globalThis.document;
  globalThis.document = {
    getElementById: (id) => nodes[id] ?? null,
    createElement: createNode,
    querySelector: () => null,
    dispatchEvent() {},
  };
  return {
    stage,
    handlers,
    restore() {
      if (previousDocument === undefined) delete globalThis.document;
      else globalThis.document = previousDocument;
    },
  };
}

function collectSources(node, found = []) {
  for (const child of node.children ?? []) {
    if (typeof child.src === "string" && child.src) found.push(child.src);
    collectSources(child, found);
  }
  return found;
}

function hasMediaElement(stage) {
  return stage.children.some((node) => ["img", "video"].includes(node.tagName));
}

function pickFile() {
  return Object.assign(new Blob(["x"], { type: "image/png" }), { name: "portrait.png" });
}

test("renderPortraitMedia takes the default portrait from the character, not from another one", () => {
  const { stage, restore } = installDocument();
  try {
    renderPortraitMedia({ profile: { id: "unknown" } });
    assert.equal(stage.children.at(0).className, "portrait-placeholder");
    assert.equal(hasMediaElement(stage), false);

    renderPortraitMedia({ profile: { id: "sara-velaris" } });
    assert.deepEqual(collectSources(stage), ["./assets/sara.webp"]);

    renderPortraitMedia(structuredClone(edvin));
    assert.equal(stage.children.length, 1);
    assert.equal(stage.children.at(0).className, "portrait-media");
    assert.equal(hasMediaElement(stage), true);
    assert.deepEqual(collectSources(stage), ["./assets/edvin.webp"]);

    renderPortraitMedia(structuredClone(aurelia));
    assert.equal(hasMediaElement(stage), true);
    assert.ok(collectSources(stage).includes(String(aurelia.profile.media.src)));

    renderPortraitMedia(structuredClone(edvin));
    assert.equal(stage.children.at(0).className, "portrait-media");
    assert.deepEqual(collectSources(stage), ["./assets/edvin.webp"]);
  } finally {
    restore();
  }
});

test("an uploaded portrait wins over the default and reset restores the character default", async () => {
  const { stage, handlers, restore } = installDocument();
  try {
    initPortraitControls();
    assert.equal(typeof handlers.change, "function");
    assert.equal(typeof handlers.reset, "function");

    openCharacterSession("edvin-kholt", () => ({ status: "missing" }));
    renderPortraitMedia(structuredClone(edvin));
    handlers.change({ currentTarget: { files: [pickFile()] } });
    await tick();
    const uploadedEdvin = stage.children.at(0);
    assert.equal(uploadedEdvin.tagName, "img");
    assert.ok(uploadedEdvin.src.startsWith("blob:"));
    handlers.reset();
    await tick();
    assert.equal(stage.children.at(0).className, "portrait-media");
    assert.deepEqual(collectSources(stage), ["./assets/edvin.webp"]);

    openCharacterSession("aurelia", () => ({ status: "missing" }));
    renderPortraitMedia(structuredClone(aurelia));
    handlers.change({ currentTarget: { files: [pickFile()] } });
    await tick();
    const uploadedAurelia = stage.children.at(0);
    assert.equal(uploadedAurelia.tagName, "img");
    assert.ok(uploadedAurelia.src.startsWith("blob:"));
    handlers.reset();
    await tick();
    assert.ok(collectSources(stage).includes(String(aurelia.profile.media.src)));
  } finally {
    restore();
  }
});
