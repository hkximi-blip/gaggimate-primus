// Reliable per-machine identity for persisted local state such as drafts.
// The app (and phone mode) knows the active machine's saved id + host; a web
// page served by the machine itself falls back to its origin host. Anything
// else is UNKNOWN (null) and must never be treated as "same machine".
export function resolveMachineKey({ activeMachine, locationHost, isApp } = {}) {
  const host =
    typeof activeMachine?.host === 'string' ? activeMachine.host.trim().toLowerCase() : '';
  if (host) {
    const id = typeof activeMachine?.id === 'string' ? activeMachine.id.trim() : '';
    return id ? `${id}@${host}` : host;
  }
  if (isApp) return null;
  const originHost = typeof locationHost === 'string' ? locationHost.trim().toLowerCase() : '';
  return originHost || null;
}
