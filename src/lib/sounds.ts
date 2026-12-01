import { load, press, release, setPath, type SoundName } from 'button-sounds';

/**
 * UI click sounds from the `button-sounds` package, self-hosted in
 * `public/sounds/` (copy `node_modules/button-sounds/assets/<name>.mp3` there
 * when adding a new one). Volume stays at 25–50 % so sounds never startle.
 */
setPath('/sounds/');

export const SOUNDS = {
  buddyPoke: { name: 'popper-dice', volume: 0.4 },
  codeCopy: { name: 'hi75-soft', volume: 0.35 },
  keyChar: { name: 'hi75-soft', volume: 0.3 },
  keySpace: { name: 'hi75-space', volume: 0.3 },
  keyEnter: { name: 'hi75-hard', volume: 0.35 },
  keyDelete: { name: 'hi75-medium', volume: 0.3 },
  terminalClick: { name: 'mx-master-3', volume: 0.4 },
  toggleOn: { name: 'tonal-on', volume: 0.4 },
  toggleOff: { name: 'tonal-off', volume: 0.4 },
} as const satisfies Record<string, { name: SoundName; volume: number }>;

export type Sound = (typeof SOUNDS)[keyof typeof SOUNDS];

/** Typing sounds, in the order they are preloaded. */
export const KEY_SOUNDS = [SOUNDS.keyChar, SOUNDS.keySpace, SOUNDS.keyEnter, SOUNDS.keyDelete];

export function preload(sounds: readonly Sound[]) {
  sounds.forEach(({ name }) => load(name));
}

export function pressSound({ name, volume }: Sound) {
  press(name, { volume });
}

export function releaseSound({ name, volume }: Sound) {
  release(name, { volume });
}

/** One-shot press + release, for state changes that have no pointer gesture. */
export function play(sound: Sound) {
  pressSound(sound);
  setTimeout(() => releaseSound(sound), 90);
}

/**
 * Maps a keydown to its typing sound, or `null` for keys that should stay
 * silent: shortcuts (Meta/Ctrl/Alt), modifier-only keys, arrows, Tab and
 * other named keys.
 */
export function keySound(
  e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey'>,
): Sound | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  if (e.key === ' ') return SOUNDS.keySpace;
  if (e.key === 'Enter') return SOUNDS.keyEnter;
  if (e.key === 'Backspace' || e.key === 'Delete') return SOUNDS.keyDelete;
  // Printable characters have a single-character `key`; named keys do not.
  return e.key.length === 1 ? SOUNDS.keyChar : null;
}

/**
 * Pointer handlers that play a press/release sound. The audio file is only
 * fetched on hover (or on the first tap on touch screens), so pages that
 * render many buttons don't download anything until someone reaches for one.
 * Pass `enabled = false` (e.g. while muted) to get no handlers at all.
 */
export function soundHandlers({ name, volume }: Sound, enabled = true) {
  if (!enabled) return {};
  return {
    onPointerEnter: () => load(name),
    onPointerDown: () => press(name, { volume }),
    onPointerUp: () => release(name, { volume }),
  };
}
