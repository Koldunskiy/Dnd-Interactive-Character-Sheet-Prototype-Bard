const MESSAGES = {
  username_required: "Введите логин.",
  password_required: "Введите пароль.",
  username_invalid: "Логин: 3-32 символа, латинские буквы, цифры и знак подчёркивания.",
  password_too_short: "Пароль должен быть не короче 10 символов.",
  password_too_long: "Пароль должен быть не длиннее 128 символов.",
  invalid_credentials: "Неверный логин или пароль.",
  username_taken: "Такой логин уже занят.",
  rate_limited: "Слишком много попыток. Подождите минуту и повторите.",
  network: "Сервер недоступен. Проверьте соединение и повторите.",
  validation_error: "Сервер не принял данные. Проверьте логин и пароль.",
  unauthorized: "Сессия истекла. Войдите снова.",
  "switch-declined": "Вход отменён.",
  unexpected: "Не удалось выполнить действие. Повторите попытку."
};

export const SESSION_EXPIRED_NOTICE = MESSAGES.unauthorized;
export const REGISTERED_NOTICE = "Аккаунт создан, но войти не удалось. Нажмите «Войти» ещё раз.";

export function messageForCode(code) {
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : MESSAGES.unexpected;
}

export function menuLabel(state) {
  if (state?.status === "signed-in") {
    return state.username ? `Аккаунт: ${state.username}` : "Аккаунт";
  }
  if (state?.status === "session-expired") return "Войти снова";
  return "Войти";
}

export function switchMessage({ from, to, pending }) {
  const lost =
    Number.isInteger(pending) && pending > 0
      ? `, включая несинхронизированные изменения (${pending})`
      : "";
  return (
    `Данные синхронизации на этом устройстве принадлежат аккаунту «${from}». ` +
    `При входе как «${to}» очередь отправки и копии для синхронизации будут удалены${lost}. ` +
    "Сами листы персонажей на устройстве не изменятся."
  );
}

export const UPDATE_AVAILABLE_TEXT = "Есть обновления с другого устройства.";

export const DECISION_TITLE = "Нужно решение";
export const DECISION_DONE = "Готово.";
export const DECISION_ALL_DONE = "Готово. Больше решений не требуется.";
export const DECISION_ERROR = "Не удалось применить решение. Ничего не изменилось, можно повторить.";
export const DECISION_ERROR_LARGE =
  "Изменений слишком много, чтобы отправить их разом. Можно взять данные с сервера.";
export const MINE_LABEL = "Оставить моё";
export const THEIRS_LABEL = "Взять с сервера";
export const CONFIRM_LABEL = "Да, взять с сервера";
export const CANCEL_LABEL = "Отмена";
export const CLOSE_LABEL = "Закрыть";
export const DECIDE_LABEL = "Решить";

const FIELD_LABELS = [
  ["/combat/hp", "Здоровье"],
  ["/spellcasting/slotsUsed", "Ячейки заклинаний"],
  ["/combat/ki", "Очки ки"],
  ["/combat/practiced", "Ресурсы класса"],
  ["/combat/hitDice/remaining", "Кости хитов"],
  ["/combat/artificerResources", "Ресурсы изобретателя"],
  ["/inventory/items", "Предметы"],
  ["/inventory/currency", "Деньги"],
  ["/profile/level", "Уровень"]
];

const HP_PARTS = { current: "текущее", temp: "временное", max: "максимум", maxOverride: "максимум" };

export function fieldLabel(path) {
  const entry = FIELD_LABELS.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  if (!entry) return path;
  if (entry[0] === "/combat/hp") {
    const part = HP_PARTS[path.slice(entry[0].length + 1)];
    return part ? `${entry[1]} (${part})` : entry[1];
  }
  return entry[1];
}

export function formatValue(value) {
  if (value === undefined || value === null) return "нет";
  if (typeof value === "boolean") return value ? "да" : "нет";
  if (typeof value === "object") {
    const text = JSON.stringify(value);
    return text.length > 40 ? `${text.slice(0, 39)}…` : text;
  }
  return String(value);
}

export function fieldLine(field) {
  return `${fieldLabel(field.path)}: у вас ${formatValue(field.local)}, на сервере ${formatValue(field.server)}`;
}

export function moreFieldsText(count) {
  return `И ещё отличий: ${count}.`;
}

export function pendingText(count) {
  return `Неотправленных изменений: ${count}.`;
}

export function decisionIntro(kind, name) {
  if (kind === "conflict") {
    return `Персонаж «${name}» изменён на двух устройствах, и важные значения не совпадают.`;
  }
  if (kind === "duplicate") {
    return `Персонаж «${name}» уже есть на сервере, и лист на этом устройстве отличается от серверного.`;
  }
  return `Персонаж «${name}»: изменения с сервера не удалось объединить с вашими.`;
}

export function mineConsequence(kind) {
  if (kind === "conflict") return "Ваши значения останутся, остальные изменения сервера сохранятся.";
  if (kind === "duplicate") return "Лист на сервере заменится листом с этого устройства.";
  return "Сервер получит лист с этого устройства.";
}

export function theirsConsequence(kind) {
  if (kind === "conflict") return "Ваши неотправленные изменения этого персонажа не сохранятся.";
  return "Лист на этом устройстве заменится серверным.";
}

export function warningText(kind, pendingCount) {
  if (kind === "conflict") {
    return `Неотправленные изменения (${pendingCount}) будут потеряны. Взять данные с сервера?`;
  }
  return "Лист на этом устройстве будет заменён серверным. Продолжить?";
}

export function resolveErrorText(error) {
  return error instanceof RangeError ? DECISION_ERROR_LARGE : DECISION_ERROR;
}

export function decisionNotice(name) {
  return `Нужно решение по персонажу «${name}».`;
}

export function decisionToastText(count, name) {
  return count === 1 ? decisionNotice(name) : `Нужно решений: ${count}.`;
}

export function syncNotices(decisions, nameOf = (key) => key) {
  return (decisions ?? []).map((item) => decisionNotice(nameOf(item.clientKey ?? item.characterId)));
}
