import { applyAvatarMedia } from "./portrait-avatar.js";
import {
  applyPortraitView, clampPortraitView, readPortraitViewRaw, writePortraitView,
} from "./portrait-view.js";

export function openPortraitEditor(characterId, initial = "С") {
  if (typeof document === "undefined" || document.querySelector(".portrait-editor")) return;
  const root = document.createElement("div");
  root.className = "portrait-editor";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Портрет");
  root.innerHTML = `
    <div class="portrait-editor__backdrop" data-portrait-editor-close></div>
    <div class="portrait-editor__panel">
      <h2>Портрет</h2>
      <div class="portrait-editor__preview ava" data-portrait-pick><span class="ava-initial">${initial}</span></div>
      <p class="portrait-editor__hint">Перетащите изображение, чтобы выбрать положение.</p>
      <label class="portrait-editor__scale">Масштаб
        <input type="range" min="50" max="300" step="5" value="100" data-portrait-editor-scale>
      </label>
      <div class="portrait-editor__actions">
        <button type="button" class="btn" data-portrait-editor-pick>Выбрать файл</button>
        <button type="button" class="btn" data-portrait-editor-reset>Сбросить</button>
        <button type="button" class="btn primary" data-portrait-editor-close>Готово</button>
      </div>
    </div>`;
  document.body.append(root);
  const preview = root.querySelector(".portrait-editor__preview");
  const range = root.querySelector("[data-portrait-editor-scale]");
  let view = readPortraitViewRaw(characterId);

  const portraitAspect = () => {
    const media = preview.querySelector(".ava-media");
    const width = Number(media?.naturalWidth ?? media?.videoWidth);
    const height = Number(media?.naturalHeight ?? media?.videoHeight);
    return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
      ? width / height : 1;
  };

  const paint = () => {
    range.value = String(Math.round(view.scale * 100));
    applyPortraitView(preview, view);
    applyPortraitView(document.querySelector(".sara-head__ava"), view);
  };
  const commit = (next) => {
    view = writePortraitView(characterId, clampPortraitView(next, portraitAspect()), portraitAspect());
    paint();
  };
  const refreshMedia = () => applyAvatarMedia(root);
  refreshMedia();
  paint();
  const reapplyLoadedAspect = () => {
    view = clampPortraitView(view, portraitAspect());
    paint();
  };
  preview.querySelector(".ava-media")?.addEventListener("load", reapplyLoadedAspect);
  preview.querySelector(".ava-media")?.addEventListener("loadedmetadata", reapplyLoadedAspect);

  let drag = null;
  preview.addEventListener("pointerdown", (event) => {
    drag = { x: event.clientX, y: event.clientY, start: view, size: preview.getBoundingClientRect().width || 1 };
    preview.setPointerCapture?.(event.pointerId);
  });
  preview.addEventListener("pointermove", (event) => {
    if (!drag) return;
    commit({
      scale: drag.start.scale,
      x: drag.start.x + ((event.clientX - drag.x) / drag.size) * 100,
      y: drag.start.y + ((event.clientY - drag.y) / drag.size) * 100,
    });
  });
  const stopDrag = () => { drag = null; };
  preview.addEventListener("pointerup", stopDrag);
  preview.addEventListener("pointercancel", stopDrag);
  range.addEventListener("input", () => commit({ ...view, scale: Number(range.value) / 100 }));

  const close = () => {
    document.removeEventListener("sara:portrait-changed", refreshMedia);
    document.removeEventListener("keydown", onKey);
    root.remove();
    if (typeof CustomEvent === "function") {
      document.dispatchEvent?.(new CustomEvent("sara:portrait-changed"));
    }
  };
  const onKey = (event) => { if (event.key === "Escape") close(); };
  document.addEventListener("sara:portrait-changed", refreshMedia);
  document.addEventListener("keydown", onKey);
  root.querySelectorAll("[data-portrait-editor-close]").forEach((node) => node.addEventListener("click", close));
  root.querySelector("[data-portrait-editor-pick]").addEventListener("click", () =>
    document.getElementById("portraitFileInput")?.click());
  root.querySelector("[data-portrait-editor-reset]").addEventListener("click", () => {
    document.getElementById("resetPortraitBtn")?.click();
    commit({ x: 0, y: 0, scale: 1 });
  });
  root.querySelector("[data-portrait-editor-close]:not(.portrait-editor__backdrop)")?.focus();
}
