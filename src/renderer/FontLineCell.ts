type FontBounds = Pick<TextMetrics, 'fontBoundingBoxAscent' | 'fontBoundingBoxDescent'>;

/** Baseline established by native default-paragraph controls, distinct from spcPct. */
export function defaultParagraphBaseline(
  line: number,
  metrics: FontBounds,
  native?: { ascent: number; descent: number },
): number {
  if (
    native &&
    Number.isFinite(native.ascent) &&
    Number.isFinite(native.descent) &&
    native.ascent > 0 &&
    native.descent >= 0
  )
    return (line * native.ascent) / (native.ascent + native.descent);
  const ascentRatio =
    metrics.fontBoundingBoxAscent /
    (metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent);
  return line * Math.min(0.8, ascentRatio);
}

/** Give mixed-size inline runs native ascent/descent shares without changing glyphs. */
export function normalizePercentageLineCells(
  paragraph: HTMLElement,
  runs: readonly { element: HTMLElement; bold: boolean; italic: boolean }[],
  family: string,
  ratio: number,
): boolean {
  if (!family.trim() || !Number.isFinite(ratio) || ratio <= 1 || ratio > 1.5) return false;
  const canvas = document.createElement('canvas').getContext('2d');
  if (!canvas) return false;
  const placements: { run: (typeof runs)[number]; line: number; shift: number }[] = [];
  for (const run of runs) {
    const size = /^(\d+(?:\.\d+)?)pt$/.exec(run.element.style.fontSize);
    if (!size || Number(size[1]) < 1) return false;
    const points = Number(size[1]);
    const line = ((points * 4) / 3) * 1.2 * ratio;
    const font = `${run.italic ? 'italic' : 'normal'} ${run.bold ? 'bold' : 'normal'} ${points}pt ${family}`;
    canvas.font = font;
    const metrics = canvas.measureText('AgQp');
    if (
      !Number.isFinite(metrics.fontBoundingBoxAscent) ||
      !Number.isFinite(metrics.fontBoundingBoxDescent) ||
      metrics.fontBoundingBoxAscent < 0 ||
      metrics.fontBoundingBoxDescent < 0 ||
      metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent <= 0
    )
      return false;
    placements.push({
      run,
      line,
      shift: line * 0.75 - measureCssLineBaseline(font, line, metrics),
    });
  }
  if (!placements.length) return false;
  // Remove the paragraph's first-run-sized strut. Each physical line can now
  // derive its cell from the runs actually on that line, including wrapped runs.
  paragraph.style.fontFamily = family;
  paragraph.style.fontSize = '0px';
  paragraph.style.lineHeight = '0';
  for (const { run, line, shift } of placements) {
    run.element.style.fontWeight = run.bold ? 'bold' : 'normal';
    run.element.style.fontStyle = run.italic ? 'italic' : 'normal';
    run.element.style.lineHeight = `${line}px`;
    // vertical-align changes the inline cell's ascent/descent. The relative
    // offset cancels that paint displacement, keeping glyph baselines aligned.
    run.element.style.verticalAlign = `${shift}px`;
    run.element.style.position = 'relative';
    run.element.style.top = `${shift}px`;
  }
  return true;
}

/** Measure CSS's alphabetic baseline without inheriting the slide's transforms or UI font. */
export function measureCssLineBaseline(font: string, line: number, metrics: FontBounds): number {
  // CSS rounds some baselines differently from Canvas (notably Trebuchet).
  if (document.body) {
    const cell = document.createElement('span');
    cell.style.cssText =
      'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;white-space:nowrap;contain:layout style paint';
    cell.style.font = font;
    cell.style.lineHeight = `${line}px`;
    cell.setAttribute('aria-hidden', 'true');
    const probe = document.createElement('span');
    probe.style.cssText =
      'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
    cell.append(probe, document.createTextNode('AgQp'));
    document.body.appendChild(cell);
    try {
      const bounds = cell.getBoundingClientRect();
      const baseline = probe.getBoundingClientRect().top - bounds.top;
      if (bounds.height > 0 && Number.isFinite(baseline)) return baseline;
    } finally {
      cell.remove();
    }
  }
  return line / 2 + (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
}
