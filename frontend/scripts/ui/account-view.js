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
