import type { VnCorporateActionEvent } from './types';

/** A meeting entry dated on its own execution day is the meeting itself, not an ex-rights date. */
export function isMeetingDateOnly(ev: VnCorporateActionEvent): boolean {
  return ev.kind === 'agm' && ev.exRightDate !== undefined && ev.exRightDate === ev.executionDate;
}
