import type {
  CachedRates,
  FetchRatesResult,
  FrankfurterV2RateItem,
  PeriodStats,
  RatePoint,
} from './types.ts';

const API_BASE = 'https://api.frankfurter.dev/v2/rates';
const CACHE_PREFIX = 'usdjpy-peak:v2:';
const RECENT_TTL_MS = 6 * 60 * 60 * 1000; // 6時間（日次参照レート向け）
const HISTORICAL_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7日（確定済みの過去期間）
const MAX_CACHE_ENTRIES = 12;

export function formatDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDateRangeForDays(days: number): { from: string; to: string } {
  const end = new Date();
  const start = new Date(end);
  start.setDate(end.getDate() - Math.max(1, days - 1));
  return {
    from: formatDateISO(start),
    to: formatDateISO(end),
  };
}

function getCacheKey(from: string, to: string): string {
  return `${CACHE_PREFIX}${from}:${to}`;
}

function getTtlForRange(to: string): number {
  const today = formatDateISO(new Date());
  return to < today ? HISTORICAL_TTL_MS : RECENT_TTL_MS;
}

function readCache(key: string): CachedRates | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedRates;
    if (
      !parsed ||
      typeof parsed.fetchedAt !== 'number' ||
      !Array.isArray(parsed.rates) ||
      parsed.rates.length === 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function pruneOldCache(): void {
  try {
    const entries: Array<{ key: string; fetchedAt: number }> = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(CACHE_PREFIX)) continue;
      const data = readCache(key);
      entries.push({ key, fetchedAt: data?.fetchedAt ?? 0 });
    }
    if (entries.length <= MAX_CACHE_ENTRIES) return;
    entries.sort((a, b) => a.fetchedAt - b.fetchedAt);
    const removeCount = entries.length - MAX_CACHE_ENTRIES;
    for (let i = 0; i < removeCount; i++) {
      const entry = entries[i];
      if (entry) {
        window.localStorage.removeItem(entry.key);
      }
    }
  } catch {
    // localStorage 制限時は無視
  }
}

function writeCache(key: string, data: CachedRates): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
    pruneOldCache();
  } catch {
    // プライベートモードや容量超過時はメモリ動作にフォールバック
  }
}

export function computeStats(rates: RatePoint[]): PeriodStats {
  const first = rates[0];
  const latest = rates[rates.length - 1];
  if (!first || !latest) {
    throw new Error('指定期間の為替データが見つかりませんでした。');
  }

  let high = first;
  let low = first;
  let sum = 0;

  for (const point of rates) {
    sum += point.rate;
    if (point.rate > high.rate) {
      high = point;
    }
    if (point.rate < low.rate) {
      low = point;
    }
  }

  const sortedRates = rates.map((p) => p.rate).sort((a, b) => a - b);
  const mid = Math.floor(sortedRates.length / 2);
  const midVal = sortedRates[mid] ?? first.rate;
  const median =
    sortedRates.length % 2 === 1
      ? midVal
      : ((sortedRates[mid - 1] ?? midVal) + midVal) / 2;

  return {
    high,
    low,
    latest,
    average: sum / rates.length,
    median,
    count: rates.length,
  };
}

function normalizeRates(items: FrankfurterV2RateItem[]): RatePoint[] {
  const map = new Map<string, number>();
  for (const item of items) {
    if (
      item &&
      item.base === 'USD' &&
      item.quote === 'JPY' &&
      typeof item.date === 'string' &&
      typeof item.rate === 'number' &&
      Number.isFinite(item.rate)
    ) {
      map.set(item.date, item.rate);
    }
  }

  return Array.from(map.entries())
    .map(([date, rate]) => ({ date, rate }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchUsdJpyRates(
  from: string,
  to: string,
  options: { forceRefresh?: boolean; signal?: AbortSignal } = {},
): Promise<FetchRatesResult> {
  if (from > to) {
    throw new Error('開始日は終了日以前の日付を指定してください。');
  }

  const key = getCacheKey(from, to);
  const cached = readCache(key);
  const ttl = getTtlForRange(to);
  const now = Date.now();

  if (!options.forceRefresh && cached && now - cached.fetchedAt < ttl) {
    return {
      from,
      to,
      rates: cached.rates,
      stats: computeStats(cached.rates),
      fetchedAt: cached.fetchedAt,
      source: 'cache',
    };
  }

  const url = new URL(API_BASE);
  url.searchParams.set('base', 'USD');
  url.searchParams.set('quotes', 'JPY');
  url.searchParams.set('from', from);
  url.searchParams.set('to', to);

  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: options.signal ?? null,
    });

    if (!response.ok) {
      throw new Error(`為替データの取得に失敗しました (HTTP ${response.status})`);
    }

    const payload = (await response.json()) as unknown;
    if (!Array.isArray(payload)) {
      throw new Error('APIレスポンスの形式が想定と異なります。');
    }

    const rates = normalizeRates(payload as FrankfurterV2RateItem[]);
    if (rates.length === 0) {
      throw new Error('指定期間に利用可能なUSD/JPYレートがありません。');
    }

    const entry: CachedRates = {
      from,
      to,
      fetchedAt: now,
      rates,
    };
    writeCache(key, entry);

    return {
      from,
      to,
      rates,
      stats: computeStats(rates),
      fetchedAt: now,
      source: 'api',
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (cached && cached.rates.length > 0) {
      return {
        from,
        to,
        rates: cached.rates,
        stats: computeStats(cached.rates),
        fetchedAt: cached.fetchedAt,
        source: 'stale-cache',
      };
    }
    throw err instanceof Error
      ? err
      : new Error('為替データの取得中にエラーが発生しました。');
  }
}
