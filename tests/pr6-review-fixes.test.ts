import { afterEach, describe, expect, it, vi } from 'vitest';
import { matchThreatActorProfile } from '../shared/registries/misp-galaxy-profiles';
import { buildVietnamLegalGraph } from '../shared/vn-legal-network';
import { computeSquarifiedTreemap } from '../shared/vn-stock-quant';
import type { PolicyLegalItem, VietnamEnvLocation } from '../shared/types';

describe('PR #6 review fixes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not attribute ordinary English words to threat actors', () => {
    for (const text of ['Knight Frank property report', 'Bismuth and barium exports', 'Iridium satellite launch']) {
      expect(matchThreatActorProfile(text)).toBeNull();
    }
  });

  it('keeps direct edges of the focused document and ignores a focus that has no edges', () => {
    const doc = (code: string, targets: string[]) =>
      ({
        id: code,
        title: code,
        docCode: code,
        legalRelations: targets.map((targetCode) => ({ kind: 'amends', label: targetCode, targetCode })),
      }) as unknown as PolicyLegalItem;
    const items = [
      doc('A', ['B']),
      doc('C', ['B', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6']),
      doc('F', ['A']),
    ];
    const focused = buildVietnamLegalGraph(items, { focusNodeId: 'code:A', maxEdges: 6 });
    expect(focused.edges.map((e) => e.id)).toContain('code:F->code:A:amends');
    expect(buildVietnamLegalGraph(items, { focusNodeId: 'code:GONE' }).edges).toHaveLength(9);
  });

  it('draws tiny treemap tiles', () => {
    const items = [1_000_000, 1, 1].map((weight, i) => ({ id: String(i), weight, data: null }));
    expect(computeSquarifiedTreemap(items, 100, 100)).toHaveLength(3);
  });
});
