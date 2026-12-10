import { describe, expect, it } from 'vitest';
import { matchThreatActorProfile } from '../shared/registries/misp-galaxy-profiles';
import { sanitizeSeaSovereigntyText } from '../shared/registries/vietnam-sovereignty';

describe('Active Shared Registries (Sovereignty Text & MISP Galaxy Profiles)', () => {
  it('normalizes foreign sea and archipelago names to canonical Vietnamese sovereignty terms', () => {
    expect(sanitizeSeaSovereigntyText('Vessel transit in South China Sea near Paracel Islands')).toContain('Biển Đông');
    expect(sanitizeSeaSovereigntyText('Patrol activity near Spratly Islands')).toContain('Quần đảo Trường Sa');
  });

  it('matches known APT threat actor profiles from MISP Galaxy catalog', () => {
    const lazarus = matchThreatActorProfile('Lazarus Group campaign targets crypto exchange');
    expect(lazarus).not.toBeNull();
    expect(lazarus?.primaryName).toContain('Lazarus');
  });
});
