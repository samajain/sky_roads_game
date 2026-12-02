// Touch controls: multi-touch pointer tracking over the cockpit buttons drawn by the HUD.
// Each finger holds at most one button and can slide between buttons. Mouse input is ignored.

export type ButtonId = 'left' | 'right' | 'jump' | 'thr' | 'brk' | 'pause' | 'snd';

export class TouchControls {
  /** Buttons currently held by at least one finger. */
  readonly held = new Set<ButtonId>();
  /** True once a touch has been seen (or the device has a coarse pointer). */
  enabled =
    (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ||
    new URLSearchParams(location.search).has('touch'); // ?touch=1 forces the touch UI (desktop testing)

  private readonly fingers = new Map<number, ButtonId | null>();

  /**
   * @param hit maps a client (CSS pixel) position to the button under it, or null
   * @param onPress called when a finger lands on (or slides onto) a button
   */
  constructor(
    private readonly hit: (clientX: number, clientY: number) => ButtonId | null,
    private readonly onPress: (id: ButtonId) => void,
  ) {
    const opts = { passive: false } as const;
    window.addEventListener('pointerdown', (e) => this.down(e), opts);
    window.addEventListener('pointermove', (e) => this.move(e), opts);
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e));
    window.addEventListener('blur', () => {
      this.fingers.clear();
      this.held.clear();
    });
    // Stop long-press menus and double-tap zoom from interfering.
    window.addEventListener('contextmenu', (e) => this.enabled && e.preventDefault());
  }

  private down(e: PointerEvent): void {
    if (e.pointerType === 'mouse') return;
    if (!this.enabled) this.enabled = true;
    e.preventDefault();
    this.set(e.pointerId, this.hit(e.clientX, e.clientY));
  }

  private move(e: PointerEvent): void {
    if (!this.fingers.has(e.pointerId)) return;
    e.preventDefault();
    this.set(e.pointerId, this.hit(e.clientX, e.clientY));
  }

  private up(e: PointerEvent): void {
    if (!this.fingers.has(e.pointerId)) return;
    this.fingers.delete(e.pointerId);
    this.recompute();
  }

  private set(pointer: number, id: ButtonId | null): void {
    const prev = this.fingers.get(pointer) ?? null;
    this.fingers.set(pointer, id);
    if (id && id !== prev) {
      const wasHeld = this.held.has(id);
      this.recompute();
      if (!wasHeld) this.onPress(id);
    } else {
      this.recompute();
    }
  }

  private recompute(): void {
    this.held.clear();
    for (const id of this.fingers.values()) if (id) this.held.add(id);
  }
}
