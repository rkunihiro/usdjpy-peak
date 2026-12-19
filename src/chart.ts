import type { PeriodStats, RatePoint } from './types.ts';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

export function renderRateChart(
  container: HTMLElement,
  rates: RatePoint[],
  stats: PeriodStats,
): void {
  if (rates.length === 0) {
    container.innerHTML = '<div class="chart-empty">データがありません</div>';
    return;
  }

  const width = 760;
  const height = 240;
  const padLeft = 56;
  const padRight = 20;
  const padTop = 26;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minRate = stats.low.rate;
  const maxRate = stats.high.rate;
  const spread = maxRate - minRate;
  const padding = spread > 0 ? spread * 0.16 : 1;
  const yMin = minRate - padding;
  const yMax = maxRate + padding;

  const xForIndex = (i: number): number => {
    if (rates.length === 1) return padLeft + plotW / 2;
    return padLeft + (i / (rates.length - 1)) * plotW;
  };

  const yForRate = (rate: number): number => {
    const ratio = (rate - yMin) / (yMax - yMin);
    return padTop + plotH - ratio * plotH;
  };

  const points = rates.map((p, i) => ({
    x: xForIndex(i),
    y: yForRate(p.rate),
    date: p.date,
    rate: p.rate,
  }));

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) {
    container.innerHTML = '<div class="chart-empty">データがありません</div>';
    return;
  }
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${first.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const gridCount = 4;
  const gridLines: string[] = [];
  for (let i = 0; i <= gridCount; i++) {
    const val = yMin + ((yMax - yMin) * i) / gridCount;
    const y = yForRate(val);
    gridLines.push(
      `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" class="chart-grid" />`,
      `<text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="chart-axis-text">${val.toFixed(1)}</text>`,
    );
  }

  const labelStep = Math.max(1, Math.floor((rates.length - 1) / 5));
  const xLabels: string[] = [];
  for (let i = 0; i < rates.length; i += labelStep) {
    const pt = points[i];
    if (!pt) continue;
    xLabels.push(
      `<text x="${pt.x.toFixed(1)}" y="${height - 10}" text-anchor="middle" class="chart-axis-text">${escapeHtml(formatShortDate(pt.date))}</text>`,
    );
  }
  if ((rates.length - 1) % labelStep !== 0 && rates.length > 1) {
    xLabels.push(
      `<text x="${last.x.toFixed(1)}" y="${height - 10}" text-anchor="middle" class="chart-axis-text">${escapeHtml(formatShortDate(last.date))}</text>`,
    );
  }

  const highIdx = rates.findIndex((p) => p.date === stats.high.date);
  const lowIdx = rates.findIndex((p) => p.date === stats.low.date);
  const highPt = points[highIdx >= 0 ? highIdx : 0] ?? first;
  const lowPt = points[lowIdx >= 0 ? lowIdx : 0] ?? first;

  const highLabelAnchor =
    highPt.x > width - 110 ? 'end' : highPt.x < padLeft + 90 ? 'start' : 'middle';
  const lowLabelAnchor =
    lowPt.x > width - 110 ? 'end' : lowPt.x < padLeft + 90 ? 'start' : 'middle';

  const avgY = yForRate(stats.average);

  container.innerHTML = `
    <div class="chart-inner">
      <svg viewBox="0 0 ${width} ${height}" class="rate-chart-svg" role="img" aria-label="USD/JPY 日次参照レート推移グラフ">
        <defs>
          <linearGradient id="usdjpyArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--color-accent)" stop-opacity="0.24" />
            <stop offset="100%" stop-color="var(--color-accent)" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridLines.join('')}
        <line x1="${padLeft}" y1="${avgY.toFixed(1)}" x2="${width - padRight}" y2="${avgY.toFixed(1)}" class="chart-avg-line" />
        <path d="${areaPath}" fill="url(#usdjpyArea)" />
        <path d="${linePath}" class="chart-line" />
        ${xLabels.join('')}
        <circle cx="${highPt.x.toFixed(1)}" cy="${highPt.y.toFixed(1)}" r="5" class="chart-dot-high" />
        <text x="${highPt.x.toFixed(1)}" y="${Math.max(14, highPt.y - 10).toFixed(1)}" text-anchor="${highLabelAnchor}" class="chart-tag-high">最円安 ${stats.high.rate.toFixed(2)}</text>
        <circle cx="${lowPt.x.toFixed(1)}" cy="${lowPt.y.toFixed(1)}" r="5" class="chart-dot-low" />
        <text x="${lowPt.x.toFixed(1)}" y="${Math.min(padTop + plotH + 16, lowPt.y + 18).toFixed(1)}" text-anchor="${lowLabelAnchor}" class="chart-tag-low">最円高 ${stats.low.rate.toFixed(2)}</text>
        <line x1="0" y1="${padTop}" x2="0" y2="${padTop + plotH}" class="chart-cursor" style="display:none" />
        <circle cx="0" cy="0" r="4.5" class="chart-hover-dot" style="display:none" />
        <rect x="${padLeft}" y="${padTop}" width="${plotW}" height="${plotH}" fill="transparent" class="chart-hitbox" />
      </svg>
      <div class="chart-tooltip" style="display:none"></div>
    </div>
  `;

  const svg = container.querySelector<SVGSVGElement>('.rate-chart-svg');
  const hitbox = container.querySelector<SVGRectElement>('.chart-hitbox');
  const cursor = container.querySelector<SVGLineElement>('.chart-cursor');
  const hoverDot = container.querySelector<SVGCircleElement>('.chart-hover-dot');
  const tooltip = container.querySelector<HTMLDivElement>('.chart-tooltip');

  if (!svg || !hitbox || !cursor || !hoverDot || !tooltip) return;

  const updateHover = (clientX: number): void => {
    const rect = svg.getBoundingClientRect();
    const scaleX = width / rect.width;
    const svgX = (clientX - rect.left) * scaleX;
    const clampedX = Math.max(padLeft, Math.min(width - padRight, svgX));
    const ratio = (clampedX - padLeft) / plotW;
    const idx = Math.round(ratio * (points.length - 1));
    const pt = points[Math.max(0, Math.min(points.length - 1, idx))];
    if (!pt) return;

    cursor.setAttribute('x1', pt.x.toFixed(1));
    cursor.setAttribute('x2', pt.x.toFixed(1));
    cursor.style.display = 'block';

    hoverDot.setAttribute('cx', pt.x.toFixed(1));
    hoverDot.setAttribute('cy', pt.y.toFixed(1));
    hoverDot.style.display = 'block';

    tooltip.textContent = `${pt.date} : 1 USD = ${pt.rate.toFixed(2)} JPY`;
    tooltip.style.display = 'block';

    const pct = (pt.x / width) * 100;
    tooltip.style.left = `${Math.min(82, Math.max(18, pct))}%`;
  };

  hitbox.addEventListener('pointermove', (e) => {
    updateHover(e.clientX);
  });

  hitbox.addEventListener('pointerleave', () => {
    cursor.style.display = 'none';
    hoverDot.style.display = 'none';
    tooltip.style.display = 'none';
  });
}
