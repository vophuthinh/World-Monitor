import { buildVietnamCyberForecard } from '@shared/cyber-ai-forecard';
import { buildHptExecutiveForecard } from '@shared/hpt-forecard';
import { buildCorridorEscalationForecard } from '@shared/intel-forecard';
import { buildVietnamPolicyForecard } from '@shared/policy-forecard';
import { buildVnNewsAlphaForecard } from '@shared/vn-news-alpha-forecard';

/** The Sitrep, the Q&A context and the ledger all build the same forecards from the same snapshots. */
const MEMO_NOW_TOLERANCE_MS = 60_000;

function sameValue(a: unknown, b: unknown, depth: number): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < MEMO_NOW_TOLERANCE_MS;
  if (depth > 0 && a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return (
      ka.length === kb.length &&
      ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], depth - 1))
    );
  }
  return false;
}

/** Reuses the last result while every input is the same object (snapshots are replaced, not mutated) and `now` is within a minute. */
export function memoizeLast<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let last: { args: A; result: R } | undefined;
  return (...args: A): R => {
    if (last && last.args.length === args.length && args.every((arg, i) => sameValue(arg, last!.args[i], 1))) {
      return last.result;
    }
    const result = fn(...args);
    last = { args, result };
    return result;
  };
}

type CorridorInput = Parameters<typeof buildCorridorEscalationForecard>[0];

const corridorMemo = memoizeLast(buildCorridorEscalationForecard);
// One stripped copy per snapshot object, so the memo can recognise an unchanged snapshot.
const withoutAirports = new WeakMap<object, NonNullable<CorridorInput['vietnamEnv']>>();

/** Airport readings are kept out of the AI prompts, so they are dropped here for every caller. */
export function buildCorridorForecardMemo(input: CorridorInput): ReturnType<typeof buildCorridorEscalationForecard> {
  const env = input.vietnamEnv;
  let stripped = env ? withoutAirports.get(env) : undefined;
  if (env && !stripped) {
    stripped = { ...env, airports: undefined };
    withoutAirports.set(env, stripped);
  }
  return corridorMemo({ ...input, vietnamEnv: stripped ?? null });
}

export const buildVnNewsAlphaForecardMemo = memoizeLast(buildVnNewsAlphaForecard);
export const buildVietnamCyberForecardMemo = memoizeLast(buildVietnamCyberForecard);
export const buildVietnamPolicyForecardMemo = memoizeLast(buildVietnamPolicyForecard);
export const buildHptExecutiveForecardMemo = memoizeLast(buildHptExecutiveForecard);
