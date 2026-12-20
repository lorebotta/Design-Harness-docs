// Adapted from DeepSeek Harness, MIT; copyright (c) 2026 DeepSeek.
// Upstream: 9e7a0955611d0ce6ad198b8b750cbb90ee1d120b, clipboard.ts.
// The system clipboard is touched only after the user presses Copy in the trusted
// chrome, never on a generated document's request. Do not retry denied writes.
export async function writeClipboard(text) {
  if(typeof navigator.clipboard?.writeText!=='function')return false;
  try { await navigator.clipboard.writeText(text); }
  catch { return false; }
  return true;
}
