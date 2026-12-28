export function escapeAttribute(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch]);
}

function cleanName(name) {
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(String(name))) {
    throw new Error("Недопустимое имя поля.");
  }
  return String(name);
}

export function renderDiePicker({ name, label, sides = 20, value = "", hint = "", columns = null, inputAttributes = "" }) {
  const field = cleanName(name);
  const max = Number(sides);
  if (!Number.isSafeInteger(max) || max < 2 || max > 20) throw new Error("Допустимы кости от к2 до к20.");
  const selected = String(value ?? "").trim();
  const cols = columns ?? 5;
  const options = Array.from({ length: max }, (_, index) => {
    const face = String(index + 1);
    return `<label class="die-picker__option">
      <input type="radio" class="die-picker__input" data-workspace-field name="${field}" ${inputAttributes}
        value="${face}" ${selected === face ? "checked" : ""} required>
      <span class="die-picker__face">${face}</span>
    </label>`;
  }).join("");
  return `<fieldset class="die-picker" data-die-picker="${field}" style="--die-picker-columns:${cols}">
    <legend class="die-picker__legend">${escapeAttribute(label)}</legend>
    <div class="die-picker__grid">${options}</div>
    ${hint ? `<p class="die-picker__hint">${escapeAttribute(hint)}</p>` : ""}
  </fieldset>`;
}

export function renderNumericField({ name, label, value = "", min = 0, max = null, optional = false }) {
  const field = cleanName(name);
  return `<label class="workspace-field">${escapeAttribute(label)}
    <input data-workspace-field name="${field}" type="text" inputmode="numeric" pattern="[0-9]*" data-number="true" autofocus
      autocomplete="off" autocapitalize="off" enterkeyhint="done" data-min="${Number(min)}"
      ${max == null ? "" : `data-max="${Number(max)}"`} value="${escapeAttribute(value)}"
      ${optional ? "" : "required"}></label>`;
}

export function renderChoice({ name, label, options, value = "", layout = "row", columns = null }) {
  const field = cleanName(name);
  const safeLayout = ["list", "grid"].includes(layout) ? layout : "row";
  const layoutClass = safeLayout === "row" ? "" : ` choice-group--${safeLayout}`;
  const gridStyle = safeLayout === "grid" && Number.isSafeInteger(columns)
    ? ` style="--choice-columns:${columns}"` : "";
  return `<fieldset class="choice-group${layoutClass}" data-choice-group="${field}"${gridStyle}>
    <legend class="choice-group__legend">${escapeAttribute(label)}</legend>
    <div class="choice-group__row">${options.map((option) => {
      const [optionValue, title, metadata = null] = option;
      const disabled = metadata?.disabled === true ? " disabled" : "";
      return `<label class="choice-group__option">
        <input type="radio" class="choice-group__input" data-workspace-field name="${field}"
          value="${escapeAttribute(optionValue)}" ${String(value) === String(optionValue) ? "checked" : ""}${disabled} required>
        <span class="choice-group__face">${escapeAttribute(title)}</span>
      </label>`;
    }).join("")}</div>
  </fieldset>`;
}
