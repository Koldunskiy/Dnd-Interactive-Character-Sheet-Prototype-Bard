import { session, suspendedSessions, setSession } from "./session-store.js";

export function stepKey(step, attackId = null) {
  return `${step}:${attackId ?? "none"}`;
}

export function suspendCurrentSession() {
  if (!session) return true;
  if (session.submitting || session.appliedUnsaved) return false;
  if (!suspendedSessions.includes(session)) {
    session.suspended = true;
    suspendedSessions.push(session);
  }
  setSession(null);
  return true;
}
