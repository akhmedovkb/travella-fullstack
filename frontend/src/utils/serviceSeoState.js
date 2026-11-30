export function serviceFailureState(current, status) {
  if (status === 404) return { error: 'notFound' };
  // A failed refresh must not erase valid server-rendered content or deindex it.
  return current.item ? { ...current, refreshFailed: true } : { error: 'unavailable' };
}
