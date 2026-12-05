// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandPaletteModal } from '../client/src/components/CommandPaletteModal';
import { useMonitorData } from '../client/src/hooks/useMonitorData';
import { ensureOrbitalModule, getCachedOrbitalModule } from '../client/src/lib/lazy-orbital';
import { scheduleBackgroundTask, yieldToMain } from '../client/src/lib/scheduler';
import { THEATER_PRESETS } from '../shared/registries/theaters';
import type { BootstrapResponse } from '../shared/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('Modern Web Guidance performance & CRP optimizations', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window as Window & { __WM_INITIAL_BOOTSTRAP__?: unknown }).__WM_INITIAL_BOOTSTRAP__;
    delete (window as Window & { scheduler?: unknown }).scheduler;
  });

  it('configures color-scheme meta, Carto tile preconnect, and parallel bootstrap kickstart in index.html', () => {
    const html = readFileSync(join(process.cwd(), 'client/index.html'), 'utf8');
    expect(html).toContain('<meta name="color-scheme" content="light dark"');
    expect(html).toContain('<link rel="preconnect" href="https://basemaps.cartocdn.com" crossorigin');
    expect(html).toContain('__WM_INITIAL_BOOTSTRAP__');
  });

  it('uses scheduler.yield() when available and falls back cleanly to setTimeout(0)', async () => {
    const yieldSpy = vi.fn(async () => {});
    Object.assign(window, { scheduler: { yield: yieldSpy } });
    await yieldToMain();
    expect(yieldSpy).toHaveBeenCalledTimes(1);

    delete (window as Window & { scheduler?: unknown }).scheduler;
    await expect(yieldToMain()).resolves.toBeUndefined();
  });

  it('schedules low-priority work via scheduler.postTask({ priority: "background" }) with idle fallback', async () => {
    const postTaskSpy = vi.fn(
      async (cb: () => void, _opts?: { priority?: string; delay?: number }) => cb(),
    );
    Object.assign(window, { scheduler: { postTask: postTaskSpy } });

    let ran = false;
    const cancel = scheduleBackgroundTask(() => {
      ran = true;
    });
    expect(postTaskSpy).toHaveBeenCalledTimes(1);
    expect(postTaskSpy.mock.calls[0]?.[1]).toMatchObject({ priority: 'background', delay: 0 });
    expect(ran).toBe(true);
    cancel();

    // Fallback when scheduler.postTask is unavailable
    delete (window as Window & { scheduler?: unknown }).scheduler;
    let fallbackRan = false;
    await new Promise<void>((resolve) => {
      scheduleBackgroundTask(() => {
        fallbackRan = true;
        resolve();
      });
    });
    expect(fallbackRan).toBe(true);
  });

  it('configures WOFF2-only subsetted fonts, font-size-adjust, SPA view caching, and layout containment without global * resets', () => {
    const css = readFileSync(join(process.cwd(), 'client/src/index.css'), 'utf8');
    expect(css).toContain('font-size-adjust: from-font');
    expect(css).toContain('font-size-adjust: ch-width from-font');
    expect(css).toContain('contain: layout style paint');
    expect(css).toContain('unicode-range:');
    expect(css).not.toContain('format("woff")');
    expect(css).not.toContain("format('woff')");
    expect(css).not.toMatch(/^\*\s*\{/m);
    expect(css).toContain('content-visibility: hidden');
    expect(css).toContain('@supports not (content-visibility: hidden)');
  });

  it('renders CommandPaletteModal as a native top-layer <dialog closedby="any"> and lazily caches @shared/orbital', async () => {
    const orbitalMod = await ensureOrbitalModule();
    expect(typeof orbitalMod.propagateConstellation).toBe('function');
    expect(getCachedOrbitalModule()).toBe(orbitalMod);

    const showModalSpy = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    const origShowModal = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = showModalSpy;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <CommandPaletteModal
            open={true}
            onClose={vi.fn()}
            theaters={THEATER_PRESETS}
            activeLayers={{
              military: true,
              vessels: true,
              cyberThreats: false,
              cyberArcs: false,
              gpsOutages: false,
              earthquakes: true,
              natural: false,
              geopolitics: true,
              militaryBases: false,
              aiDatacenters: false,
              chokepoints: true,
              nuclear: false,
              financeCenters: false,
              cables: false,
              weatherRadar: true,
              cyclones: true,
              satellite: false,
              orbits: false,
            }}
            onSelectTab={vi.fn()}
            onFlyTo={vi.fn()}
            onToggleLayer={vi.fn()}
            onToggleRuler={vi.fn()}
            onToggleReplay24h={vi.fn()}
            onToggleGlobe={vi.fn()}
            onOpenWindy={vi.fn()}
            onCopyViewLink={vi.fn()}
            onExportMarkdown={vi.fn()}
            onPrintBriefing={vi.fn()}
            onScanIoc={vi.fn()}
            onInspectVnStock={vi.fn()}
          />,
        );
      });
      const dialog = container.querySelector('dialog.command-palette-dialog');
      expect(dialog).not.toBeNull();
      expect(dialog?.getAttribute('closedby')).toBe('any');
      expect(showModalSpy).toHaveBeenCalledTimes(1);
    } finally {
      HTMLDialogElement.prototype.showModal = origShowModal;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('consumes preloaded __WM_INITIAL_BOOTSTRAP__ without duplicate /api/bootstrap fetch', async () => {
    const now = Date.now();
    const bootstrap: BootstrapResponse = {
      serverTime: now,
      layers: { military: [], vessels: [], cyberThreats: [], earthquakes: [], natural: [], geopolitics: [] },
      staticGeo: {
        chokepoints: [],
        nuclear: [],
        financeCenters: [],
        militaryBases: [],
        aiDatacenters: [],
        cables: [],
        vietnamSovereignty: [],
        vietnamZones: [],
        vietnamSeaLabels: [],
      },
      weatherRadar: null,
      markets: { quotes: [], crypto: [], fearGreed: null, macro: [], updatedAt: now },
      predictions: [],
      news: [],
      theaters: [],
      health: [],
    };

    (window as Window & { __WM_INITIAL_BOOTSTRAP__?: Promise<Response> }).__WM_INITIAL_BOOTSTRAP__ =
      Promise.resolve(new Response(JSON.stringify(bootstrap), { status: 200 }));

    const fetchSpy = vi.fn(async () => new Response(JSON.stringify(bootstrap), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal(
      'EventSource',
      class {
        onopen = null;
        onerror = null;
        onmessage = null;
        close() {}
      },
    );

    let capturedServerTime = 0;
    function Harness() {
      const state = useMonitorData();
      capturedServerTime = state.data?.serverTime ?? 0;
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<Harness />);
      });
      expect(capturedServerTime).toBe(now);
      // Should NOT have called fetch('/api/bootstrap') again since preflight succeeded
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
