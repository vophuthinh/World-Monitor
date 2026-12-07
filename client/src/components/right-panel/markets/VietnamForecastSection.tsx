import { useEffect, useState } from 'react';
import { isVietnamForecastStale, type VietnamForecast } from '@shared/macro/vietnam-forecast';

interface ForecastResponse {
  generatedAt: number;
  forecasts: VietnamForecast[];
}

export function VietnamForecastSection({ now }: { now: number }) {
  const [data, setData] = useState<ForecastResponse>();
  const [error, setError] = useState('');
  const month = new Date(now + 7 * 3_600_000).toISOString().slice(0, 7);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const refresh = () => {
      if (pending) return;
      pending = true;
      void fetch('/api/vietnam-forecast', { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error('Không thể tải dữ liệu dự báo từ World Bank.');
          return response.json() as Promise<ForecastResponse>;
        })
        .then((result) => {
          if (!controller.signal.aborted) {
            setData(result);
            setError('');
          }
        })
        .catch((reason: unknown) => {
          if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
        })
        .finally(() => { pending = false; });
    };
    refresh();
    const timer = setInterval(refresh, 5 * 60_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [month]);

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3 text-xs text-slate-200">
      <h2 className="font-mono font-semibold text-slate-100">DỰ BÁO KINH TẾ VIỆT NAM</h2>
      {error && <p role="alert" className="mt-2 text-rose-300">{error}</p>}
      {!data && !error && <p className="mt-2">Đang tải dữ liệu World Bank…</p>}
      {data && (
        <>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {data.forecasts.map((item) => {
              const stale = item.stale || isVietnamForecastStale(item.indicator, item.latestPeriod, now);
              return (
              <div key={item.indicator} className="rounded border border-slate-700 p-2">
                <h3 className="font-semibold">{item.indicator === 'gdp' ? 'GDP thực · đã điều chỉnh mùa vụ' : 'CPI · chưa điều chỉnh mùa vụ'}</h3>
                {!stale && <p className="mt-1">Mới nhất {item.latestPeriod}: {item.latestValue.toFixed(2)}% so với cùng kỳ</p>}
                {!stale && item.forecast !== undefined
                  ? <p className="mt-1 text-cyan-300">Dự báo {item.targetPeriod}: {item.forecast.toFixed(2)}%</p>
                  : <p className="mt-1 text-amber-300">Chưa công bố dự báo: {stale ? 'dữ liệu nguồn đã cũ hoặc không rõ kỳ' : 'mô hình kém hơn mức cơ sở'}.</p>}
                <p className="mt-1 text-slate-400">
                  Kiểm thử {item.evaluationCount} kỳ: MAE mô hình {item.modelMae.toFixed(2)}; cơ sở {item.baselineMae.toFixed(2)} điểm %.
                  Mô hình: {item.model === 'last' ? 'giữ mức kỳ trước' : 'trung bình 4 kỳ'}.
                </p>
              </div>
              );
            })}
          </div>
          <p className="mt-2 text-slate-400">
            Nguồn: World Bank Global Economic Monitor. GDP tính từ chuỗi thực đã điều chỉnh mùa vụ, không đồng nhất với GDP quý chưa điều chỉnh.
            Kiểm thử giả lập trên dữ liệu đã điều chỉnh, không phải dữ liệu công bố thời gian thực; không có khoảng tin cậy.
            Đây không phải lời khuyên đầu tư.
          </p>
          <p className="mt-1 text-slate-400">Cập nhật: {new Date(data.generatedAt).toLocaleString('vi-VN')}</p>
        </>
      )}
    </section>
  );
}
