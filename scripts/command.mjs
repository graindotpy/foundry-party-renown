/** Pure logic, no Foundry globals, so the unit tests can load it on its own. */

/**
 * Is this chat input the /renown command? Foundry v14's chat box is a rich text editor, so the command can arrive
 * wrapped in HTML ("<p>/renown</p>") instead of as plain text.
 */
export function isRenownCommand(message) {
  const text = String(message ?? "").replace(/<[^>]*>/g, "").replace(/&nbsp;|\u00a0/g, " ");
  return text.trim().toLowerCase() === "/renown";
}
