export interface ForecastObservation {
  period: number;
  value: number;
}

export interface VietnamForecast {
  indicator: 'gdp' | 'cpi';
  latestPeriod: string;
  targetPeriod: string;
  latestValue: number;
  forecast?: number;
  model: 'last' | 'mean4';
  baselineMae: number;
  modelMae: number;
  evaluationCount: number;
  stale: boolean;
  underperformed: boolean;
}

function labelPeriod(period: number, frequency: number): string {
  const year = Math.floor(period / frequency);
  const part = period % frequency + 1;
  return frequency === 4 ? `Q${part}/${year}` : `T${part}/${year}`;
}

export function isVietnamForecastStale(indicator: 'gdp' | 'cpi', latestPeriod: string, now: number): boolean {
  const frequency = indicator === 'gdp' ? 4 : 12;
  const match = latestPeriod.match(indicator === 'gdp' ? /^Q([1-4])\/(\d{4})$/ : /^T(1[0-2]|[1-9])\/(\d{4})$/);
  if (!match) return true;
  const latest = Number(match[2]) * frequency + Number(match[1]) - 1;
  const vnNow = new Date(now + 7 * 3_600_000);
  const current = vnNow.getUTCFullYear() * frequency +
    (frequency === 4 ? Math.floor(vnNow.getUTCMonth() / 3) : vnNow.getUTCMonth());
  return latest + 1 < current || latest > current;
}

export function forecastVietnamSeries(
  indicator: 'gdp' | 'cpi',
  observations: ForecastObservation[],
  now: Date,
): VietnamForecast | null {
  const frequency = indicator === 'gdp' ? 4 : 12;
  const sorted = [...observations].sort((a, b) => a.period - b.period);
  const contiguous: ForecastObservation[] = [];
  for (const point of sorted) {
    if (!Number.isInteger(point.period) || !Number.isFinite(point.value)) continue;
    const prev = contiguous[contiguous.length - 1];
    if (prev && point.period === prev.period) {
      contiguous[contiguous.length - 1] = point;
      continue;
    }
    if (prev && point.period !== prev.period + 1) {
      contiguous.length = 0;
    }
    contiguous.push(point);
  }
  const evaluationCount = indicator === 'gdp' ? 12 : 24;
  if (contiguous.length < 2 * evaluationCount + 4) return null;

  const errors = (start: number, end: number) => {
    let baselineError = 0;
    let averageError = 0;
    for (let i = start; i < end; i++) {
      const history = contiguous.slice(i - 4, i);
      const actual = contiguous[i].value;
      baselineError += Math.abs(actual - history[3].value);
      averageError += Math.abs(actual - history.reduce((sum, item) => sum + item.value, 0) / 4);
    }
    return { baselineError, averageError };
  };
  const selection = errors(contiguous.length - 2 * evaluationCount, contiguous.length - evaluationCount);
  const model = selection.averageError < selection.baselineError ? 'mean4' : 'last';
  const evaluation = errors(contiguous.length - evaluationCount, contiguous.length);
  const modelError = model === 'mean4' ? evaluation.averageError : evaluation.baselineError;
  const underperformed = modelError > evaluation.baselineError;
  const latest = contiguous[contiguous.length - 1];
  const target = latest.period + 1;
  const stale = isVietnamForecastStale(indicator, labelPeriod(latest.period, frequency), now.getTime());
  const lastFour = contiguous.slice(-4);
  const predicted = model === 'last'
    ? latest.value
    : lastFour.reduce((sum, item) => sum + item.value, 0) / 4;
  return {
    indicator,
    latestPeriod: labelPeriod(latest.period, frequency),
    targetPeriod: labelPeriod(target, frequency),
    latestValue: latest.value,
    ...(!stale && !underperformed ? { forecast: predicted } : {}),
    model,
    baselineMae: evaluation.baselineError / evaluationCount,
    modelMae: modelError / evaluationCount,
    evaluationCount,
    stale,
    underperformed,
  };
}
