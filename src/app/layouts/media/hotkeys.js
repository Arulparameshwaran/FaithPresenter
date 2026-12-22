import { useEffect, useState } from "react";

/**
 * User-rebindable hotkeys for the media layout. Stored in localStorage so
 * they persist per Electron partition without touching the media store.
 * Keys are KeyboardEvent.code values ("Space", "KeyD", "Enter"...).
 */

const STORAGE_KEY = "fp-media-hotkeys";

export const HOTKEY_ACTIONS = [
  { id: "programToggle", label: "Program on air — verses ↔ media (all enabled outputs)" },
  { id: "workspaceToggle", label: "Switch Verses / Lyrics workspace" },
  { id: "panelCycle", label: "Cycle side panels (verses)" },
  { id: "take", label: "Take — copy Preview to Live" },
  { id: "duplicateShot", label: "Duplicate shot" },
  { id: "deleteShot", label: "Delete shot" },
  { id: "duplicateLayer", label: "Duplicate layer" },
  { id: "prevShot", label: "Previous shot in layer" },
  { id: "nextShot", label: "Next shot in layer" },
];

export const DEFAULT_HOTKEYS = {
  programToggle: "KeyL",
  workspaceToggle: "KeyT",
  panelCycle: "KeyY",
  take: "Space",
  duplicateShot: "KeyD",
  deleteShot: "Delete",
  duplicateLayer: "",
  prevShot: "BracketLeft",
  nextShot: "BracketRight",
};

let cache = null;
const listeners = new Set();

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return { ...DEFAULT_HOTKEYS, ...raw };
  } catch {
    return { ...DEFAULT_HOTKEYS };
  }
}

export function getHotkeys() {
  if (!cache) cache = load();
  return cache;
}

export function setHotkey(action, code) {
  cache = { ...getHotkeys(), [action]: code || "" };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    /* storage unavailable */
  }
  for (const fn of listeners) fn(cache);
}

export function resetHotkeys() {
  cache = { ...DEFAULT_HOTKEYS };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    /* storage unavailable */
  }
  for (const fn of listeners) fn(cache);
}

export function onHotkeysChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** React hook — re-renders when any binding changes. */
export function useHotkeys() {
  const [map, setMap] = useState(getHotkeys);
  useEffect(() => onHotkeysChange(setMap), []);
  return map;
}

/** action id bound to this KeyboardEvent.code, or null. */
export function actionForCode(map, code) {
  for (const a of HOTKEY_ACTIONS) {
    if (map[a.id] && map[a.id] === code) return a.id;
  }
  return null;
}

const CODE_LABELS = {
  Space: "Space",
  Enter: "Enter",
  Escape: "Esc",
  Delete: "Del",
  Backspace: "Bksp",
  Tab: "Tab",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
};

/** "KeyD" -> "D", "Digit3" -> "3", "ShiftLeft" -> "Shift", etc. */
export function codeLabel(code) {
  if (!code) return "—";
  if (CODE_LABELS[code]) return CODE_LABELS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  return code.replace(/^(Shift|Control|Alt|Meta)(Left|Right)$/, "$1");
}
