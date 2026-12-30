import {
  CANCEL_LABEL,
  CLOSE_LABEL,
  CONFIRM_LABEL,
  DECISION_ALL_DONE,
  DECISION_DONE,
  DECISION_TITLE,
  MINE_LABEL,
  THEIRS_LABEL,
  decisionIntro,
  fieldLine,
  mineConsequence,
  moreFieldsText,
  pendingText,
  resolveErrorText,
  theirsConsequence,
  warningText
} from "./account-view.js";

export function mountDecisions({
  doc = globalThis.document,
  getDecisions,
  resolve,
  nameOf = (key) => key,
  onResolved = async () => {},
  onClosed = () => {},
  onError = () => {}
}) {
  let dialog = null;
  let cards = [];
  let busy = false;
  let error = "";
  let message = "";
  const confirming = new Set();

  function el(tag, attributes = {}, text = "") {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (name === "className") node.className = value;
      else node.setAttribute(name, value);
    }
    if (text !== "") node.textContent = text;
    return node;
  }

  function button(label, attribute, handler, className = "btn") {
    const node = el("button", { type: "button", className, [attribute]: "" }, label);
    if (busy) node.disabled = true;
    node.addEventListener("click", handler);
    return node;
  }

  function close() {
    if (!dialog) return;
    dialog.remove();
    dialog = null;
    confirming.clear();
    error = "";
    message = "";
    onClosed();
  }

  async function choose(item, choice) {
    if (busy) return;
    if (choice === "theirs" && item.needsConfirm && !confirming.has(item.characterId)) {
      confirming.add(item.characterId);
      error = "";
      message = "";
      paint();
      return;
    }
    busy = true;
    error = "";
    message = "";
    paint();
    let resolved = false;
    try {
      await resolve(item.characterId, choice);
      resolved = true;
      confirming.delete(item.characterId);
      cards = await getDecisions();
      message = cards.length === 0 ? DECISION_ALL_DONE : DECISION_DONE;
    } catch (caught) {
      error = resolveErrorText(caught);
      onError(caught);
    }
    if (resolved) {
      try {
        await onResolved(item, choice);
      } catch (caught) {
        onError(caught);
      }
    }
    busy = false;
    paint();
  }

  function paintCard(panel, item) {
    const name = nameOf(item.clientKey ?? item.characterId);
    const card = el("div", { "data-decision": "", "data-decision-kind": item.kind });
    card.appendChild(el("p", { "data-decision-intro": "" }, decisionIntro(item.kind, name)));
    if (item.fields.length > 0) {
      const list = el("ul", { "data-decision-fields": "" });
      for (const field of item.fields) list.appendChild(el("li", {}, fieldLine(field)));
      if (item.moreFields > 0) list.appendChild(el("li", {}, moreFieldsText(item.moreFields)));
      card.appendChild(list);
    }
    if (item.pendingCount > 0) {
      card.appendChild(el("p", { "data-decision-pending": "" }, pendingText(item.pendingCount)));
    }
    const actions = el("div", { className: "confirm-sheet__actions" });
    if (confirming.has(item.characterId)) {
      card.appendChild(
        el("p", { role: "alert", "data-decision-warning": "" }, warningText(item.kind, item.pendingCount))
      );
      actions.appendChild(
        button(CANCEL_LABEL, "data-decision-cancel", () => {
          confirming.delete(item.characterId);
          paint();
        }, "btn btn--utility")
      );
      actions.appendChild(
        button(CONFIRM_LABEL, "data-decision-confirm", () => choose(item, "theirs"), "btn btn--danger")
      );
      card.appendChild(actions);
    } else {
      actions.appendChild(
        button(MINE_LABEL, "data-decision-mine", () => choose(item, "mine"), "btn btn--primary")
      );
      actions.appendChild(button(THEIRS_LABEL, "data-decision-theirs", () => choose(item, "theirs")));
      card.appendChild(actions);
      card.appendChild(el("p", { "data-decision-hint": "" }, `${MINE_LABEL}: ${mineConsequence(item.kind)}`));
      card.appendChild(
        el("p", { "data-decision-hint": "" }, `${THEIRS_LABEL}: ${theirsConsequence(item.kind)}`)
      );
    }
    panel.appendChild(card);
  }

  function paint() {
    if (!dialog) return;
    const panel = dialog.querySelector("[data-decision-panel]");
    panel.replaceChildren();
    panel.appendChild(el("h2", { id: "decision-dialog-title" }, DECISION_TITLE));
    for (const item of cards) paintCard(panel, item);
    if (message) panel.appendChild(el("p", { role: "status", "data-decision-done": "" }, message));
    if (error) panel.appendChild(el("p", { role: "alert", "data-decision-error": "" }, error));
    const closeButton = button(CLOSE_LABEL, "data-decision-close", close, "btn btn--utility");
    closeButton.disabled = false;
    panel.appendChild(closeButton);
    if (!busy) (panel.querySelector("[data-decision-mine]") ?? closeButton).focus?.();
  }

  async function open() {
    if (dialog) return;
    cards = await getDecisions();
    error = "";
    message = cards.length === 0 ? DECISION_ALL_DONE : "";
    dialog = el("div", {
      className: "confirm-sheet",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "decision-dialog-title",
      "data-decision-dialog": ""
    });
    const backdrop = el("div", { className: "confirm-sheet__backdrop", "data-decision-backdrop": "" });
    const panel = el("div", { className: "confirm-sheet__panel", "data-decision-panel": "" });
    backdrop.addEventListener("click", close);
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    });
    dialog.appendChild(backdrop);
    dialog.appendChild(panel);
    doc.body.appendChild(dialog);
    paint();
  }

  return { open, close, isOpen: () => dialog !== null };
}
