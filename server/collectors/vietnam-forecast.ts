import {
  resolveVietnamForecastHorizonMs,
  type VietnamMacroBridgeForecard,
} from '@shared/macro/vietnam-bridge-nowcast';
import {
  forecastVietnamSeries,
  isVietnamForecastStale,
  type ForecastObservation,
  type VietnamForecast,
} from '@shared/macro/vietnam-forecast';
import type { ForecastVerificationLedger } from '../lib/forecast-ledger';
import { fetchJsonWithTimeout } from '../lib/http';

interface WorldBankRow {
  date?: string;
  value?: number | null;
}

function parseWorldBankSeries(payload: unknown, frequency: 4 | 12): ForecastObservation[] {
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) {
    throw new Error('Dữ liệu World Bank không đúng định dạng');
  }
  const observations: ForecastObservation[] = [];
  for (const row of payload[1] as WorldBankRow[]) {
    const match = row.date?.match(frequency === 4 ? /^(\d{4})Q([1-4])$/ : /^(\d{4})M(0[1-9]|1[0-2])$/);
    if (!match || typeof row.value !== 'number' || !Number.isFinite(row.value)) continue;
    observations.push({ period: Number(match[1]) * frequency + Number(match[2]) - 1, value: row.value });
  }
  return observations.sort((a, b) => a.period - b.period);
}

export async function fetchVietnamForecasts(now = new Date()): Promise<{ generatedAt: number; forecasts: VietnamForecast[] }> {
  const year = now.getUTCFullYear();
  const base = 'https://api.worldbank.org/v2/country/VNM/indicator';
  const [gdpPayload, cpiPayload] = await Promise.all([
    fetchJsonWithTimeout<unknown>(`${base}/NYGDPMKTPSAKN?source=15&format=json&date=2000Q1:${year}Q4&per_page=500`),
    fetchJsonWithTimeout<unknown>(`${base}/CPTOTSAXNZGY?source=15&format=json&date=2000M01:${year}M12&per_page=500`),
  ]);
  const gdpLevels = parseWorldBankSeries(gdpPayload, 4);
  const previous = new Map(gdpLevels.map((item) => [item.period, item.value]));
  const gdpGrowth = gdpLevels.flatMap((item) => {
    const yearAgo = previous.get(item.period - 4);
    return yearAgo !== undefined && yearAgo > 0
      ? [{ period: item.period, value: (item.value / yearAgo - 1) * 100 }]
      : [];
  });
  const gdp = forecastVietnamSeries('gdp', gdpGrowth, now);
  const cpi = forecastVietnamSeries('cpi', parseWorldBankSeries(cpiPayload, 12), now);
  if (!gdp || !cpi) throw new Error('Không đủ chuỗi GDP quý hoặc CPI tháng liên tục để kiểm thử');
  return { generatedAt: now.getTime(), forecasts: [gdp, cpi] };
}

export function syncVietnamBridgeWithLedger(
  forecard: VietnamMacroBridgeForecard,
  forecastLedger: ForecastVerificationLedger | undefined,
  now: number,
): VietnamMacroBridgeForecard {
  if (!forecastLedger) return forecard;

  const { cpiEnsemble, gdpEnsemble } = forecard;

  // 1. Resolve any pending prior-period CPI / GDP forecasts when latestPeriod matches their targetKey
  if (
    cpiEnsemble.latestPeriod &&
    Number.isFinite(cpiEnsemble.latestValue) &&
    !isVietnamForecastStale('cpi', cpiEnsemble.latestPeriod, now)
  ) {
    forecastLedger.resolveByTarget(
      'vn_cpi',
      cpiEnsemble.latestPeriod,
      cpiEnsemble.latestValue,
      now,
      false,
    );
  }

  if (
    gdpEnsemble.latestPeriod &&
    Number.isFinite(gdpEnsemble.latestValue) &&
    !isVietnamForecastStale('gdp', gdpEnsemble.latestPeriod, now)
  ) {
    forecastLedger.resolveByTarget(
      'vn_gdp',
      gdpEnsemble.latestPeriod,
      gdpEnsemble.latestValue,
      now,
      false,
    );
  }

  // 2. Record non-suppressed forward predictions for targetPeriod against persistence baseline
  if (
    !cpiEnsemble.suppressedReason &&
    cpiEnsemble.mean !== undefined &&
    cpiEnsemble.targetPeriod
  ) {
    forecastLedger.recordForecast({
      domain: 'vn_cpi',
      targetKey: cpiEnsemble.targetPeriod,
      label: `Dự báo CPI Việt Nam ${cpiEnsemble.targetPeriod}`,
      kind: 'continuous',
      issuedAt: now,
      horizonAt: resolveVietnamForecastHorizonMs('cpi', cpiEnsemble.targetPeriod, now),
      predicted: cpiEnsemble.mean,
      naiveBaseline: cpiEnsemble.latestValue,
    });
  }

  if (
    !gdpEnsemble.suppressedReason &&
    gdpEnsemble.mean !== undefined &&
    gdpEnsemble.targetPeriod
  ) {
    forecastLedger.recordForecast({
      domain: 'vn_gdp',
      targetKey: gdpEnsemble.targetPeriod,
      label: `Dự báo GDP thực Việt Nam ${gdpEnsemble.targetPeriod}`,
      kind: 'continuous',
      issuedAt: now,
      horizonAt: resolveVietnamForecastHorizonMs('gdp', gdpEnsemble.targetPeriod, now),
      predicted: gdpEnsemble.mean,
      naiveBaseline: gdpEnsemble.latestValue,
    });
  }

  const latestVerification = forecastLedger.getSummary(now);
  return {
    ...forecard,
    cpiEnsemble: {
      ...cpiEnsemble,
      ...(latestVerification.byDomain.vn_cpi
        ? { ledgerAccuracy: latestVerification.byDomain.vn_cpi }
        : {}),
    },
    gdpEnsemble: {
      ...gdpEnsemble,
      ...(latestVerification.byDomain.vn_gdp
        ? { ledgerAccuracy: latestVerification.byDomain.vn_gdp }
        : {}),
    },
  };
}
