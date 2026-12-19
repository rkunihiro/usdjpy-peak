import { fetchUsdJpyRates, formatDateISO, getDateRangeForDays } from './api.ts';
import { renderRateChart } from './chart.ts';
import type { DataSource, FetchRatesResult } from './types.ts';
import './style.css';

const PRESET_DAYS = [30, 60, 90, 180, 365] as const;
const DEFAULT_DAYS = 60;
const QUICK_AMOUNTS = [10, 50, 100, 500, 1000] as const;
const USD_STORAGE_KEY = 'usdjpy-peak:usd-amount';

interface AppState {
  activePreset: number | null;
  from: string;
  to: string;
  usdAmount: number;
  loading: boolean;
  error: string | null;
  result: FetchRatesResult | null;
}

function loadSavedUsd(): number {
  try {
    const raw = window.localStorage.getItem(USD_STORAGE_KEY);
    if (!raw) return 100;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 100;
  } catch {
    return 100;
  }
}

function saveUsd(amount: number): void {
  try {
    window.localStorage.setItem(USD_STORAGE_KEY, String(amount));
  } catch {
    // 無視
  }
}

const initialRange = getDateRangeForDays(DEFAULT_DAYS);

const state: AppState = {
  activePreset: DEFAULT_DAYS,
  from: initialRange.from,
  to: initialRange.to,
  usdAmount: loadSavedUsd(),
  loading: false,
  error: null,
  result: null,
};

let abortController: AbortController | null = null;

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('#app element not found');
}

const jpyFormatter = new Intl.NumberFormat('ja-JP', {
  style: 'currency',
  currency: 'JPY',
  maximumFractionDigits: 0,
});

const usdFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString('ja-JP', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getSourceLabel(source: DataSource): { text: string; cls: string } {
  switch (source) {
    case 'api':
      return { text: 'API取得', cls: 'is-api' };
    case 'cache':
      return { text: 'キャッシュ', cls: '' };
    case 'stale-cache':
      return { text: '古いキャッシュ（オフライン代替）', cls: 'is-stale' };
  }
}

app.innerHTML = `
  <main class="container">
    <header class="header">
      <div>
        <div class="title-row">
          <h1 class="app-title">usdjpy-peak</h1>
          <span class="badge-pair">USD / JPY</span>
        </div>
        <p class="app-subtitle">指定期間の最円安レート（USD/JPY最高値）でドル金額を円換算</p>
      </div>
      <div class="status-bar" id="status-bar"></div>
    </header>

    <section class="card" aria-label="対象期間の選択">
      <div class="controls-top">
        <div class="preset-group" id="preset-group">
          ${PRESET_DAYS.map(
            (days) => `
              <button
                type="button"
                class="btn-preset ${days === DEFAULT_DAYS ? 'is-active' : ''}"
                data-days="${days}"
              >
                直近${days === 365 ? '1年' : `${days}日`}
              </button>
            `,
          ).join('')}
        </div>
        <button type="button" class="btn-refresh" id="btn-refresh">
          最新を取得
        </button>
      </div>
      <form class="custom-range" id="range-form">
        <label class="date-field">
          開始日
          <input type="date" id="input-from" required />
        </label>
        <label class="date-field">
          終了日
          <input type="date" id="input-to" required />
        </label>
        <button type="submit" class="btn-apply" id="btn-apply">期間を適用</button>
        <span class="range-summary" id="range-summary"></span>
      </form>
    </section>

    <div id="error-banner" class="banner-error" style="display:none" role="alert"></div>

    <section class="card card-converter" aria-label="最円安レート換算">
      <p class="section-label">ドル → 円 換算（期間内「最円安」レート基準）</p>
      <div class="converter-grid">
        <div>
          <div class="input-box">
            <span class="currency-prefix">$</span>
            <input
              type="number"
              id="usd-input"
              class="usd-input"
              min="0"
              step="any"
              inputmode="decimal"
              placeholder="100"
              aria-label="ドル金額 (USD)"
            />
          </div>
          <div class="quick-amounts" id="quick-amounts">
            ${QUICK_AMOUNTS.map(
              (amt) => `<button type="button" class="btn-chip" data-usd="${amt}">$${amt.toLocaleString('en-US')}</button>`,
            ).join('')}
          </div>
        </div>
        <div class="converter-arrow" aria-hidden="true">→</div>
        <div class="result-panel">
          <div class="result-label">最円安時（USD/JPY 最高値）の換算額</div>
          <div class="result-jpy" id="result-jpy">—</div>
          <div class="result-meta" id="result-meta">データ取得中...</div>
        </div>
      </div>
      <div class="compare-strip" id="compare-strip"></div>
    </section>

    <section class="stats-grid" aria-label="期間レート統計" id="stats-grid">
      <div class="stat-card is-high">
        <div class="stat-title">最円安（最高値）</div>
        <div class="stat-value" id="stat-high">—</div>
        <div class="stat-date" id="stat-high-date">—</div>
      </div>
      <div class="stat-card is-low">
        <div class="stat-title">最円高（最安値）</div>
        <div class="stat-value" id="stat-low">—</div>
        <div class="stat-date" id="stat-low-date">—</div>
      </div>
      <div class="stat-card">
        <div class="stat-title">最新参照レート</div>
        <div class="stat-value" id="stat-latest">—</div>
        <div class="stat-date" id="stat-latest-date">—</div>
      </div>
      <div class="stat-card">
        <div class="stat-title">期間平均</div>
        <div class="stat-value" id="stat-avg">—</div>
        <div class="stat-date" id="stat-count">—</div>
      </div>
    </section>

    <section class="card" aria-label="為替レート推移">
      <p class="section-label">日次参照レートの推移（ホバーで日付とレートを表示）</p>
      <div id="chart-container">
        <div class="loading-box">データを読み込み中...</div>
      </div>
    </section>

    <footer class="footer">
      <div>
        為替データ提供:
        <a href="https://api.frankfurter.dev" target="_blank" rel="noopener noreferrer">Frankfurter API</a>
        （無料・APIキー不要・日次参照レート）
      </div>
      <div>
        フェアユースへの配慮として取得結果はブラウザの <code>localStorage</code> にキャッシュされます（直近期間は6時間、確定済み過去期間は7日間）。API呼び出しは期間変更時および「最新を取得」押下時のみ行います。
      </div>
    </footer>
  </main>
`;

const statusBar = document.querySelector<HTMLDivElement>('#status-bar')!;
const presetGroup = document.querySelector<HTMLDivElement>('#preset-group')!;
const btnRefresh = document.querySelector<HTMLButtonElement>('#btn-refresh')!;
const rangeForm = document.querySelector<HTMLFormElement>('#range-form')!;
const inputFrom = document.querySelector<HTMLInputElement>('#input-from')!;
const inputTo = document.querySelector<HTMLInputElement>('#input-to')!;
const btnApply = document.querySelector<HTMLButtonElement>('#btn-apply')!;
const rangeSummary = document.querySelector<HTMLSpanElement>('#range-summary')!;
const errorBanner = document.querySelector<HTMLDivElement>('#error-banner')!;
const usdInput = document.querySelector<HTMLInputElement>('#usd-input')!;
const quickAmounts = document.querySelector<HTMLDivElement>('#quick-amounts')!;
const resultJpy = document.querySelector<HTMLDivElement>('#result-jpy')!;
const resultMeta = document.querySelector<HTMLDivElement>('#result-meta')!;
const compareStrip = document.querySelector<HTMLDivElement>('#compare-strip')!;
const statHigh = document.querySelector<HTMLDivElement>('#stat-high')!;
const statHighDate = document.querySelector<HTMLDivElement>('#stat-high-date')!;
const statLow = document.querySelector<HTMLDivElement>('#stat-low')!;
const statLowDate = document.querySelector<HTMLDivElement>('#stat-low-date')!;
const statLatest = document.querySelector<HTMLDivElement>('#stat-latest')!;
const statLatestDate = document.querySelector<HTMLDivElement>('#stat-latest-date')!;
const statAvg = document.querySelector<HTMLDivElement>('#stat-avg')!;
const statCount = document.querySelector<HTMLDivElement>('#stat-count')!;
const chartContainer = document.querySelector<HTMLDivElement>('#chart-container')!;

const todayISO = formatDateISO(new Date());
inputFrom.max = todayISO;
inputTo.max = todayISO;
inputFrom.value = state.from;
inputTo.value = state.to;
usdInput.value = String(state.usdAmount);

function updateConversionDisplay(): void {
  if (!state.result) {
    resultJpy.textContent = '—';
    resultMeta.textContent = state.loading ? 'データ取得中...' : 'データがありません';
    compareStrip.innerHTML = '';
    return;
  }

  const { high, low, average, median } = state.result.stats;
  const amount = Number.isFinite(state.usdAmount) && state.usdAmount >= 0 ? state.usdAmount : 0;
  const peakJpy = amount * high.rate;
  const lowJpy = amount * low.rate;
  const avgJpy = amount * average;
  const medianJpy = amount * median;
  const diffJpy = peakJpy - lowJpy;

  resultJpy.textContent = jpyFormatter.format(Math.round(peakJpy));
  resultMeta.textContent = `$${usdFormatter.format(amount)} × ${high.rate.toFixed(2)} 円（${high.date}）`;

  compareStrip.innerHTML = `
    <div class="compare-item">
      <span class="compare-label">最円高時換算</span>
      <strong class="compare-value">${jpyFormatter.format(Math.round(lowJpy))}</strong>
      <span class="compare-rate">${low.rate.toFixed(2)} 円</span>
    </div>
    <div class="compare-item">
      <span class="compare-label">平均レート換算</span>
      <strong class="compare-value">${jpyFormatter.format(Math.round(avgJpy))}</strong>
      <span class="compare-rate">${average.toFixed(2)} 円</span>
    </div>
    <div class="compare-item">
      <span class="compare-label">中央値レート換算</span>
      <strong class="compare-value">${jpyFormatter.format(Math.round(medianJpy))}</strong>
      <span class="compare-rate">${median.toFixed(2)} 円</span>
    </div>
    <div class="compare-item">
      <span class="compare-label">期間内の差額（最円安 − 最円高）</span>
      <strong class="compare-value">${jpyFormatter.format(Math.round(diffJpy))}</strong>
      <span class="compare-rate">${(high.rate - low.rate).toFixed(2)} 円差</span>
    </div>
  `;
}

function render(): void {
  // プリセットボタンの選択状態
  const buttons = presetGroup.querySelectorAll<HTMLButtonElement>('.btn-preset');
  buttons.forEach((btn) => {
    const days = Number(btn.dataset['days']);
    btn.classList.toggle('is-active', state.activePreset === days);
    btn.disabled = state.loading;
  });

  btnRefresh.disabled = state.loading;
  btnRefresh.textContent = state.loading ? '取得中...' : '最新を取得';
  btnApply.disabled = state.loading;
  inputFrom.value = state.from;
  inputTo.value = state.to;
  rangeSummary.textContent = `${state.from} 〜 ${state.to}`;

  if (state.error) {
    errorBanner.textContent = state.error;
    errorBanner.style.display = 'block';
  } else {
    errorBanner.style.display = 'none';
  }

  if (state.result) {
    const { stats, source, fetchedAt, rates } = state.result;
    const badge = getSourceLabel(source);
    statusBar.innerHTML = `
      <span class="source-badge ${badge.cls}">${badge.text}</span>
      <span>取得: ${formatTimestamp(fetchedAt)}</span>
    `;

    statHigh.innerHTML = `${stats.high.rate.toFixed(2)}<span class="stat-unit">円</span>`;
    statHighDate.textContent = stats.high.date;
    statLow.innerHTML = `${stats.low.rate.toFixed(2)}<span class="stat-unit">円</span>`;
    statLowDate.textContent = stats.low.date;
    statLatest.innerHTML = `${stats.latest.rate.toFixed(2)}<span class="stat-unit">円</span>`;
    statLatestDate.textContent = stats.latest.date;
    statAvg.innerHTML = `${stats.average.toFixed(2)}<span class="stat-unit">円</span>`;
    statCount.textContent = `${stats.count}営業日`;

    renderRateChart(chartContainer, rates, stats);
  } else {
    statHigh.textContent = '—';
    statHighDate.textContent = '—';
    statLow.textContent = '—';
    statLowDate.textContent = '—';
    statLatest.textContent = '—';
    statLatestDate.textContent = '—';
    statAvg.textContent = '—';
    statCount.textContent = '—';

    if (state.loading) {
      statusBar.innerHTML = `<span class="source-badge">読み込み中...</span>`;
      chartContainer.innerHTML = `<div class="loading-box">Frankfurter APIからデータを取得中...</div>`;
    } else {
      statusBar.innerHTML = '';
      chartContainer.innerHTML = `<div class="chart-empty">データを表示できません</div>`;
    }
  }

  updateConversionDisplay();
}

async function loadPeriod(forceRefresh = false): Promise<void> {
  if (abortController) {
    abortController.abort();
  }
  abortController = new AbortController();

  if (state.result && (state.result.from !== state.from || state.result.to !== state.to)) {
    state.result = null;
  }

  state.loading = true;
  state.error = null;
  render();

  try {
    const result = await fetchUsdJpyRates(state.from, state.to, {
      forceRefresh,
      signal: abortController.signal,
    });
    state.result = result;
    state.error =
      result.source === 'stale-cache'
        ? 'APIへの接続に失敗したため、キャッシュ済みの過去データを表示しています。'
        : null;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    state.error =
      err instanceof Error ? err.message : '為替データの取得に失敗しました。';
  } finally {
    state.loading = false;
    render();
  }
}

presetGroup.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLButtonElement>('.btn-preset');
  if (!target) return;
  const days = Number(target.dataset['days']);
  if (!Number.isFinite(days)) return;
  const range = getDateRangeForDays(days);
  state.activePreset = days;
  state.from = range.from;
  state.to = range.to;
  void loadPeriod(false);
});

rangeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const from = inputFrom.value;
  const to = inputTo.value;
  if (!from || !to) return;
  if (from > to) {
    state.error = '開始日は終了日以前の日付を指定してください。';
    render();
    return;
  }
  state.activePreset = null;
  state.from = from;
  state.to = to;
  void loadPeriod(false);
});

btnRefresh.addEventListener('click', () => {
  void loadPeriod(true);
});

usdInput.addEventListener('input', () => {
  const val = parseFloat(usdInput.value);
  state.usdAmount = Number.isFinite(val) && val >= 0 ? val : 0;
  saveUsd(state.usdAmount);
  updateConversionDisplay();
});

quickAmounts.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLButtonElement>('.btn-chip');
  if (!target) return;
  const amt = Number(target.dataset['usd']);
  if (!Number.isFinite(amt)) return;
  state.usdAmount = amt;
  usdInput.value = String(amt);
  saveUsd(amt);
  updateConversionDisplay();
});

void loadPeriod(false);
