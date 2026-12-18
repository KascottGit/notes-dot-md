import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitKeyboard, keyboardHeight, revealDelta } from './keyboardFit';

describe('keyboardHeight', () => {
  it('is the covered part of the window', () => {
    expect(keyboardHeight(844, 508)).toBe(336);
  });

  it('is 0 without a keyboard, also for small differences like a browser bar', () => {
    expect(keyboardHeight(844, 844)).toBe(0);
    expect(keyboardHeight(844, 800)).toBe(0);
  });
});

describe('revealDelta', () => {
  const box = { top: 100, bottom: 500 };

  it('leaves a visible caret alone', () => {
    expect(revealDelta({ top: 200, bottom: 220 }, box, 32)).toBe(0);
  });

  it('scrolls down to show a caret under the keyboard, with a margin', () => {
    expect(revealDelta({ top: 600, bottom: 620 }, box, 32)).toBe(152);
  });

  it('scrolls up to show a caret above the box', () => {
    expect(revealDelta({ top: 50, bottom: 70 }, box, 32)).toBe(-82);
  });

  it('uses a smaller margin when the box is tiny', () => {
    expect(revealDelta({ top: 140, bottom: 160 }, { top: 100, bottom: 130 }, 32)).toBe(35);
  });
});

describe('fitKeyboard', () => {
  type Listener = (event?: unknown) => void;

  /** A window, visual viewport and document with just what fitKeyboard uses. */
  function setup() {
    const viewportListeners: Record<string, Listener[]> = {};
    const viewport = {
      height: 844,
      offsetTop: 0,
      scale: 1,
      addEventListener: (type: string, fn: Listener) => (viewportListeners[type] ??= []).push(fn),
      removeEventListener: () => {},
    };
    vi.stubGlobal('window', {
      innerHeight: 844,
      innerWidth: 390,
      scrollY: 0,
      visualViewport: viewport,
      scrollTo: () => {},
      getSelection: () => null,
    });
    vi.stubGlobal('document', {
      activeElement: null,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    vi.stubGlobal('localStorage', undefined);
    vi.stubGlobal('HTMLElement', class {});
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const node = { style: { height: '' }, dataset: {} as Record<string, string> };
    const action = fitKeyboard(node as unknown as HTMLElement);
    const resize = (height: number) => {
      viewport.height = height;
      viewportListeners.resize?.forEach((fn) => fn());
      vi.advanceTimersByTime(200);
    };
    return { node, action, resize };
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('marks the shell with data-keyboard while it fits an on-screen keyboard', () => {
    const { node, action, resize } = setup();
    expect('keyboard' in node.dataset).toBe(false);

    resize(508);
    expect(node.style.height).toBe('508px');
    expect('keyboard' in node.dataset).toBe(true);

    resize(844);
    expect(node.style.height).toBe('');
    expect('keyboard' in node.dataset).toBe(false);

    resize(508);
    action.destroy?.();
    expect('keyboard' in node.dataset).toBe(false);
  });
});
