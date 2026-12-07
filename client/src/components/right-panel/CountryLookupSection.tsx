import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CountryReference } from '@shared/types';

export function CountryLookupSection() {
  const [query, setQuery] = useState('');
  const [countries, setCountries] = useState<CountryReference[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  async function search(event: FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError('');
    setCountries(null);
    try {
      const response = await fetch(`/api/countries?${new URLSearchParams({ q: trimmed })}`, {
        signal: ctrl.signal,
      });
      const data = await response.json() as { countries?: CountryReference[]; error?: string };
      if (!response.ok || !Array.isArray(data.countries)) throw new Error(data.error ?? 'Không thể tra cứu quốc gia.');
      if (!ctrl.signal.aborted) {
        setCountries(data.countries);
      }
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Không thể tra cứu quốc gia.');
    } finally {
      if (abortRef.current === ctrl) {
        setLoading(false);
      }
    }
  }

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-slate-100">Tra cứu quốc gia</h2>
        <span className="font-mono text-[11px] text-slate-400">REST Countries</span>
      </div>
      <form onSubmit={search} className="mt-2 flex gap-2">
        <label className="sr-only" htmlFor="country-search">Tên quốc gia</label>
        <input id="country-search" name="countrySearch" value={query} onChange={(event) => setQuery(event.target.value)} minLength={2} maxLength={80}
          placeholder="Tên quốc gia, ví dụ Vietnam" className="min-h-9 min-w-0 flex-1 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-0 sm:text-xs" />
        <button type="submit" disabled={loading || query.trim().length < 2}
          className="min-h-9 rounded-md border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50 sm:min-h-0">
          {loading ? 'Đang tìm...' : 'Tìm'}
        </button>
      </form>
      {error && <p role="alert" className="mt-2 text-xs text-amber-300">{error}</p>}
      {countries && countries.length === 0 && <p className="mt-2 text-xs text-slate-400">Không tìm thấy quốc gia.</p>}
      {countries && countries.length > 0 && (
        <ul className="mt-2 space-y-1.5 text-xs text-slate-300">
          {countries.map((country) => (
            <li key={country.code} className="rounded-md border border-slate-800/80 bg-slate-900/70 p-2">
              <strong className="text-slate-100">{country.name} ({country.code})</strong>
              <div className="mt-0.5 text-slate-400">Thủ đô: {country.capital ?? 'Không rõ'} · Khu vực: {country.region ?? 'Không rõ'}</div>
              <div className="text-slate-400">Dân số: {country.population?.toLocaleString('vi-VN') ?? 'Không rõ'} · Tiền tệ: {country.currencies.join(', ') || 'Không rõ'}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
