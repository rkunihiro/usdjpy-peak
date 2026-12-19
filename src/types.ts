export interface RatePoint {
  date: string;
  rate: number;
}

export interface FrankfurterV2RateItem {
  date: string;
  base: string;
  quote: string;
  rate: number;
}

export interface CachedRates {
  from: string;
  to: string;
  fetchedAt: number;
  rates: RatePoint[];
}

export type DataSource = 'api' | 'cache' | 'stale-cache';

export interface PeriodStats {
  high: RatePoint; // 最円安 (USD/JPY 最高値)
  low: RatePoint;  // 最円高 (USD/JPY 最安値)
  latest: RatePoint;
  average: number;
  median: number;
  count: number;
}

export interface FetchRatesResult {
  from: string;
  to: string;
  rates: RatePoint[];
  stats: PeriodStats;
  fetchedAt: number;
  source: DataSource;
}
