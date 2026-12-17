export function updatePromptKey(status) {
  return status ? `${status.phase}:${status.availableVersion ?? ''}` : null;
}
export function shouldShowUpdatePrompt(status, dismissedKey, interactive = false) {
  if (!status || !['available', 'downloaded', 'downloading', 'installing', 'error'].includes(status.phase))
    return false;
  if (status.phase === 'error' && !interactive) return false;
  return updatePromptKey(status) !== dismissedKey;
}
