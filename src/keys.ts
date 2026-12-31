type Press = Pick<KeyboardEvent, 'key' | 'code'>;

/**
 * Which keys are down, by the letter on them. On a layout without Latin letters the place on the keyboard decides
 * instead, so that X is still X. Letters that a Latin layout has moved, as on AZERTY and Dvorak, stay where they are printed.
 */
export class Keys {
  private down = new Map<string, string>(); private latin: boolean | null = null;
  /** The name this key goes by, in lower case. */
  name(e: Press): string {
    const k = e.key.toLowerCase(), at = /^Key([A-Z])$/.exec(e.code)?.[1].toLowerCase(), named = e.key.length > 1 && /^[\w]+$/.test(e.key);
    if (/^[a-z]$/.test(k)) { if (at) this.latin = true; return k; }
    if (!at || named && !['Dead', 'Process', 'Unidentified'].includes(e.key)) return k;
    // Greek and Hebrew have punctuation on some letter keys, and so has Dvorak, where it means just that.
    const plain = /^[\x20-\x7e]$/.test(k); if (!plain && !named) this.latin = false;
    return plain && this.latin ? k : at;
  }
  press(e: Press) { const k = this.name(e); this.down.set(e.code || k, k); return k; }
  /** Lets go of whatever this key meant when it went down, even if the layout has changed since. */
  release(e: Press) { if (e.key === 'Meta') this.clear(); else if (e.code) this.down.delete(e.code); else this.down.delete(this.name(e)); }
  has(k: string) { for (const d of this.down.values()) if (d === k) return true; return false; }
  clear() { this.down.clear(); }
}
