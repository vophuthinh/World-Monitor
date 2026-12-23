// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { AiBubbleSection } from '../client/src/components/right-panel/AiBubbleSection';
import type { AiBubbleSnapshot } from '../shared/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function makeSnapshot(overrides: Partial<AiBubbleSnapshot>): AiBubbleSnapshot {
  return {
    score: 58,
    band: 'moderate',
    asOf: '2026-12-22',
    delta: -4,
    drivers: [
      { name: 'Valuation pressure', value: 70 },
      { name: 'Infrastructure intensity', value: 25 },
    ],
    headlines: [],
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('AiBubbleSection progressive vivid gauge', () => {
  it('lights every segment up to the reached band (Thấp..mức hiện tại), keeps unreached bands dim, and aligns 30/30/20/20 methodology widths so 58/100 sits inside Vừa', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    try {
      // 1. Score 58 (moderate / Vừa): Thấp + Vừa lit, Cao + Cực đoan dim
      await act(async () => {
        root.render(<AiBubbleSection aiBubble={makeSnapshot({ score: 58, band: 'moderate' })} translateVi={true} />);
      });

      const modSegments = [...container.querySelectorAll('[data-bubble-band]')];
      expect(modSegments).toHaveLength(4);
      expect(modSegments.map((el) => [el.getAttribute('data-bubble-band'), el.getAttribute('data-lit')])).toEqual([
        ['low', 'true'],
        ['moderate', 'true'],
        ['elevated', 'false'],
        ['extreme', 'false'],
      ]);
      expect(modSegments.map((el) => (el as HTMLElement).style.flexGrow)).toEqual(['30', '30', '20', '20']);

      // 2. Score 65 (elevated / Cao): Thấp + Vừa + Cao lit, Cực đoan dim
      await act(async () => {
        root.render(<AiBubbleSection aiBubble={makeSnapshot({ score: 65, band: 'elevated' })} translateVi={true} />);
      });
      const elevSegments = [...container.querySelectorAll('[data-bubble-band]')];
      expect(elevSegments.map((el) => el.getAttribute('data-lit'))).toEqual(['true', 'true', 'true', 'false']);

      // 3. Score 18 (low / Thấp): only Thấp lit
      await act(async () => {
        root.render(<AiBubbleSection aiBubble={makeSnapshot({ score: 18, band: 'low' })} translateVi={true} />);
      });
      const lowSegments = [...container.querySelectorAll('[data-bubble-band]')];
      expect(lowSegments.map((el) => el.getAttribute('data-lit'))).toEqual(['true', 'false', 'false', 'false']);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
