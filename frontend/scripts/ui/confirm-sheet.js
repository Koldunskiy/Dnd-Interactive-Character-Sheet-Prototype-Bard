const nativeConfirm = globalThis.window?.confirm;

let confirmationMode = "native";
let openSheet = null;
let openCancel = null;
let openDecision = null;

export function setConfirmationMode(mode) {
  if (mode === "sheet" || mode === "native") confirmationMode = mode;
}

export function isConfirmationSheetMode() {
  return confirmationMode === "sheet" && !isOverriddenTestConfirm();
}

export function isConfirmationTestMode() {
  return isOverriddenTestConfirm();
}

export function closeConfirmationSheet() {
  if (!openSheet) return;
  const decision = openDecision;
  openDecision = null;
  openCancel?.();
  openSheet.remove();
  openSheet = null;
  openCancel = null;
  decision?.(false);
}

function isOverriddenTestConfirm() {
  const confirm = globalThis.window?.confirm;
  return typeof confirm === "function" && confirm !== nativeConfirm;
}

export function requestConfirmation(message, _options = {}) {
  if (globalThis.__confirmationGrantScope === true) return true;
  return Boolean(globalThis.window?.confirm?.(message));
}

export function withConfirmationGrant(fn) {
  globalThis.__confirmationGrantScope = true;
  let asyncResult = false;
  try {
    const result = fn();
    if (result && typeof result.finally === "function") {
      asyncResult = true;
      return result.finally(() => {
        delete globalThis.__confirmationGrantScope;
      });
    }
    return result;
  } finally {
    if (!asyncResult) {
      delete globalThis.__confirmationGrantScope;
    }
  }
}

export function askConfirmation({
  title = "Подтвердите действие",
  message = "",
  confirmLabel = "Подтвердить",
  cancelLabel = "Отмена",
  tone = "default",
}, onDecision = () => {}) {
  if (confirmationMode === "native" || isOverriddenTestConfirm()) {
    onDecision(Boolean(globalThis.window?.confirm?.(message)));
    return;
  }
  if (typeof document === "undefined" || !document.body) {
    onDecision(false);
    return;
  }
  if (openSheet) {
    onDecision(false);
    return;
  }

  const sheet = document.createElement("div");
  sheet.className = "confirm-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-labelledby", "confirm-sheet-title");
  sheet.innerHTML = `
    <div class="confirm-sheet__backdrop" data-confirm-sheet-backdrop></div>
    <div class="confirm-sheet__panel">
      <h2 id="confirm-sheet-title" data-confirm-sheet-title></h2>
      <p data-confirm-sheet-message></p>
      <div class="confirm-sheet__actions">
        <button type="button" class="btn btn--utility" data-confirm-sheet-cancel></button>
        <button type="button" class="btn btn--primary" data-confirm-sheet-confirm></button>
      </div>
    </div>`;
  sheet.querySelector("[data-confirm-sheet-title]").textContent = title;
  sheet.querySelector("[data-confirm-sheet-message]").textContent = message;
  const cancelButton = sheet.querySelector("[data-confirm-sheet-cancel]");
  const confirmButton = sheet.querySelector("[data-confirm-sheet-confirm]");
  cancelButton.textContent = cancelLabel;
  confirmButton.textContent = confirmLabel;
  sheet.dataset.confirmTone = tone;
  if (tone === "danger") confirmButton.classList.add("btn--danger");

  let decided = false;
  const decide = (decision) => {
    if (decided) return;
    decided = true;
    openDecision = null;
    openCancel = null;
    sheet.remove();
    openSheet = null;
    onDecision(decision);
  };
  openSheet = sheet;
  openDecision = decide;
  openCancel = () => {};
  cancelButton.addEventListener("click", () => decide(false));
  confirmButton.addEventListener("click", () => decide(true));
  sheet.querySelector("[data-confirm-sheet-backdrop]")
    ?.addEventListener("click", () => decide(false));
  sheet.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      decide(false);
    }
  });
  document.body.appendChild(sheet);
  (tone === "danger" ? cancelButton : confirmButton).focus();
}

export function openConfirmSheet(options = {}) {
  return new Promise((resolve) => {
    askConfirmation(options, resolve);
  });
}

