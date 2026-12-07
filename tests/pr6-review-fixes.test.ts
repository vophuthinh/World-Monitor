import { describe, expect, it } from 'vitest';
import { scoreBrandDomainCandidate } from '../shared/domain-phishing-radar';
import { matchThreatActorProfile } from '../shared/registries/misp-galaxy-profiles';
import { buildVietnamLegalGraph } from '../shared/vn-legal-network';
import { computeSquarifiedTreemap } from '../shared/vn-stock-quant';
import { buildCycloneVortexSamples, buildWindVectorSamples } from '../shared/wind-field';
import type { PolicyLegalItem, TropicalCycloneSnapshot, VietnamEnvLocation } from '../shared/types';

describe('PR #6 review fixes', () => {
  it('counts hyphen-separated lure keywords and keeps the brand label of short .vn names', () => {
    expect(scoreBrandDomainCandidate('hpt-account-verify.top')?.kind).toBe('suspicious_lookalike');
    expect(scoreBrandDomainCandidate('login.hpy.vn')?.kind).toBe('suspicious_lookalike');
    expect(scoreBrandDomainCandidate('hptgroup.com')?.kind).toBe('suspicious_lookalike');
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

  it('draws tiny treemap tiles and invents no wind data', () => {
    const items = [1_000_000, 1, 1].map((weight, i) => ({ id: String(i), weight, data: null }));
    expect(computeSquarifiedTreemap(items, 100, 100)).toHaveLength(3);
    expect(buildWindVectorSamples([{ lat: 10, lon: 106, windKmh: 20 } as VietnamEnvLocation])).toEqual([]);
    expect(buildCycloneVortexSamples({ cyclones: [{ lat: 12, lon: 115 }] } as unknown as TropicalCycloneSnapshot)).toEqual([]);
  });
});
