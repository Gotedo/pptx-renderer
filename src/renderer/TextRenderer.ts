/**
 * Text renderer — converts OOXML text body into HTML DOM elements
 * with full 7-level style inheritance.
 */

import {
  findMatchingLayoutPlaceholder,
  findMatchingMasterPlaceholder,
  getPlaceholderInfo,
  masterPlaceholderType,
} from '../model/placeholderMatching';
import { SafeXmlNode } from '../parser/XmlParser';
import { RenderContext } from './RenderContext';
import {
  defaultParagraphBaseline,
  measureCssLineBaseline,
  normalizePercentageLineCells,
} from './FontLineCell';
import type { TextBody, TextParagraph, TextRun } from '../model/nodes/ShapeNode';
import { PlaceholderInfo } from '../model/nodes/BaseNode';
import { resolveColor, resolveColorToCss, resolveFill } from './StyleResolver';
import { emuToPx, pctToDecimal, angleToDeg } from '../parser/units';
import { parseOoxmlBool } from '../parser/booleans';
import { isExternalTargetMode } from '../parser/RelParser';
import { isAllowedExternalMediaUrl, isAllowedExternalUrl } from '../utils/urlSafety';
import { findMediaByTarget, findMediaByTargetAsync, getOrCreateBlobUrl } from '../utils/media';
import { getEffectiveBodyPrChild, parseTextPercentage } from './TextBodyProperties';
import { cssFontFamilyStack, resolveThemeFontStack } from './fontResolver';
import { resolveSlideNavigationIndex, slideJumpTitle } from './navigation';
import { renderMathFormula } from './MathRenderer';
import { applyFractionFontFallback, applyMusicalSymbolFontFallback } from './FractionFontFallback';
import { alignSingleLineTableText, type ParagraphFontAlignment } from './TableTextLayout';
import { defaultNumberBaselineOffset } from './NumberedTextLayout';
import { percentageLineCell } from './PercentageTextLayout';
import { singleLineBaselineOffset } from './SingleLineTextLayout';
import {
  recordNativeGlyphParagraph,
  recordNativeGlyphSingleLine,
  type NativeHorizontalFrame,
  type NativeParagraphAnchor,
} from './NativeGlyphState';

// ---------------------------------------------------------------------------
// Style Inheritance Helpers
// ---------------------------------------------------------------------------

function compactNumericTokenText(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const token = text.trim();
  if (token.length === 0 || token.length > 32) return undefined;
  return /^[+-]?(?:\d+(?:[.,]\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)\s*(?:%|[A-Za-z]{1,4})?$/.test(
    token,
  )
    ? token
    : undefined;
}

function isCompactNumericToken(text: string | undefined): boolean {
  return compactNumericTokenText(text) !== undefined;
}

function appendWhitespacePreservingText(parent: HTMLElement, text: string): void {
  if (!text) return;
  parent.appendChild(document.createTextNode(text.replace(/ {2}/g, ' \u00a0')));
}

const TERMINAL_HANGING_PUNCTUATION = /^(.*?)(\S)([)\]}〉》」』】〕〗〙〛）］｝”’]+)(\s*)$/su;

function findCompactNumericRunGroups(runs: TextRun[]): Map<number, number> {
  const groups = new Map<number, number>();
  let nextGroupId = 1;

  for (let i = 0; i < runs.length; i++) {
    if (groups.has(i)) continue;

    let text = '';
    let bestEnd = -1;
    for (let j = i; j < runs.length && j < i + 4; j++) {
      const part = runs[j].text;
      if (runs[j].math || part === undefined || part === '\n' || part.includes('\t')) break;
      text += part;
      if (text.trim().length > 32) break;
      if (j > i && isCompactNumericToken(text)) bestEnd = j;
    }

    if (bestEnd > i) {
      const groupId = nextGroupId++;
      for (let k = i; k <= bestEnd; k++) {
        groups.set(k, groupId);
      }
      i = bestEnd;
    }
  }

  return groups;
}

/**
 * Find paragraph properties at a specific indent level from a list style node.
 * Tries lvl{n}pPr (where n = level + 1), then falls back to defPPr.
 */
function findStyleAtLevel(
  styleNode: SafeXmlNode | undefined,
  level: number,
  allowDefault = true,
): SafeXmlNode {
  if (!styleNode || !styleNode.exists()) {
    return new SafeXmlNode(null);
  }
  // Try level-specific style (lvl1pPr, lvl2pPr, etc.)
  const lvlNode = styleNode.child(`lvl${level + 1}pPr`);
  if (lvlNode.exists()) return lvlNode;
  // Fall back to default
  return allowDefault ? styleNode.child('defPPr') : new SafeXmlNode(null);
}

/**
 * Determine the placeholder category for style inheritance.
 * Returns 'title', 'body', or 'other'.
 */
function getPlaceholderCategory(
  placeholder: PlaceholderInfo | undefined,
): 'title' | 'body' | 'other' {
  if (!placeholder || !placeholder.type) return 'other';
  const t = placeholder.type;
  if (t === 'title' || t === 'ctrTitle') return 'title';
  if (
    t === 'body' ||
    t === 'subTitle' ||
    t === 'obj' ||
    t === 'dt' ||
    t === 'ftr' ||
    t === 'sldNum'
  ) {
    return 'body';
  }
  return 'other';
}

/**
 * Extract lstStyle from a placeholder shape node.
 */
function getPlaceholderLstStyle(phNode: SafeXmlNode): SafeXmlNode | undefined {
  const txBody = phNode.child('txBody');
  if (!txBody.exists()) return undefined;
  const lstStyle = txBody.child('lstStyle');
  return lstStyle.exists() ? lstStyle : undefined;
}

/**
 * Merge a source paragraph property node onto a target style object.
 * Later calls override earlier values (higher priority wins).
 */
interface MergedParagraphStyle {
  align?: string;
  fontAlignment?: ParagraphFontAlignment;
  rtl?: boolean;
  /** Whether Office East Asian typography and line-breaking rules are enabled. */
  eastAsianLineBreak?: boolean;
  /** Whether terminal punctuation may hang outside the authored text bounds. */
  hangingPunctuation?: boolean;
  marginLeft?: number;
  textIndent?: number;
  defaultTabSize?: number;
  tabStops?: { position: number; align: string }[];
  lineHeight?: string;
  /** OOXML spcPct as a 0-1 ratio. One Office line is approximately 1.19 CSS em. */
  lineHeightPercent?: number;
  /** True when lineHeight comes from spcPts (absolute pt value). For CJK fonts, CSS line-height
   *  with absolute values may not produce exact spacing because the font's content area can exceed
   *  the line-height. When true, we use block-level line wrappers instead of <br> for line breaks. */
  lineHeightAbsolute?: boolean;
  spaceBefore?: number;
  spaceBeforePct?: number; // percentage of font size (0-1 range)
  spaceAfter?: number;
  spaceAfterPct?: number; // percentage of font size (0-1 range)
  bulletChar?: string;
  bulletFont?: string;
  bulletAutoNum?: string;
  bulletAutoNumStartAt?: number;
  bulletSizePct?: number;
  bulletSizePt?: number;
  bulletColorFollowsText?: boolean;
  bulletNone?: boolean;
  /** When set, bullet color is taken from this OOXML buClr node (a:buClr with srgbClr/schemeClr child). */
  bulletColorNode?: SafeXmlNode;
  defRPr?: SafeXmlNode;
  defRPrs?: SafeXmlNode[];
}

const OFFICE_LINE_HEIGHT_EM = 1.19;

function officeLinePoints(ratio: number, fontSizePt: number): number {
  return Number((ratio * fontSizePt * OFFICE_LINE_HEIGHT_EM).toFixed(3));
}

function mergeParagraphProps(target: MergedParagraphStyle, pPr: SafeXmlNode): void {
  if (!pPr.exists()) return;

  const algn = pPr.attr('algn');
  if (algn) target.align = algn;
  const fontAlgn = pPr.attr('fontAlgn');
  if (
    fontAlgn === 'auto' ||
    fontAlgn === 'base' ||
    fontAlgn === 't' ||
    fontAlgn === 'ctr' ||
    fontAlgn === 'b'
  )
    target.fontAlignment = fontAlgn;

  const rtl = pPr.attr('rtl');
  if (rtl !== undefined) target.rtl = parseOoxmlBool(rtl);

  const eaLnBrk = pPr.attr('eaLnBrk');
  if (eaLnBrk !== undefined) target.eastAsianLineBreak = parseOoxmlBool(eaLnBrk);

  const hangingPunct = pPr.attr('hangingPunct');
  if (hangingPunct !== undefined) target.hangingPunctuation = parseOoxmlBool(hangingPunct);

  const marL = pPr.numAttr('marL');
  if (marL !== undefined) target.marginLeft = emuToPx(marL);

  const indent = pPr.numAttr('indent');
  if (indent !== undefined) target.textIndent = emuToPx(indent);

  const defTabSz = pPr.numAttr('defTabSz');
  if (defTabSz !== undefined) target.defaultTabSize = emuToPx(defTabSz);

  const tabLst = pPr.child('tabLst');
  if (tabLst.exists()) {
    target.tabStops = tabLst
      .children('tab')
      .flatMap((tab) => {
        const position = tab.numAttr('pos');
        return position === undefined
          ? []
          : [{ position: emuToPx(position), align: tab.attr('algn') ?? 'l' }];
      })
      .sort((a, b) => a.position - b.position);
  }

  // Line spacing
  // OOXML spcPct: 100000 = one Office line. PowerPoint's native baseline distance is
  // approximately 1.19× the font size in the native oracle, while CSS unitless
  // line-height 1 is only 1em. Keep the Office line unit explicit before mapping to CSS.
  // IMPORTANT: We must use UNITLESS CSS line-height values (e.g., 1.0, 1.2)
  // instead of percentages (e.g., 100%, 120%). CSS percentage line-height is
  // computed once against the element's own font-size and inherited as a FIXED
  // pixel value — so a parent div with line-height:120% and font-size:16px
  // inherits 19.2px to ALL children, even those with font-size:80pt.
  // Unitless values are inherited as-is and each child recomputes against its
  // own font-size.
  const lnSpc = pPr.child('lnSpc');
  if (lnSpc.exists()) {
    const spcPct = lnSpc.child('spcPct');
    if (spcPct.exists()) {
      const val = parseTextPercentage(spcPct.attr('val'));
      if (val !== undefined) {
        target.lineHeightPercent = val;
        target.lineHeight = `${(val * OFFICE_LINE_HEIGHT_EM).toFixed(3)}`;
        target.lineHeightAbsolute = false;
      }
    }
    const spcPts = lnSpc.child('spcPts');
    if (spcPts.exists()) {
      const val = spcPts.numAttr('val');
      if (val !== undefined) {
        target.lineHeight = `${val / 100}pt`;
        target.lineHeightPercent = undefined;
        target.lineHeightAbsolute = true;
      }
    }
  }

  // Space before
  const spcBef = pPr.child('spcBef');
  if (spcBef.exists()) {
    const spcPts = spcBef.child('spcPts');
    if (spcPts.exists()) {
      const val = spcPts.numAttr('val');
      if (val !== undefined) {
        target.spaceBefore = val / 100;
        target.spaceBeforePct = undefined;
      }
    }
    const spcPct = spcBef.child('spcPct');
    if (spcPct.exists()) {
      const val = parseTextPercentage(spcPct.attr('val'));
      if (val !== undefined) {
        target.spaceBeforePct = val;
        target.spaceBefore = undefined;
      }
    }
  }

  // Space after
  const spcAft = pPr.child('spcAft');
  if (spcAft.exists()) {
    const spcPts = spcAft.child('spcPts');
    if (spcPts.exists()) {
      const val = spcPts.numAttr('val');
      if (val !== undefined) {
        target.spaceAfter = val / 100;
        target.spaceAfterPct = undefined;
      }
    }
    const spcPct = spcAft.child('spcPct');
    if (spcPct.exists()) {
      const val = parseTextPercentage(spcPct.attr('val'));
      if (val !== undefined) {
        target.spaceAfterPct = val;
        target.spaceAfter = undefined;
      }
    }
  }

  // Bullets
  const buChar = pPr.child('buChar');
  if (buChar.exists()) {
    target.bulletAutoNum = undefined;
    target.bulletAutoNumStartAt = undefined;
    target.bulletChar = buChar.attr('char') || '';
    target.bulletNone = false;
  }
  const buAutoNum = pPr.child('buAutoNum');
  if (buAutoNum.exists()) {
    target.bulletChar = undefined;
    target.bulletAutoNumStartAt = undefined;
    target.bulletAutoNum = buAutoNum.attr('type') || 'arabicPeriod';
    const startAt = buAutoNum.numAttr('startAt');
    if (startAt !== undefined) target.bulletAutoNumStartAt = startAt;
    target.bulletNone = false;
  }
  const buNone = pPr.child('buNone');
  if (buNone.exists()) {
    target.bulletNone = true;
    target.bulletChar = undefined;
    target.bulletAutoNum = undefined;
  }
  const buFont = pPr.child('buFont');
  if (buFont.exists()) {
    target.bulletFont = buFont.attr('typeface');
  }
  const buSzPct = pPr.child('buSzPct');
  if (buSzPct.exists()) {
    const val = parseTextPercentage(buSzPct.attr('val'));
    if (val !== undefined) {
      target.bulletSizePct = val;
      target.bulletSizePt = undefined;
    }
  }
  const buSzPts = pPr.child('buSzPts');
  if (buSzPts.exists()) {
    const val = buSzPts.numAttr('val');
    if (val !== undefined) {
      target.bulletSizePt = val / 100;
      target.bulletSizePct = undefined;
    }
  }
  const buSzTx = pPr.child('buSzTx');
  if (buSzTx.exists()) {
    target.bulletSizePct = undefined;
    target.bulletSizePt = undefined;
  }
  // Bullet color follows text color (a:buClrTx). This must override inherited bullet colors.
  const buClrTx = pPr.child('buClrTx');
  if (buClrTx.exists()) {
    target.bulletColorFollowsText = true;
    target.bulletColorNode = undefined;
  }
  // Explicit bullet color (a:buClr); when present overrides buClrTx/defRPr for bullet color.
  const buClr = pPr.child('buClr');
  if (buClr.exists()) {
    target.bulletColorNode = buClr;
    target.bulletColorFollowsText = false;
  }

  // Default run properties (used as fallback for runs without rPr)
  const defRPr = pPr.child('defRPr');
  if (defRPr.exists()) {
    target.defRPr = defRPr;
    target.defRPrs ??= [];
    target.defRPrs.push(defRPr);
  }
}

// ---------------------------------------------------------------------------
// Run Style Resolution
// ---------------------------------------------------------------------------

interface MergedRunStyle {
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  color?: string;
  fontFamily?: string;
  fontFamilyStack?: string[];
  symbolFontFamilyStack?: string[];
  hlinkClick?: string;
  hlinkSlideIndex?: number;
  hlinkTooltip?: string;
  /** Office hyperlink-color extension: theme hyperlink color or the run's text fill. */
  hyperlinkColor?: 'hlink' | 'tx';
  /** Character spacing (tracking) in points — from a:spc @val (hundredths of pt). */
  letterSpacingPt?: number;
  /** Kerning: minimum font size (pt) for kerning; PowerPoint treats 0 as disabled. */
  kern?: number;
  /** Text capitalization: "all" = ALL CAPS, "small" = SMALL CAPS, "none" = normal. */
  cap?: string;
  /** Baseline shift in percentage (positive = superscript, negative = subscript). */
  baseline?: number;
  /** CSS gradient string for text fill (from rPr > gradFill). */
  textGradientCss?: string;
  /** CSS background for text fill (from rPr > pattFill). */
  textPatternCss?: string;
  /** Picture fill node clipped to the run glyphs (from rPr > blipFill). */
  textPictureFill?: SafeXmlNode;
  /** CSS background color for a:highlight. */
  highlightColor?: string;
  /** Explicit underline CSS color from a:uFill. */
  underlineColor?: string;
  /** True when underline color should follow the effective text color. */
  underlineFollowsText?: boolean;
  /** When true, text fill is transparent (a:noFill on rPr). */
  textNoFill?: boolean;
  /** Text outline width in px (from a:ln on rPr). */
  textOutlineWidth?: number;
  /** Text outline CSS color (solid fill on ln). */
  textOutlineColor?: string;
  /** Text outline CSS gradient (gradient fill on ln) — used as mask-image for fade effect. */
  textOutlineGradientCss?: string;
  /** CSS text-shadow fragments from a:rPr/a:effectLst effects. */
  textShadow?: string;
}

function getRunColorKind(rPr: SafeXmlNode | undefined): 'none' | 'defaultTextScheme' | 'explicit' {
  if (!rPr?.exists()) return 'none';
  if (
    rPr.child('gradFill').exists() ||
    rPr.child('pattFill').exists() ||
    rPr.child('blipFill').exists() ||
    rPr.child('noFill').exists()
  ) {
    return 'explicit';
  }
  const solidFill = rPr.child('solidFill');
  if (!solidFill.exists()) return 'none';
  const scheme = solidFill.child('schemeClr').attr('val');
  return scheme === 'tx1' || scheme === 'tx2' ? 'defaultTextScheme' : 'explicit';
}

function mergeRunProps(target: MergedRunStyle, rPr: SafeXmlNode, ctx: RenderContext): void {
  if (!rPr.exists()) return;

  const sz = rPr.numAttr('sz');
  if (sz !== undefined) target.fontSize = sz / 100; // hundredths of point -> pt

  const b = rPr.attr('b');
  if (b !== undefined) target.bold = parseOoxmlBool(b);

  const i = rPr.attr('i');
  if (i !== undefined) target.italic = parseOoxmlBool(i);

  const u = rPr.attr('u');
  if (u !== undefined && u !== 'none') target.underline = true;
  if (u === 'none') target.underline = false;

  const strike = rPr.attr('strike');
  if (strike !== undefined && strike !== 'noStrike') target.strikethrough = true;
  if (strike === 'noStrike') target.strikethrough = false;

  const highlight = rPr.child('highlight');
  if (highlight.exists()) {
    target.highlightColor = resolveColorToCss(highlight, ctx);
  }

  const uFill = rPr.child('uFill');
  if (uFill.exists()) {
    const uSolidFill = uFill.child('solidFill');
    if (uSolidFill.exists()) {
      target.underlineColor = resolveColorToCss(uSolidFill, ctx);
      target.underlineFollowsText = false;
    }
  }
  const uFillTx = rPr.child('uFillTx');
  if (uFillTx.exists()) {
    target.underlineFollowsText = true;
    target.underlineColor = undefined;
  }

  // Color from solidFill or gradFill child
  const solidFill = rPr.child('solidFill');
  if (solidFill.exists()) {
    delete target.textGradientCss;
    delete target.textPatternCss;
    delete target.textPictureFill;
    delete target.textNoFill;
    const { color, alpha } = resolveColor(solidFill, ctx);
    const hex = color.startsWith('#') ? color : `#${color}`;
    if (alpha < 1) {
      const { r, g, b: bl } = hexToRgbInternal(hex);
      target.color = `rgba(${r},${g},${bl},${alpha.toFixed(3)})`;
    } else {
      target.color = hex;
    }
  }
  const gradFill = rPr.child('gradFill');
  if (gradFill.exists()) {
    delete target.color;
    delete target.textPatternCss;
    delete target.textPictureFill;
    delete target.textNoFill;
    const css = resolveGradientForText(gradFill, ctx);
    if (css) target.textGradientCss = css;
  }
  const pattFill = rPr.child('pattFill');
  if (pattFill.exists()) {
    delete target.color;
    delete target.textGradientCss;
    delete target.textPictureFill;
    delete target.textNoFill;
    const css = resolveFill(rPr, ctx);
    if (css) target.textPatternCss = css;
  }
  const blipFill = rPr.child('blipFill');
  if (blipFill.exists()) {
    delete target.color;
    delete target.textGradientCss;
    delete target.textPatternCss;
    delete target.textNoFill;
    target.textPictureFill = blipFill;
  }

  // Font family. Office often writes separate Latin/East Asian typefaces in the
  // same run; keep them as a CSS fallback stack so CJK glyphs use the EA face.
  const fontFamilyStack: string[] = [];
  const languageHints = [rPr.attr('lang'), rPr.attr('altLang')];
  for (const fontNodeName of ['latin', 'ea', 'cs'] as const) {
    const fontNode = rPr.child(fontNodeName);
    if (!fontNode.exists()) continue;
    const typeface = fontNode.attr('typeface');
    if (!typeface) continue;
    fontFamilyStack.push(...resolveThemeFontStack([typeface], ctx, languageHints));
  }
  if (fontFamilyStack.length > 0) {
    target.fontFamily = fontFamilyStack[0];
    target.fontFamilyStack = fontFamilyStack;
  }
  const symbolTypeface = rPr.child('sym').attr('typeface');
  if (symbolTypeface) {
    target.symbolFontFamilyStack = resolveThemeFontStack([symbolTypeface], ctx, languageHints);
  }

  // Hyperlink
  const hlinkClick = rPr.child('hlinkClick');
  if (hlinkClick.exists()) {
    const hyperlinkColor = hlinkClick
      .child('extLst')
      .children('ext')
      .find((ext) => ext.attr('uri') === '{A12FA001-AC4F-418D-AE19-62706E023703}')
      ?.child('hlinkClr')
      .attr('val');
    // A newly authored hyperlink also resets a choice inherited from defRPr.
    target.hyperlinkColor =
      hyperlinkColor === 'tx' || hyperlinkColor === 'hlink' ? hyperlinkColor : undefined;
    // The actual target is in the slide rels, referenced by r:id.
    const rId = hlinkClick.attr('id') ?? hlinkClick.attr('r:id');
    const rel = rId ? ctx.slide.rels.get(rId) : undefined;
    const action = hlinkClick.attr('action');
    const slideIndex = resolveSlideNavigationIndex(ctx, action, rel);
    // The destination also determines hyperlink styling in static renders.
    // A host callback controls navigation, not the authored text appearance.
    if (slideIndex !== undefined) {
      target.hlinkSlideIndex = slideIndex;
      target.hlinkTooltip = hlinkClick.attr('tooltip');
      if (target.underline === undefined) target.underline = true;
    } else if (rel && isExternalTargetMode(rel.targetMode) && isAllowedExternalUrl(rel.target)) {
      target.hlinkClick = rel.target;
      if (target.underline === undefined) target.underline = true;
    }
  }

  // Character spacing (compact/tracking): rPr@spc in hundredths of a point
  const spc = rPr.numAttr('spc');
  if (spc !== undefined) target.letterSpacingPt = spc / 100;

  // Kerning: rPr@kern = minimum font size (hundredths of pt); 0 disables kerning.
  const kern = rPr.numAttr('kern');
  if (kern !== undefined) target.kern = kern / 100;

  // Text capitalization: cap="all" (ALL CAPS) or cap="small" (SMALL CAPS)
  const cap = rPr.attr('cap');
  if (cap !== undefined) target.cap = cap;

  // Baseline shift: positive = superscript, negative = subscript (in 1000ths of percent)
  const baseline = rPr.numAttr('baseline');
  if (baseline !== undefined) target.baseline = baseline;

  const effectLst = rPr.child('effectLst');
  const outerShdw = effectLst.child('outerShdw');
  if (outerShdw.exists()) {
    const textOuterShadow = resolveTextOuterShadow(outerShdw, ctx);
    if (textOuterShadow) appendTextShadow(target, textOuterShadow);
  }

  const glow = effectLst.child('glow');
  if (glow.exists()) {
    const textGlowShadow = resolveTextGlowShadow(glow, ctx);
    if (textGlowShadow) appendTextShadow(target, textGlowShadow);
  }

  // Text noFill: a:noFill on rPr makes text interior transparent
  if (rPr.child('noFill').exists()) {
    delete target.color;
    delete target.textGradientCss;
    delete target.textPatternCss;
    delete target.textPictureFill;
    target.textNoFill = true;
  }

  // Text outline: a:ln on rPr defines text stroke/outline
  const ln = rPr.child('ln');
  if (ln.exists() && !ln.child('noFill').exists()) {
    const lnW = ln.numAttr('w');
    target.textOutlineWidth = lnW ? emuToPx(lnW) : 0.75; // default ~0.75px
    // Solid fill on outline
    const lnSolid = ln.child('solidFill');
    if (lnSolid.exists()) {
      const { color: c, alpha: a } = resolveColor(lnSolid, ctx);
      target.textOutlineColor = colorToCssLocal(c, a);
    }
    // Gradient fill on outline — build CSS gradient for mask effect
    const lnGrad = ln.child('gradFill');
    if (lnGrad.exists()) {
      target.textOutlineGradientCss = resolveGradientForText(lnGrad, ctx);
    }
  }
}

function mergeParagraphDefaultRunProps(
  target: MergedRunStyle,
  paragraphStyle: MergedParagraphStyle,
  ctx: RenderContext,
): void {
  for (const defRPr of paragraphStyle.defRPrs ?? []) {
    mergeRunProps(target, defRPr, ctx);
  }
}

function getParagraphDefaultRunStyle(
  paragraphStyle: MergedParagraphStyle,
  ctx: RenderContext,
): MergedRunStyle {
  const style: MergedRunStyle = {};
  mergeParagraphDefaultRunProps(style, paragraphStyle, ctx);
  return style;
}

/**
 * Minimal hex-to-rgb parser for inline use.
 */
function hexToRgbInternal(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.replace(/^#/, '');
  const num = parseInt(
    cleaned.length === 3
      ? cleaned[0] + cleaned[0] + cleaned[1] + cleaned[1] + cleaned[2] + cleaned[2]
      : cleaned,
    16,
  );
  return { r: (num >> 16) & 0xff, g: (num >> 8) & 0xff, b: num & 0xff };
}

/**
 * Convert resolved color + alpha to CSS color string.
 */
function colorToCssLocal(color: string, alpha: number): string {
  const hex = color.startsWith('#') ? color : `#${color}`;
  if (alpha >= 1) return hex;
  const { r, g, b } = hexToRgbInternal(hex);
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

function resolveTextGlowShadow(glow: SafeXmlNode, ctx: RenderContext): string | undefined {
  const radiusPx = emuToPx(glow.numAttr('rad') ?? 0);
  if (!(radiusPx > 0)) return undefined;

  const { color, alpha } = resolveColor(glow, ctx);
  if (!color || alpha <= 0) return undefined;

  return `0px 0px ${radiusPx.toFixed(1)}px ${colorToCssLocal(color, alpha)}`;
}

function resolveTextOuterShadow(outerShdw: SafeXmlNode, ctx: RenderContext): string | undefined {
  const distPx = emuToPx(outerShdw.numAttr('dist') ?? 0);
  const blurPx = emuToPx(outerShdw.numAttr('blurRad') ?? 0);
  const dirDeg = (outerShdw.numAttr('dir') ?? 0) / 60000;
  const offsetX = distPx * Math.cos((dirDeg * Math.PI) / 180);
  const offsetY = distPx * Math.sin((dirDeg * Math.PI) / 180);

  const { color, alpha } = resolveColor(outerShdw, ctx);
  if (!color || alpha <= 0) return undefined;

  return `${offsetX.toFixed(1)}px ${offsetY.toFixed(1)}px ${blurPx.toFixed(1)}px ${colorToCssLocal(color, alpha)}`;
}

function appendTextShadow(target: MergedRunStyle, shadow: string): void {
  target.textShadow = target.textShadow ? `${target.textShadow}, ${shadow}` : shadow;
}

function getResolvedRunColor(rPr: SafeXmlNode | undefined, ctx: RenderContext): string | undefined {
  if (!rPr?.exists()) return undefined;
  const style: MergedRunStyle = {};
  mergeRunProps(style, rPr, ctx);
  return style.color;
}

function normalizeCssColorForCompare(color: string | undefined): string | undefined {
  if (!color) return undefined;
  const trimmed = color.trim().toLowerCase();
  if (trimmed.startsWith('#')) {
    const { r, g, b } = hexToRgbInternal(trimmed);
    return `${r},${g},${b},1`;
  }
  const match = trimmed.match(/^rgba?\(([^)]+)\)$/);
  if (!match) return trimmed;
  const parts = match[1].split(',').map((part) => part.trim());
  if (parts.length < 3) return trimmed;
  const [r, g, b] = parts;
  const alpha = parts[3] ?? '1';
  return `${Number(r)},${Number(g)},${Number(b)},${Number(alpha)}`;
}

function colorsEqualForCompare(a: string | undefined, b: string | undefined): boolean {
  const normalizedA = normalizeCssColorForCompare(a);
  const normalizedB = normalizeCssColorForCompare(b);
  return normalizedA !== undefined && normalizedA === normalizedB;
}

function hasSrgbSolidFill(rPr: SafeXmlNode | undefined): boolean {
  return rPr?.child('solidFill').child('srgbClr').exists() ?? false;
}

function runHasHyperlink(rPr: SafeXmlNode | undefined): boolean {
  return rPr?.child('hlinkClick').exists() ?? false;
}

function hasRenderableHyperlink(runStyle: MergedRunStyle): boolean {
  return Boolean(runStyle.hlinkClick) || runStyle.hlinkSlideIndex !== undefined;
}

function hasMatchingNonHyperlinkTextColor(
  run: TextRun,
  paragraph: TextParagraph,
  runColor: string | undefined,
  ctx: RenderContext,
): boolean {
  if (!runColor) return false;
  for (const otherRun of paragraph.runs) {
    if (otherRun === run || runHasHyperlink(otherRun.properties)) continue;
    const otherColor = getResolvedRunColor(otherRun.properties, ctx);
    if (colorsEqualForCompare(runColor, otherColor)) return true;
  }
  const endParaColor = getResolvedRunColor(paragraph.endParaRPr, ctx);
  return colorsEqualForCompare(runColor, endParaColor);
}

function shouldUseHyperlinkThemeColor(
  run: TextRun,
  paragraph: TextParagraph,
  runStyle: MergedRunStyle,
  runColorKind: ReturnType<typeof getRunColorKind>,
  hasExplicitRunColor: boolean,
  ctx: RenderContext,
): boolean {
  if (!hasRenderableHyperlink(runStyle)) return false;
  if (runStyle.hyperlinkColor === 'tx') return false;
  if (runStyle.hyperlinkColor === 'hlink') return true;
  if (!hasExplicitRunColor || runColorKind === 'defaultTextScheme') return true;
  if (runColorKind !== 'explicit' || !hasSrgbSolidFill(run.properties)) return false;
  return hasMatchingNonHyperlinkTextColor(run, paragraph, runStyle.color, ctx);
}

/**
 * Resolve a gradient fill node into a CSS linear-gradient string.
 * Used for text outline gradient effects.
 */
function resolveGradientForText(gradFill: SafeXmlNode, ctx: RenderContext): string {
  const gsLst = gradFill.child('gsLst');
  const stops: { position: number; color: string }[] = [];
  for (const gs of gsLst.children('gs')) {
    const pos = gs.numAttr('pos') ?? 0;
    const posPercent = pctToDecimal(pos) * 100;
    const { color, alpha } = resolveColor(gs, ctx);
    stops.push({ position: posPercent, color: colorToCssLocal(color, alpha) });
  }
  if (stops.length === 0) return '';
  stops.sort((a, b) => a.position - b.position);
  const stopsStr = stops.map((s) => `${s.color} ${s.position.toFixed(1)}%`).join(', ');
  const lin = gradFill.child('lin');
  if (lin.exists()) {
    const angle = angleToDeg(lin.numAttr('ang') ?? 0);
    const cssAngle = (angle + 90) % 360;
    return `linear-gradient(${cssAngle.toFixed(1)}deg, ${stopsStr})`;
  }
  return `linear-gradient(180deg, ${stopsStr})`;
}

function applyClippedTextBackground(element: HTMLElement, css: string): void {
  element.style.background = css;
  // jsdom currently drops valid multi-layer background shorthand with
  // background-size. Preserve the generated pattern as longhand declarations too.
  if (!element.style.background && css.includes(' 0 0 / 8px 8px, ')) {
    const layers = css.split(' 0 0 / 8px 8px, ');
    const backgroundColor = layers[layers.length - 1]?.trim();
    const backgroundImages = layers.slice(0, -1).map((layer) => layer.trim());
    if (backgroundImages.length > 0) {
      element.style.backgroundImage = backgroundImages.join(', ');
      element.style.backgroundSize = backgroundImages.map(() => '8px 8px').join(', ');
    }
    if (backgroundColor) {
      element.style.backgroundColor = backgroundColor;
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (element.style as any).webkitBackgroundClip = 'text';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (element.style as any).backgroundClip = 'text';
  element.style.color = 'transparent';
}

function resolveTextPictureUrl(blipFill: SafeXmlNode, ctx: RenderContext): string | undefined {
  const blip = blipFill.child('blip');
  const relId =
    blip.attr('embed') ?? blip.attr('r:embed') ?? blip.attr('link') ?? blip.attr('r:link');
  if (!relId) return undefined;
  const rel = ctx.slide.rels.get(relId);
  if (!rel) return undefined;
  if (isExternalTargetMode(rel.targetMode)) {
    return isAllowedExternalMediaUrl(rel.target, ctx.externalMedia) ? rel.target : undefined;
  }
  const resolved = findMediaByTarget(rel.target, ctx.presentation.media);
  if (!resolved) return undefined;
  return getOrCreateBlobUrl(resolved.mediaPath, resolved.data, ctx.mediaUrlCache);
}

async function resolveTextPictureUrlAsync(
  blipFill: SafeXmlNode,
  ctx: RenderContext,
): Promise<string | undefined> {
  const blip = blipFill.child('blip');
  const relId =
    blip.attr('embed') ?? blip.attr('r:embed') ?? blip.attr('link') ?? blip.attr('r:link');
  if (!relId) return undefined;
  const rel = ctx.slide.rels.get(relId);
  if (!rel) return undefined;
  if (isExternalTargetMode(rel.targetMode)) {
    return isAllowedExternalMediaUrl(rel.target, ctx.externalMedia) ? rel.target : undefined;
  }
  const resolved = await findMediaByTargetAsync(
    rel.target,
    ctx.presentation.media,
    ctx.presentation.mediaResolver,
  );
  if (!resolved) return undefined;
  return getOrCreateBlobUrl(resolved.mediaPath, resolved.data, ctx.mediaUrlCache);
}

function applyClippedTextPicture(element: HTMLElement, blipFill: SafeXmlNode, url: string): void {
  const escapedUrl = url.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  element.style.backgroundImage = `url("${escapedUrl}")`;
  if (blipFill.child('tile').exists()) {
    element.style.backgroundRepeat = 'repeat';
  } else {
    element.style.backgroundSize = '100% 100%';
    element.style.backgroundPosition = 'center';
    element.style.backgroundRepeat = 'no-repeat';
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (element.style as any).webkitBackgroundClip = 'text';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (element.style as any).backgroundClip = 'text';
  element.style.color = 'transparent';
}

function applyTextPictureFill(
  element: HTMLElement,
  blipFill: SafeXmlNode,
  ctx: RenderContext,
): void {
  const immediateUrl = resolveTextPictureUrl(blipFill, ctx);
  if (immediateUrl) {
    applyClippedTextPicture(element, blipFill, immediateUrl);
    return;
  }
  if (!ctx.presentation.mediaResolver) return;

  const task = resolveTextPictureUrlAsync(blipFill, ctx)
    .then((url) => {
      if (!url || ctx.signal?.aborted) return;
      applyClippedTextPicture(element, blipFill, url);
    })
    .catch(() => {
      // Preserve the normal text fallback when lazy package media cannot be loaded.
    });
  ctx.asyncTasks?.push(task);
  if (!ctx.asyncTasks) void task;
}

type ExplicitTabAxis = 'horizontal' | 'vertical';

function appendExplicitTabText(
  element: HTMLElement,
  text: string,
  markers: HTMLElement[],
  axis: ExplicitTabAxis,
): void {
  const parts = text.split('\t');
  for (const [index, part] of parts.entries()) {
    appendWhitespacePreservingText(element, part);
    if (index === parts.length - 1) continue;
    const marker = document.createElement('span');
    marker.dataset.pptxTabStop = 'explicit';
    marker.setAttribute('aria-hidden', 'true');
    marker.style.display = 'inline-block';
    marker.style.width = axis === 'vertical' ? '1px' : '0px';
    marker.style.height = axis === 'vertical' ? '0px' : '1px';
    marker.style.overflow = 'hidden';
    element.appendChild(marker);
    markers.push(marker);
  }
}

function rangeInlineSize(range: Range, axis: ExplicitTabAxis, scale: number): number {
  const rects = Array.from(range.getClientRects()).filter((rect) =>
    axis === 'vertical' ? rect.height > 0 : rect.width > 0,
  );
  if (rects.length === 0) return 0;
  if (axis === 'vertical') {
    const firstColumnRight = rects[0].right;
    const firstColumnRects = rects.filter((rect) => Math.abs(rect.right - firstColumnRight) < 1);
    const top = Math.min(...firstColumnRects.map((rect) => rect.top));
    const bottom = Math.max(...firstColumnRects.map((rect) => rect.bottom));
    return (bottom - top) / scale;
  }
  const firstLineTop = rects[0].top;
  const firstLineRects = rects.filter((rect) => Math.abs(rect.top - firstLineTop) < 1);
  const left = Math.min(...firstLineRects.map((rect) => rect.left));
  const right = Math.max(...firstLineRects.map((rect) => rect.right));
  return (right - left) / scale;
}

function decimalFieldOffset(
  paragraph: HTMLElement,
  marker: HTMLElement,
  nextMarker: HTMLElement | undefined,
  axis: ExplicitTabAxis,
  scale: number,
  fallbackSize: number,
): number {
  const fieldRange = document.createRange();
  fieldRange.setStartAfter(marker);
  if (nextMarker) fieldRange.setEndBefore(nextMarker);
  else fieldRange.setEnd(paragraph, paragraph.childNodes.length);

  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!fieldRange.intersectsNode(node)) continue;
    const decimalIndex = node.data.search(/[.,\u066b\u066c]/);
    if (decimalIndex < 0) continue;

    const beforeDecimal = document.createRange();
    beforeDecimal.setStartAfter(marker);
    beforeDecimal.setEnd(node, decimalIndex);
    const decimalGlyph = document.createRange();
    decimalGlyph.setStart(node, decimalIndex);
    decimalGlyph.setEnd(node, decimalIndex + 1);
    return (
      rangeInlineSize(beforeDecimal, axis, scale) + rangeInlineSize(decimalGlyph, axis, scale) / 2
    );
  }
  return fallbackSize;
}

function nextTabCandidate(
  cursor: number,
  tabStops: NonNullable<MergedParagraphStyle['tabStops']>,
  defaultTabSize: number,
): { position: number; align: string } {
  // Inline boxes use 1/64px layout units. Two measured edges plus scale
  // conversion can leave a reached stop just under its authored coordinate.
  const tolerance = 1 / 32;
  const explicit = tabStops.find((candidate) => candidate.position > cursor + tolerance);
  if (explicit) return explicit;
  return {
    position: (Math.floor((cursor + tolerance) / defaultTabSize) + 1) * defaultTabSize,
    align: 'l',
  };
}

function applyExplicitTabLayout(
  paragraph: HTMLElement,
  markers: HTMLElement[],
  tabStops: NonNullable<MergedParagraphStyle['tabStops']>,
  defaultTabSize: number,
  axis: ExplicitTabAxis,
): void {
  const offsetSize = axis === 'vertical' ? paragraph.offsetHeight : paragraph.offsetWidth;
  if (!paragraph.isConnected || offsetSize <= 0) return;
  const paragraphRect = paragraph.getBoundingClientRect();
  const renderedSize = axis === 'vertical' ? paragraphRect.height : paragraphRect.width;
  // offsetWidth/Height rounds fractional layout sizes to integers. Using it as
  // the scale makes an exact stop appear just before itself, collapsing the next
  // adjacent tab. Preserve the computed border-box size before measuring cursors.
  const css = getComputedStyle(paragraph);
  const axisSize = parseFloat(axis === 'vertical' ? css.height : css.width);
  const sides =
    axis === 'vertical'
      ? [css.paddingTop, css.paddingBottom, css.borderTopWidth, css.borderBottomWidth]
      : [css.paddingLeft, css.paddingRight, css.borderLeftWidth, css.borderRightWidth];
  const layoutSize =
    css.boxSizing === 'border-box'
      ? axisSize
      : axisSize + sides.reduce((sum, value) => sum + (parseFloat(value) || 0), 0);
  const scale =
    renderedSize / (Number.isFinite(layoutSize) && layoutSize > 0 ? layoutSize : offsetSize);
  if (!Number.isFinite(scale) || scale <= 0) return;

  for (const [index, marker] of markers.entries()) {
    if (axis === 'vertical') marker.style.height = '0px';
    else marker.style.width = '0px';
    const markerRect = marker.getBoundingClientRect();
    const cursor =
      axis === 'vertical'
        ? (markerRect.top - paragraphRect.top) / scale
        : (markerRect.left - paragraphRect.left) / scale;
    const nextMarker = markers[index + 1];
    const fieldRange = document.createRange();
    fieldRange.setStartAfter(marker);
    if (nextMarker) fieldRange.setEndBefore(nextMarker);
    else fieldRange.setEnd(paragraph, paragraph.childNodes.length);
    const fieldSize = rangeInlineSize(fieldRange, axis, scale);

    let candidate = nextTabCandidate(cursor, tabStops, defaultTabSize);
    const fieldOffset =
      candidate.align === 'ctr'
        ? fieldSize / 2
        : candidate.align === 'r'
          ? fieldSize
          : candidate.align === 'dec'
            ? decimalFieldOffset(paragraph, marker, nextMarker, axis, scale, fieldSize)
            : 0;
    let spacerSize = candidate.position - cursor - fieldOffset;

    // If an aligned field would overlap the preceding content, advance to the
    // next default interval rather than emitting a negative spacer.
    if (spacerSize < 0) {
      candidate = {
        position: (Math.floor((cursor + fieldOffset) / defaultTabSize) + 1) * defaultTabSize,
        align: candidate.align,
      };
      spacerSize = candidate.position - cursor - fieldOffset;
    }

    marker.dataset.pptxTabAlign = candidate.align;
    marker.dataset.pptxTabPosition = String(candidate.position);
    if (axis === 'vertical') marker.style.height = `${Math.max(0, spacerSize)}px`;
    else marker.style.width = `${Math.max(0, spacerSize)}px`;
  }
}

function withConnectedTextMeasurement(
  paragraph: HTMLElement,
  ctx: RenderContext,
  measure: () => void,
): void {
  if (paragraph.isConnected) {
    measure();
    return;
  }

  const root = ctx.measurementRoot;
  if (!root || root.isConnected || !root.contains(paragraph) || !document.body) return;
  const originalParent = root.parentNode;
  const originalNextSibling = root.nextSibling;
  const previous = {
    position: root.style.position,
    left: root.style.left,
    top: root.style.top,
    visibility: root.style.visibility,
    pointerEvents: root.style.pointerEvents,
    contain: root.style.contain,
  };
  root.style.position = 'fixed';
  root.style.left = '-100000px';
  root.style.top = '0';
  root.style.visibility = 'hidden';
  root.style.pointerEvents = 'none';
  root.style.contain = 'layout style paint';
  document.body.appendChild(root);
  try {
    measure();
  } finally {
    if (originalParent) originalParent.insertBefore(root, originalNextSibling);
    else root.remove();
    root.style.position = previous.position;
    root.style.left = previous.left;
    root.style.top = previous.top;
    root.style.visibility = previous.visibility;
    root.style.pointerEvents = previous.pointerEvents;
    root.style.contain = previous.contain;
  }
}

interface NumberedParagraphRow {
  paragraph: HTMLElement;
  marker: HTMLElement;
  runs: { element: HTMLElement; bold: boolean; italic: boolean }[];
  points: number;
  family: string;
  bold: boolean;
}

interface PercentageParagraphRow {
  paragraph: HTMLElement;
  runs: { element: HTMLElement; bold: boolean; italic: boolean }[];
  points: number;
  ratio: number | undefined;
  eligible: boolean;
  faces: { family: string | undefined; bold: boolean; italic: boolean; text: string }[];
}

interface DefaultSingleLineParagraph {
  paragraph: HTMLElement;
  runs: { element: HTMLElement; bold: boolean; italic: boolean }[];
  points: number;
  family: string;
  bold: boolean;
  italic: boolean;
  text: string;
  horizontalFrame?: NativeHorizontalFrame;
}

/** Paint one default line on the native raster baseline, keeping the original
 * frame, anchor, inline advances and paragraph flow. */
function alignDefaultSingleLine(row: DefaultSingleLineParagraph, ctx: RenderContext): void {
  const root = ctx.measurementRoot;
  const metrics = ctx.fontFaceMetrics?.(row.family, row.bold, row.italic);
  if (
    !root ||
    ctx.groupDepth ||
    ctx.signal?.aborted ||
    !metrics?.windowsLineMetrics ||
    metrics.syntheticBold !== false ||
    !metrics.hasGlyph ||
    [...row.text].some((char) => !/\s/u.test(char) && !metrics.hasGlyph!(char.codePointAt(0)!))
  )
    return;
  withConnectedTextMeasurement(row.paragraph, ctx, () => {
    const box = root.getBoundingClientRect(),
      scale = box.height / ctx.presentation.height;
    if (
      !Number.isFinite(scale) ||
      scale <= 0 ||
      Math.abs(box.width / ctx.presentation.width - scale) > 1e-4
    )
      return;
    for (
      let ancestor: HTMLElement | null = row.paragraph;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      const transform = getComputedStyle(ancestor).transform;
      if (transform && transform !== 'none') {
        if (typeof DOMMatrixReadOnly === 'undefined') return;
        const m = new DOMMatrixReadOnly(transform);
        if (
          !m.is2D ||
          m.b ||
          m.c ||
          m.a <= 0 ||
          m.d <= 0 ||
          (ancestor !== root && root.contains(ancestor) && (m.a !== 1 || m.d !== 1))
        )
          return;
      }
    }
    if (hasWrappedTextRuns(row.paragraph, row.runs, ctx)) return;
    const paragraphCss = getComputedStyle(row.paragraph);
    if (parseFloat(paragraphCss.marginTop) || parseFloat(paragraphCss.marginBottom)) return;
    const parent = row.paragraph.parentElement;
    if (!parent) return;
    const frame = parent.getBoundingClientRect(),
      css = getComputedStyle(parent);
    const anchor = ['normal', 'start', 'flex-start', 'flow-start'].includes(css.justifyContent)
      ? 't'
      : css.justifyContent === 'center'
        ? 'ctr'
        : ['end', 'flex-end', 'flow-end'].includes(css.justifyContent)
          ? 'b'
          : undefined;
    if (!anchor) return;
    const top = (parseFloat(css.paddingTop) || 0) + (parseFloat(css.borderTopWidth) || 0),
      bottom = (parseFloat(css.paddingBottom) || 0) + (parseFloat(css.borderBottomWidth) || 0);
    const offset = singleLineBaselineOffset(
      row.points,
      anchor,
      frame.height / scale - top - bottom,
      metrics.windowsLineMetrics!,
    );
    if (offset === undefined) return;
    const run = row.runs.find((item) => item.element.textContent?.trim());
    if (!run) return;
    const marker = document.createElement('span');
    marker.style.cssText =
      'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline;margin:0;padding:0;border:0';
    run.element.append(marker);
    const current = (marker.getBoundingClientRect().top - box.top) / scale;
    marker.remove();
    run.element.normalize();
    if (!Number.isFinite(current)) return;
    const delta = (frame.top - box.top) / scale + top + offset - current;
    for (const item of row.runs) {
      item.element.style.position = 'relative';
      item.element.style.top = `${(parseFloat(item.element.style.top) || 0) + delta}px`;
    }
    recordNativeGlyphSingleLine(row.paragraph, row.runs, row.family, row.horizontalFrame, ctx);
  });
}

/** A verified prefix owns one cumulative grid. Stop at unsupported layout rather
 * than carrying an estimated advance into subsequent paragraphs. */
function alignPercentageParagraphs(
  rows: readonly PercentageParagraphRow[],
  ctx: RenderContext,
): void {
  const first = rows[0],
    root = ctx.measurementRoot;
  if (!first || !root || ctx.groupDepth || ctx.signal?.aborted) return;
  withConnectedTextMeasurement(first.paragraph, ctx, () => {
    const box = root.getBoundingClientRect(),
      scale = box.height / ctx.presentation.height;
    if (
      !Number.isFinite(scale) ||
      scale <= 0 ||
      Math.abs(box.width / ctx.presentation.width - scale) > 1e-4
    )
      return;
    for (
      let ancestor: HTMLElement | null = first.paragraph;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      const transform = getComputedStyle(ancestor).transform;
      if (transform && transform !== 'none') {
        if (typeof DOMMatrixReadOnly === 'undefined') return;
        const m = new DOMMatrixReadOnly(transform);
        if (!m.is2D || m.b || m.c || m.a <= 0 || m.d <= 0) return;
      }
    }
    const parent = first.paragraph.parentElement;
    if (
      !parent ||
      !['normal', 'start', 'flex-start', 'flow-start'].includes(
        getComputedStyle(parent).justifyContent,
      )
    )
      return;
    const origin = (first.paragraph.getBoundingClientRect().top - box.top) / scale;
    const paint: { row: PercentageParagraphRow; delta: number }[] = [];
    let advance = 0;
    for (const row of rows) {
      const cell = percentageLineCell(row.points, row.ratio ?? 0, advance);
      const css = getComputedStyle(row.paragraph);
      if (
        !row.eligible ||
        !cell ||
        parseFloat(css.marginTop) ||
        parseFloat(css.marginBottom) ||
        Math.abs(row.paragraph.getBoundingClientRect().height / scale - cell.height) > 0.05
      )
        break;
      const fontsVerified = row.faces.every((face) => {
        const metrics = face.family && ctx.fontFaceMetrics?.(face.family, face.bold, face.italic);
        const win = metrics && metrics.windowsLineMetrics;
        return !!(
          metrics &&
          win &&
          metrics.syntheticBold === false &&
          metrics.hasGlyph &&
          Number.isFinite(win.ascent) &&
          Number.isFinite(win.descent) &&
          win.ascent >= 0 &&
          win.descent >= 0 &&
          win.ascent + win.descent > 0 &&
          win.ascent / (win.ascent + win.descent) >= 0.75 &&
          [...face.text].every(
            (char) => /[\s\u200b]/u.test(char) || metrics.hasGlyph!(char.codePointAt(0)!),
          )
        );
      });
      if (!fontsVerified) break;
      const run = row.runs.find(
        (item) => item.element.textContent?.trim() && item.element.textContent !== '\u200b',
      );
      if (run) {
        const marker = document.createElement('span');
        marker.style.cssText =
          'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline;margin:0;padding:0;border:0';
        run.element.append(marker);
        const current = (marker.getBoundingClientRect().top - box.top) / scale;
        marker.remove();
        run.element.normalize();
        if (!Number.isFinite(current)) break;
        paint.push({ row, delta: origin + cell.baseline - current });
      }
      advance += cell.height;
    }
    for (const { row, delta } of paint) {
      for (const run of row.runs) {
        run.element.style.position = 'relative';
        run.element.style.top = `${(parseFloat(run.element.style.top) || 0) + delta}px`;
      }
    }
  });
}

/** Uniform default-number paragraphs share a cumulative raster line grid.
 * Paint only after font/inline work has settled; keep block flow and advances. */
async function alignDefaultNumberedParagraphs(
  rows: readonly NumberedParagraphRow[],
  ctx: RenderContext,
): Promise<void> {
  const first = rows[0],
    root = ctx.measurementRoot;
  if (!first || !root || ctx.signal?.aborted) return;
  const metrics = ctx.fontFaceMetrics?.(first.family, first.bold, false);
  if (!metrics?.windowsLineMetrics || !metrics.hasGlyph) return;
  const offsets = rows.map((_, index) =>
    defaultNumberBaselineOffset(first.points, index, metrics.windowsLineMetrics!),
  );
  if (offsets.some((offset) => offset === undefined)) return;
  if (
    rows.some((row) => {
      const text =
        row.marker.textContent + row.runs.map((run) => run.element.textContent ?? '').join('');
      return [...text].some(
        (char) => !/[\s\u200b]/u.test(char) && !metrics.hasGlyph!(char.codePointAt(0)!),
      );
    })
  )
    return;

  const validLayout = (): boolean => {
    const box = root.getBoundingClientRect(),
      scale = box.height / ctx.presentation.height;
    if (
      !Number.isFinite(scale) ||
      scale <= 0 ||
      Math.abs(box.width / ctx.presentation.width - scale) > 1e-4
    )
      return false;
    for (
      let ancestor: HTMLElement | null = first.paragraph;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      const transform = getComputedStyle(ancestor).transform;
      if (transform && transform !== 'none') {
        if (typeof DOMMatrixReadOnly === 'undefined') return false;
        const m = new DOMMatrixReadOnly(transform);
        if (!m.is2D || m.b || m.c || m.a <= 0 || m.d <= 0) return false;
      }
    }
    return rows.every(
      (row) =>
        !hasWrappedTextRuns(row.paragraph, row.runs, ctx) &&
        Math.abs(row.paragraph.getBoundingClientRect().height / scale - first.points * 1.6) <
          0.05 &&
        parseFloat(row.marker.style.fontSize) === first.points,
    );
  };
  let valid = false;
  withConnectedTextMeasurement(first.paragraph, ctx, () => {
    valid = validLayout();
  });
  if (!valid) return;
  if (
    metrics.syntheticBold === true &&
    (typeof CSS === 'undefined' ||
      !CSS.supports('font-synthesis-weight', 'none') ||
      !CSS.supports('-webkit-text-stroke-width', '1px'))
  )
    return;
  const font =
    metrics.syntheticBold === true
      ? ctx.fontAdvanceFont?.(first.family, first.points, first.bold, false, true)
      : undefined;
  if (metrics.syntheticBold === true) {
    if (!font) return;
    await font.ready;
    if (!font.nativeSyntheticBold || ctx.signal?.aborted) return;
  }
  if (ctx.signal?.aborted) return;
  withConnectedTextMeasurement(first.paragraph, ctx, () => {
    if (!validLayout()) return;
    const box = root.getBoundingClientRect(),
      scale = box.height / ctx.presentation.height;
    const origin = (first.paragraph.getBoundingClientRect().top - box.top) / scale;
    let spacing = 0;
    for (const [index, row] of rows.entries()) {
      if (font) {
        for (const element of [row.marker, ...row.runs.map((run) => run.element)]) {
          element.style.fontFamily = cssFontFamilyStack([font.family, first.family]);
          element.style.setProperty('font-synthesis-weight', 'none');
          element.style.setProperty(
            '-webkit-text-stroke-width',
            `${((first.points * 4) / 3) * 0.02 + 0.16}px`,
          );
          element.style.setProperty('-webkit-text-stroke-color', 'currentColor');
        }
      }
      const run = row.runs.find(
        (item) => item.element.textContent?.trim() && item.element.textContent !== '\u200b',
      );
      if (!run) return;
      const marker = document.createElement('span');
      marker.style.cssText =
        'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline;margin:0;padding:0;border:0';
      run.element.append(marker);
      const current = (marker.getBoundingClientRect().top - box.top) / scale;
      marker.remove();
      run.element.normalize();
      const delta = origin + spacing + offsets[index]! - current;
      for (const element of [row.marker, ...row.runs.map((item) => item.element)]) {
        if (element !== row.marker) element.style.position = 'relative';
        element.style.top = `${(parseFloat(element.style.top) || 0) + delta}px`;
      }
      spacing +=
        (parseFloat(getComputedStyle(row.paragraph).marginBottom) || 0) +
        (rows[index + 1]
          ? parseFloat(getComputedStyle(rows[index + 1].paragraph).marginTop) || 0
          : 0);
    }
  });
}

/** Detect physical lines without letting adjacent inline runs count as wraps. */
function hasWrappedTextRuns(
  paragraph: HTMLElement,
  runs: readonly { element: HTMLElement }[],
  ctx: RenderContext,
): boolean {
  let multiline = false;
  withConnectedTextMeasurement(paragraph, ctx, () => {
    // Rect tops are comparable only in an axis-aligned horizontal text plane.
    for (
      let ancestor: HTMLElement | null = paragraph;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      const transform = getComputedStyle(ancestor).transform;
      if (transform && transform !== 'none') {
        if (typeof DOMMatrixReadOnly === 'undefined') return;
        const matrix = new DOMMatrixReadOnly(transform);
        if (!matrix.is2D || Math.abs(matrix.b) > 1e-5 || Math.abs(matrix.c) > 1e-5) return;
      }
    }
    let first: DOMRect | undefined;
    for (const run of runs) {
      const range = document.createRange();
      range.selectNodeContents(run.element);
      if (typeof range.getClientRects !== 'function') return;
      for (const rect of range.getClientRects()) {
        if (rect.width <= 0 || rect.height <= 0) continue;
        if (!first) first = rect;
        else if (
          Math.abs(rect.top - first.top) > Math.max(1, Math.min(rect.height, first.height) * 0.5)
        ) {
          multiline = true;
          return;
        }
      }
    }
  });
  return multiline;
}

/** Locate UTF-16 offsets across inline font/symbol wrappers. */
function inlineTextRange(element: HTMLElement, start: number, end: number): Range | undefined {
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let offset = 0,
    foundStart = false;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!foundStart && start <= offset + node.length) {
      range.setStart(node, start - offset);
      foundStart = true;
    }
    if (foundStart && end <= offset + node.length) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset += node.length;
  }
}

function inlineBaselineAt(element: HTMLElement, offset: number): number | undefined {
  const range = inlineTextRange(element, offset, offset);
  if (!range) return;
  const marker = document.createElement('span');
  marker.style.cssText =
    'display:inline-block;width:0;height:0;line-height:0;font-size:0;vertical-align:baseline;margin:0;padding:0;border:0';
  range.insertNode(marker);
  const baseline = marker.getBoundingClientRect().top;
  marker.remove();
  element.normalize();
  return baseline;
}

/** Keep the ancestor styles that Range.cloneContents omits for a partial inline. */
function styledTextSlice(
  element: HTMLElement,
  start: number,
  end: number,
): DocumentFragment | undefined {
  if (start === end) return document.createDocumentFragment();
  const range = inlineTextRange(element, start, end);
  if (!range) return;
  let fragment = range.cloneContents();
  let ancestor = range.commonAncestorContainer;
  if (ancestor.nodeType === Node.TEXT_NODE) ancestor = ancestor.parentNode!;
  while (ancestor !== element) {
    const wrapper = ancestor.cloneNode(false);
    wrapper.appendChild(fragment);
    fragment = document.createDocumentFragment();
    fragment.appendChild(wrapper);
    ancestor = ancestor.parentNode!;
  }
  return fragment;
}

function scheduleTerminalHangingPunctuation(
  paragraph: HTMLElement,
  element: HTMLElement,
  text: string,
  ctx: RenderContext,
): void {
  const match = TERMINAL_HANGING_PUNCTUATION.exec(text);
  if (!match) return;
  const [, prefix, anchorGlyph, punctuation] = match;
  const anchorStart = prefix.length;
  const punctuationStart = anchorStart + anchorGlyph.length;
  const punctuationEnd = punctuationStart + punctuation.length;

  const nextFrame = () =>
    new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 0);
      }
    });
  const measure = () => {
    if (ctx.signal?.aborted) return;
    withConnectedTextMeasurement(paragraph, ctx, () => {
      // Re-measure natural flow without flattening fallback or symbol spans.
      for (const hanging of element.querySelectorAll('[data-pptx-hanging-punctuation]'))
        hanging.replaceWith(...hanging.childNodes);
      for (const cluster of element.querySelectorAll('[data-pptx-hanging-punctuation-cluster]'))
        cluster.replaceWith(...cluster.childNodes);
      if (element.textContent?.replace(/\u00a0/g, ' ') !== text.replace(/\u00a0/g, ' ')) return;
      const anchorBaseline = inlineBaselineAt(element, punctuationStart);
      const punctuationBaseline = inlineBaselineAt(element, punctuationEnd);
      const css = getComputedStyle(element);
      const line = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.2;
      // Font boxes differ across fallback faces even on the same physical line.
      if (
        anchorBaseline === undefined ||
        punctuationBaseline === undefined ||
        Math.abs(punctuationBaseline - anchorBaseline) <= Math.max(1, line / 2)
      )
        return;
      const prefix = styledTextSlice(element, 0, anchorStart);
      const anchor = styledTextSlice(element, anchorStart, punctuationStart);
      const punctuationFragment = styledTextSlice(element, punctuationStart, punctuationEnd);
      const trailing = styledTextSlice(element, punctuationEnd, text.length);
      if (!prefix || !anchor || !punctuationFragment || !trailing) return;
      const cluster = document.createElement('span');
      cluster.dataset.pptxHangingPunctuationCluster = 'true';
      cluster.style.cssText = 'display:inline-block;white-space:nowrap';
      cluster.append(anchor);
      const hanging = document.createElement('span');
      hanging.dataset.pptxHangingPunctuation = 'true';
      hanging.style.cssText = 'display:inline-block;width:0;overflow:visible;white-space:nowrap';
      hanging.append(punctuationFragment);
      cluster.append(hanging);
      element.replaceChildren(prefix, cluster, trailing);
    });
  };
  const task = nextFrame()
    .then(() => {
      measure();
      return document.fonts?.ready;
    })
    .then(() => nextFrame())
    .then(() => {
      if (ctx.signal?.aborted) return;
      measure();
    });
  ctx.asyncTasks?.push(task);
  if (!ctx.asyncTasks) void task;
}

function scheduleExplicitTabLayout(
  paragraph: HTMLElement,
  markers: HTMLElement[],
  tabStops: NonNullable<MergedParagraphStyle['tabStops']>,
  defaultTabSize: number,
  ctx: RenderContext,
  axis: ExplicitTabAxis,
): void {
  const nextFrame = () =>
    new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 0);
      }
    });
  const measure = () => {
    if (ctx.signal?.aborted) return;
    withConnectedTextMeasurement(paragraph, ctx, () =>
      applyExplicitTabLayout(paragraph, markers, tabStops, defaultTabSize, axis),
    );
  };
  const task = nextFrame()
    .then(() => {
      measure();
      return document.fonts?.ready;
    })
    .then(() => {
      if (ctx.signal?.aborted) return;
      measure();
    });
  ctx.asyncTasks?.push(task);
  if (!ctx.asyncTasks) void task;
}

// ---------------------------------------------------------------------------
// Bullet Generation
// ---------------------------------------------------------------------------

function generateAutoNumber(type: string, num: number): string {
  switch (type) {
    case 'arabicPeriod':
      return `${num}.`;
    case 'arabicParenR':
      return `${num})`;
    case 'arabicParenBoth':
      return `(${num})`;
    case 'arabicPlain':
      return `${num}`;
    case 'romanUcPeriod':
      return `${toRoman(num)}.`;
    case 'romanLcPeriod':
      return `${toRoman(num).toLowerCase()}.`;
    case 'alphaUcPeriod':
      return `${String.fromCharCode(64 + (((num - 1) % 26) + 1))}.`;
    case 'alphaLcPeriod':
      return `${String.fromCharCode(96 + (((num - 1) % 26) + 1))}.`;
    case 'alphaUcParenR':
      return `${String.fromCharCode(64 + (((num - 1) % 26) + 1))})`;
    case 'alphaLcParenR':
      return `${String.fromCharCode(96 + (((num - 1) % 26) + 1))})`;
    default:
      return `${num}.`;
  }
}

function toRoman(num: number): string {
  const vals = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
  const syms = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I'];
  let result = '';
  let remaining = num;
  for (let i = 0; i < vals.length; i++) {
    while (remaining >= vals[i]) {
      result += syms[i];
      remaining -= vals[i];
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Main Render Function
// ---------------------------------------------------------------------------

/**
 * Render a text body into the provided container element.
 *
 * Implements style inheritance:
 * 1. presentation.defaultTextStyle
 * 2. master.defaultTextStyle
 * 3. master.textStyles[category] (titleStyle / bodyStyle / otherStyle)
 * 4. master placeholder lstStyle
 * 5. layout placeholder lstStyle
 * 6. shape lstStyle
 * 7. paragraph pPr
 * 8. run rPr
 */
/** Optional overrides when rendering text (e.g. table cell style text properties from tcTxStyle). */
export type DrawingMLVerticalTextMode =
  | 'eaVert'
  | 'mongolianVert'
  | 'vert'
  | 'vert270'
  | 'wordArtVert'
  | 'wordArtVertRtl';

interface RenderTextBodyOptions {
  /** Ordinary shape text uses presentation/local levels; master text styles belong to placeholders. */
  isShapeText?: boolean;
  /** Authored content frame in slide pixels, before browser layout rounding. */
  nativeHorizontalFrame?: NativeHorizontalFrame;
  /** Authored content top and available height, before browser line-box rounding. */
  nativeVerticalFrame?: { top: number; height: number };
  /** When set, used as text color when the run has no explicit color (e.g. table style tcTxStyle). */
  cellTextColor?: string;
  /** When set, applies bold from table style tcTxStyle (overrides inherited, yields to explicit run rPr). */
  cellTextBold?: boolean;
  /** When set, applies italic from table style tcTxStyle (overrides inherited, yields to explicit run rPr). */
  cellTextItalic?: boolean;
  /** When set, applies font family from table style tcTxStyle (overrides inherited, yields to explicit run rPr). */
  cellTextFontFamily?: string | string[];
  /** fontRef color from shape style (e.g. SmartArt). Overrides template styles but yields to explicit paragraph/run fills. */
  fontRefColor?: string;
  /** True when the text container uses vertical writing mode. */
  isVerticalText?: boolean;
  /** Effective DrawingML bodyPr@vert mode for mode-specific layout semantics. */
  verticalTextMode?: DrawingMLVerticalTextMode;
  /** Fallback CSS line-height when OOXML inheritance does not specify one. */
  defaultLineHeight?: string;
  /** Tables own their paragraph strut instead of inheriting the host page font. */
  isTableText?: boolean;
  /** The owning table runs these after every cell's font/layout work settles. */
  deferTableTextLayout?: (layout: () => void) => void;
  /** Collapse paragraph spacing outside the first/last visible paragraph. */
  trimOuterParagraphSpacing?: boolean;
  /** Treat absolute line spacing as inter-line spacing for a single-line paragraph. */
  compactSingleLineSpacing?: boolean;
}

function resolvedTextFontStack(
  style: MergedRunStyle,
  properties: SafeXmlNode | undefined,
  ctx: RenderContext,
  cellFamily?: string | string[],
): string[] | undefined {
  const explicit =
    properties?.child('latin').exists() ||
    properties?.child('ea').exists() ||
    properties?.child('cs').exists();
  const family = explicit
    ? (style.fontFamilyStack ?? style.fontFamily)
    : (cellFamily ?? style.fontFamilyStack ?? style.fontFamily);
  if (family) return resolveThemeFontStack(Array.isArray(family) ? family : [family], ctx);
  const fallback = ctx.theme.minorFont.latin || ctx.theme.minorFont.ea;
  return fallback ? [fallback] : undefined;
}

export function resolveTextFields(textBody: TextBody, ctx: RenderContext): TextBody {
  let changed = false;
  const slideNumber = String((ctx.presentation.firstSlideNum ?? 1) + ctx.slide.index);
  const paragraphs = textBody.paragraphs.map((paragraph) => {
    let paragraphChanged = false;
    const runs = paragraph.runs.map((run) => {
      if (run.fieldType?.toLowerCase() !== 'slidenum') return run;
      changed = true;
      paragraphChanged = true;
      return { ...run, text: slideNumber };
    });
    return paragraphChanged ? { ...paragraph, runs } : paragraph;
  });
  return changed ? { ...textBody, paragraphs } : textBody;
}

export function renderTextBody(
  sourceTextBody: TextBody,
  placeholder: PlaceholderInfo | undefined,
  ctx: RenderContext,
  container: HTMLElement,
  options?: RenderTextBodyOptions,
): void {
  const textBody = resolveTextFields(sourceTextBody, ctx);
  const nativeTextAnchor =
    textBody.bodyProperties?.attr('anchor') ?? textBody.layoutBodyProperties?.attr('anchor') ?? 't';
  const topNativeAnchor = nativeTextAnchor === 't';
  const layoutPh = placeholder
    ? findMatchingLayoutPlaceholder(
        ctx.layout.placeholders.map((entry) => entry.node),
        placeholder,
        getPlaceholderInfo,
      )
    : undefined;
  const layoutPhType = layoutPh ? getPlaceholderInfo(layoutPh).type : undefined;
  // Follow the parent's parent: a local slide type does not rewire layout -> master.
  const masterInfo = layoutPh ? { type: layoutPhType } : placeholder;
  const category = getPlaceholderCategory(
    masterInfo ? { type: masterPlaceholderType(masterInfo.type) } : undefined,
  );
  const ordinaryShapeText = options?.isShapeText === true && masterInfo === undefined;
  // ShapeRenderer may already configure fitting/vertical flow. Other callers (tables)
  // need a local whitespace boundary so host pre/nowrap does not leak into paragraphs.
  if (!container.style.whiteSpace) {
    const wrap =
      textBody.bodyProperties?.attr('wrap') ?? textBody.layoutBodyProperties?.attr('wrap');
    container.style.whiteSpace = wrap === 'none' ? 'nowrap' : 'normal';
  }

  // Parse normAutofit from bodyPr (font scaling + line spacing reduction)
  let fontScale = 1;
  let lnSpcReduction = 0;
  const normAutofit = getEffectiveBodyPrChild(textBody, 'normAutofit');
  if (normAutofit?.exists()) {
    const fs = parseTextPercentage(normAutofit.attr('fontScale'));
    if (fs !== undefined) fontScale = fs; // 100000 = 100%
    const lsr = parseTextPercentage(normAutofit.attr('lnSpcReduction'));
    if (lsr !== undefined) lnSpcReduction = lsr; // e.g., 20000 = 20%
  }

  // Native shrinking normAutofit quantizes displayed glyph sizes to whole points.
  // Paragraph sizing remains fractional outside the verified uniform compact
  // spacing lane below. Preserve unscaled/growing, zero and sub-point text.
  const scaledGlyphFontSize = (points: number): number => {
    const scaled = points * fontScale;
    return fontScale > 0 && fontScale < 1 && scaled >= 1 ? Math.round(scaled) : scaled;
  };

  const bulletCounters = new Map<string, number>();
  const visibleParagraphIndexes = textBody.paragraphs
    .map((paragraph, index) => ({
      index,
      visible: paragraph.runs.some((run) => run.text != null && run.text.length > 0),
    }))
    .filter((item) => item.visible)
    .map((item) => item.index);
  const firstVisibleParagraphIndex = visibleParagraphIndexes[0];
  const lastVisibleParagraphIndex = visibleParagraphIndexes[visibleParagraphIndexes.length - 1];
  const singleVisibleParagraph =
    visibleParagraphIndexes.length === 1 ? visibleParagraphIndexes[0] : undefined;
  const numberRows: NumberedParagraphRow[] = [];
  const numberTaskOffset = ctx.asyncTasks?.length ?? 0;
  const percentageRows: PercentageParagraphRow[] = [];
  const percentageTaskOffset = ctx.asyncTasks?.length ?? 0;
  let defaultSingleLine: DefaultSingleLineParagraph | undefined;

  for (const [paragraphIndex, paragraph] of textBody.paragraphs.entries()) {
    const paraDiv = document.createElement('div');
    const nativePaintRuns: { element: HTMLElement; bold: boolean; italic: boolean }[] = [];
    const nativeAdvanceTasks: Promise<void>[] = [];
    paraDiv.style.width = '100%';
    paraDiv.style.minWidth = '0px';
    paraDiv.style.maxWidth = '100%';
    paraDiv.style.boxSizing = 'border-box';
    paraDiv.style.overflowWrap = 'anywhere';
    const level = paragraph.level;
    if (
      options?.verticalTextMode === 'wordArtVert' ||
      options?.verticalTextMode === 'wordArtVertRtl'
    ) {
      paraDiv.style.wordBreak = 'keep-all';
    }
    const hasLineBreaks = paragraph.runs.some((r) => r.text === '\n');
    const isSingleLineAutoFitParagraph =
      options?.compactSingleLineSpacing &&
      paragraphIndex === singleVisibleParagraph &&
      !hasLineBreaks;

    // ---- Build merged paragraph style (7-level inheritance) ----
    const merged: MergedParagraphStyle = {};

    // Level 1: presentation defaultTextStyle
    mergeParagraphProps(merged, findStyleAtLevel(ctx.presentation.defaultTextStyle, level));

    // Level 2: master defaultTextStyle
    if (!ordinaryShapeText) {
      mergeParagraphProps(merged, findStyleAtLevel(ctx.master.defaultTextStyle, level));
    }

    // Level 3: master text styles by category
    const masterTextStyle =
      category === 'title'
        ? ctx.master.textStyles.titleStyle
        : category === 'body'
          ? ctx.master.textStyles.bodyStyle
          : ctx.master.textStyles.otherStyle;
    if (!ordinaryShapeText) {
      mergeParagraphProps(merged, findStyleAtLevel(masterTextStyle, level));
    }

    // Level 4: master placeholder lstStyle
    if (masterInfo) {
      const masterPh = findMatchingMasterPlaceholder(
        ctx.master.placeholders,
        masterInfo.type,
        getPlaceholderInfo,
      );
      if (masterPh) {
        const lstStyle = getPlaceholderLstStyle(masterPh);
        mergeParagraphProps(merged, findStyleAtLevel(lstStyle, level));
      }
    }

    // Level 5: layout placeholder lstStyle
    if (layoutPh) {
      const lstStyle = getPlaceholderLstStyle(layoutPh);
      mergeParagraphProps(merged, findStyleAtLevel(lstStyle, level));
    }

    // Level 6: shape lstStyle
    // PowerPoint does not use a:lstStyle/defPPr as a missing-level fallback for
    // ordinary p:sp text. Keep that fallback for table/placeholder callers.
    mergeParagraphProps(merged, findStyleAtLevel(textBody.listStyle, level, !ordinaryShapeText));

    // Level 7: paragraph pPr
    if (paragraph.properties) {
      mergeParagraphProps(merged, paragraph.properties);
    }

    // ---- Apply paragraph styles ----
    if (merged.align) {
      const alignMap: Record<string, string> = {
        l: 'left',
        ctr: 'center',
        r: 'right',
        just: 'justify',
        justLow: 'justify',
        dist: 'justify',
        thaiDist: 'justify',
      };
      paraDiv.style.textAlign = alignMap[merged.align] || 'left';
    }
    if (merged.rtl !== undefined) {
      paraDiv.style.direction = merged.rtl ? 'rtl' : 'ltr';
    }
    // DrawingML defaults eaLnBrk to true. CSS line-break is inherited, so set an
    // explicit paragraph boundary: `auto` keeps East Asian typographic rules,
    // while `anywhere` models Office's behavior when those rules are disabled.
    paraDiv.style.lineBreak = merged.eastAsianLineBreak === false ? 'anywhere' : 'auto';
    if (merged.marginLeft !== undefined) {
      paraDiv.style.paddingLeft = `${merged.marginLeft}px`;
    }
    if (merged.textIndent !== undefined) {
      paraDiv.style.textIndent = `${merged.textIndent}px`;
    }
    // Compute effective line-height (with optional lnSpcReduction from normAutofit)
    let effectiveLineHeight = merged.lineHeight ?? options?.defaultLineHeight;
    if (effectiveLineHeight) {
      if (lnSpcReduction > 0 && merged.lineHeightPercent !== undefined) {
        effectiveLineHeight = `${(
          Math.max(0, merged.lineHeightPercent - lnSpcReduction) * OFFICE_LINE_HEIGHT_EM
        ).toFixed(3)}`;
      } else if (lnSpcReduction > 0 && !effectiveLineHeight.includes('pt')) {
        const parsed = parseFloat(effectiveLineHeight);
        if (!isNaN(parsed)) {
          effectiveLineHeight = `${Math.max(
            0,
            parsed - lnSpcReduction * OFFICE_LINE_HEIGHT_EM,
          ).toFixed(3)}`;
        }
      }
      if (options?.isVerticalText && !merged.lineHeightAbsolute) {
        effectiveLineHeight = '1';
      } else if (isSingleLineAutoFitParagraph && merged.lineHeightAbsolute) {
        effectiveLineHeight = 'normal';
      }
      paraDiv.style.lineHeight = effectiveLineHeight!;
    }
    const firstVisibleTextRun = paragraph.runs.find(
      (run) => run.text != null && run.text.length > 0 && run.text !== '\n' && run.text !== '\t',
    );
    const hasVisibleRuns = firstVisibleTextRun !== undefined;

    // Keep the paragraph strut aligned with visible text. A leading soft break
    // owns its own run properties and is styled separately in the run loop.
    const defaultRunStyle = getParagraphDefaultRunStyle(merged, ctx);
    const paragraphRunStyle = { ...defaultRunStyle };
    if (options?.cellTextBold !== undefined) paragraphRunStyle.bold = options.cellTextBold;
    if (options?.cellTextItalic !== undefined) paragraphRunStyle.italic = options.cellTextItalic;
    const paragraphRunProperties = firstVisibleTextRun
      ? firstVisibleTextRun.properties
      : (paragraph.runs.find((run) => run.text === '\n' && run.properties)?.properties ??
        paragraph.endParaRPr ??
        paragraph.runs[0]?.properties);
    if (paragraphRunProperties) {
      mergeRunProps(paragraphRunStyle, paragraphRunProperties, ctx);
    }
    const effectiveFontSize = paragraphRunStyle.fontSize ?? 12;
    const paragraphFonts = resolvedTextFontStack(
      paragraphRunStyle,
      paragraphRunProperties,
      ctx,
      options?.cellTextFontFamily,
    );
    const metricFamily = paragraphFonts?.[0];
    const hasExplicitMetricUnit =
      metricFamily !== undefined &&
      ctx.fontLineHeightUnit?.(
        metricFamily,
        paragraphRunStyle.bold === true,
        paragraphRunStyle.italic === true,
      ) !== undefined;
    // Native controls distinguish compact reduced spacing from spacious lines:
    // a uniform compact paragraph uses the quantized glyph's font and size as
    // its strut. Mixed runs and explicit metric/container lanes keep their input.
    const uniformCompactAutofit =
      !options?.isVerticalText &&
      !options?.isTableText &&
      !hasExplicitMetricUnit &&
      paragraph.runs.some((run) => !!run.text?.trim()) &&
      fontScale > 0 &&
      fontScale < 1 &&
      effectiveFontSize * fontScale >= 1 &&
      lnSpcReduction > 0 &&
      merged.lineHeightPercent !== undefined &&
      merged.lineHeightPercent > lnSpcReduction &&
      merged.lineHeightPercent - lnSpcReduction < 1 &&
      paragraph.runs.every((run) => {
        if (run.math || run.properties?.child('sym').exists()) return false;
        if (run.text == null) return true;
        const style = { ...defaultRunStyle };
        if (options?.cellTextBold !== undefined) style.bold = options.cellTextBold;
        if (options?.cellTextItalic !== undefined) style.italic = options.cellTextItalic;
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          style.fontSize === paragraphRunStyle.fontSize &&
          style.bold === paragraphRunStyle.bold &&
          style.italic === paragraphRunStyle.italic &&
          !style.baseline &&
          !paragraphRunStyle.baseline &&
          JSON.stringify(style.fontFamilyStack ?? style.fontFamily) ===
            JSON.stringify(paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily)
        );
      });
    // Browser line boxes include a "strut" based on the block element's own font size.
    // Keep the paragraph block in sync with Office's effective run size so tiny
    // multi-paragraph labels do not inherit a 13px page font and overflow their boxes.
    paraDiv.style.fontSize = `${uniformCompactAutofit ? scaledGlyphFontSize(effectiveFontSize) : effectiveFontSize * fontScale}pt`;
    if (!firstVisibleTextRun) {
      const paragraphFont = paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily;
      if (paragraphFont) paraDiv.style.fontFamily = cssFontFamilyStack(paragraphFont);
    }

    const trimSpaceBefore =
      options?.trimOuterParagraphSpacing && paragraphIndex === firstVisibleParagraphIndex;
    const trimSpaceAfter =
      options?.trimOuterParagraphSpacing && paragraphIndex === lastVisibleParagraphIndex;

    // Native PowerPoint quantizes authored point margins to whole points,
    // including half-up ties. Percentage spacing retains its fractional line unit.
    if (trimSpaceBefore) {
      paraDiv.style.marginTop = '0px';
    } else if (merged.spaceBefore !== undefined) {
      paraDiv.style.marginTop = `${Math.round(merged.spaceBefore)}pt`;
    } else if (merged.spaceBeforePct !== undefined) {
      paraDiv.style.marginTop = `${officeLinePoints(merged.spaceBeforePct, effectiveFontSize)}pt`;
    }
    if (trimSpaceAfter) {
      paraDiv.style.marginBottom = '0px';
    } else if (merged.spaceAfter !== undefined) {
      paraDiv.style.marginBottom = `${Math.round(merged.spaceAfter)}pt`;
    } else if (merged.spaceAfterPct !== undefined) {
      paraDiv.style.marginBottom = `${officeLinePoints(merged.spaceAfterPct, effectiveFontSize)}pt`;
    }

    // The ordinary font cascade needs the same trailing-edge treatment as
    // explicit font metrics. Retaining the last half-leading lifts bottom-
    // anchored text and changes centered text's placement.
    if (
      options?.trimOuterParagraphSpacing &&
      paragraphIndex === textBody.paragraphs.length - 1 &&
      (merged.lineHeightPercent ?? 1) > 1 &&
      !options?.isVerticalText
    ) {
      paraDiv.style.marginBottom = `-${officeLinePoints((merged.lineHeightPercent! - 1) / 2, effectiveFontSize) * fontScale}pt`;
    }

    // Complete host-supplied metric overrides provide a real font line unit.
    // Keep unconfigured fonts on the existing cascade, rather than replacing
    // its calibrated fallback with a constant from one presentation's fonts.
    if ((options?.isTableText || uniformCompactAutofit) && paragraphFonts) {
      paraDiv.style.fontFamily = cssFontFamilyStack(paragraphFonts);
    }
    if (uniformCompactAutofit) {
      paraDiv.style.fontWeight = paragraphRunStyle.bold ? 'bold' : 'normal';
      paraDiv.style.fontStyle = paragraphRunStyle.italic ? 'italic' : 'normal';
    }
    let hasFontMetrics = false;
    const metricRunStyles: {
      element: HTMLElement;
      fallbackWeight: string;
      fallbackStyle: string;
      weight: string;
      style: string;
    }[] = [];
    const keepRunFontStyle = (element: HTMLElement, bold?: boolean, italic?: boolean): void => {
      if (!hasFontMetrics) return;
      const entry = {
        element,
        fallbackWeight: element.style.fontWeight,
        fallbackStyle: element.style.fontStyle,
        weight: bold ? 'bold' : 'normal',
        style: italic ? 'italic' : 'normal',
      };
      metricRunStyles.push(entry);
      element.style.fontWeight = entry.weight;
      element.style.fontStyle = entry.style;
    };
    if (
      metricFamily &&
      ctx.fontLineHeightUnit &&
      !options?.isVerticalText &&
      !merged.lineHeightAbsolute &&
      !paragraph.runs.some((run) => run.math)
    ) {
      const fallback = {
        fontFamily: paraDiv.style.fontFamily,
        fontWeight: paraDiv.style.fontWeight,
        fontStyle: paraDiv.style.fontStyle,
        lineHeight: paraDiv.style.lineHeight,
        marginTop: paraDiv.style.marginTop,
        marginBottom: paraDiv.style.marginBottom,
      };
      const applyFontMetrics = (): boolean => {
        if (ctx.signal?.aborted) return false;
        Object.assign(paraDiv.style, fallback);
        hasFontMetrics = false;
        for (const run of metricRunStyles) {
          run.element.style.fontWeight = run.fallbackWeight;
          run.element.style.fontStyle = run.fallbackStyle;
        }
        const unit = ctx.fontLineHeightUnit!(
          metricFamily,
          paragraphRunStyle.bold === true,
          paragraphRunStyle.italic === true,
        );
        if (unit === undefined || unit <= 0 || !Number.isFinite(unit)) return false;
        hasFontMetrics = true;
        for (const run of metricRunStyles) {
          run.element.style.fontWeight = run.weight;
          run.element.style.fontStyle = run.style;
        }
        paraDiv.style.fontFamily = cssFontFamilyStack(paragraphFonts!);
        paraDiv.style.fontWeight = paragraphRunStyle.bold ? 'bold' : 'normal';
        paraDiv.style.fontStyle = paragraphRunStyle.italic ? 'italic' : 'normal';
        paraDiv.style.lineHeight = String(
          unit * Math.max(0, (merged.lineHeightPercent ?? 1) - lnSpcReduction),
        );
        const linePoints = (ratio: number) => Number((ratio * effectiveFontSize * unit).toFixed(3));
        if (
          !trimSpaceBefore &&
          merged.spaceBefore === undefined &&
          merged.spaceBeforePct !== undefined
        )
          paraDiv.style.marginTop = `${linePoints(merged.spaceBeforePct)}pt`;
        if (
          !trimSpaceAfter &&
          merged.spaceAfter === undefined &&
          merged.spaceAfterPct !== undefined
        )
          paraDiv.style.marginBottom = `${linePoints(merged.spaceAfterPct)}pt`;
        // Native text bounds include the first line's half-leading, but omit
        // the last line's trailing half when paragraph-edge spacing is off.
        if (
          options?.trimOuterParagraphSpacing &&
          paragraphIndex === textBody.paragraphs.length - 1 &&
          (merged.lineHeightPercent ?? 1) > 1
        ) {
          paraDiv.style.marginBottom = `-${linePoints((merged.lineHeightPercent! - 1) / 2) * fontScale}pt`;
        }
        return true;
      };
      if (applyFontMetrics() && ctx.configuredFontsReady) {
        const task = ctx.configuredFontsReady.then(() => {
          applyFontMetrics();
        });
        ctx.asyncTasks?.push(task);
        if (!ctx.asyncTasks) void task.catch(() => undefined);
      }
    }

    // ---- Bullets ----
    // Suppress bullets for metadata placeholders (slide number, date, footer)
    // Also suppress for empty paragraphs (no visible runs) — PowerPoint never shows bullets for them
    const suppressBullet =
      !hasVisibleRuns ||
      placeholder?.type === 'sldNum' ||
      placeholder?.type === 'dt' ||
      placeholder?.type === 'ftr' ||
      placeholder?.type === 'title' ||
      placeholder?.type === 'ctrTitle' ||
      placeholder?.type === 'subTitle';
    let bulletPrefix = '';
    if (!suppressBullet && merged.bulletNone !== true) {
      if (merged.bulletChar) {
        bulletPrefix = merged.bulletChar;
      } else if (merged.bulletAutoNum) {
        const counterKey = `${level}:${merged.bulletAutoNum}`;
        const num = merged.bulletAutoNumStartAt ?? bulletCounters.get(counterKey) ?? 1;
        bulletPrefix = generateAutoNumber(merged.bulletAutoNum, num);
        bulletCounters.set(counterKey, num + 1);
      }
    }

    if (bulletPrefix) {
      const bulletSpan = document.createElement('span');
      bulletSpan.textContent = bulletPrefix + ' ';
      const marginLeft = merged.marginLeft;
      const textIndent = merged.textIndent;
      const useHangingBulletGutter =
        marginLeft !== undefined && marginLeft >= 0 && textIndent !== undefined && textIndent < 0;
      if (useHangingBulletGutter) {
        // PowerPoint keeps an overhanging marker at the text-box edge while
        // retaining the full hanging indent as the marker-to-text gutter.
        const markerLeft = Math.max(0, marginLeft + textIndent);
        const markerWidth = -textIndent;
        const overhang = Math.max(0, -marginLeft - textIndent);
        // Only the first line follows the marker gutter. Wrapped continuation
        // lines retain marL, including when the gutter exceeds that margin.
        paraDiv.style.textIndent = `${overhang}px`;
        bulletSpan.style.textIndent = '0px';
        if (merged.align === 'ctr' || merged.align === 'r') {
          paraDiv.style.paddingLeft = overhang > 0 ? `${marginLeft}px` : '0px';
          paraDiv.style.textIndent = overhang > 0 ? `${-marginLeft}px` : '0px';
          bulletSpan.style.display = 'inline-block';
          bulletSpan.style.width = `${markerWidth}px`;
          bulletSpan.style.whiteSpace = 'pre';
          if (!options?.isVerticalText) {
            // Native bullets share the text baseline without enlarging its line
            // box, even with a different font or a 200% bullet size. A positioned
            // SVG paints at the zero-height gutter's baseline;
            // line-height:0 alone still lets tall font ascenders enlarge a line.
            const marker = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            marker.setAttribute('width', String(markerWidth));
            // SVG disables painting for a zero-sized viewport. Give it a real
            // viewport outside inline flow and allow the glyph to overflow it.
            marker.setAttribute('height', '1');
            marker.style.display = 'block';
            marker.style.position = 'absolute';
            marker.style.left = '0px';
            marker.style.top = '0px';
            marker.style.overflow = 'visible';
            const glyph = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            glyph.setAttribute('x', '0');
            glyph.setAttribute('y', '0');
            glyph.setAttribute('fill', 'currentColor');
            glyph.textContent = bulletPrefix + ' ';
            marker.appendChild(glyph);
            bulletSpan.replaceChildren(marker);
            bulletSpan.style.position = 'relative';
            bulletSpan.style.height = '0px';
            bulletSpan.style.lineHeight = '0';
          }
        } else {
          paraDiv.style.position = 'relative';
          bulletSpan.style.position = 'absolute';
          bulletSpan.style.left = `${markerLeft}px`;
          bulletSpan.style.top = '0px';
          bulletSpan.style.width = `${markerWidth}px`;
          bulletSpan.style.whiteSpace = 'pre';
        }
      }
      const automaticNumber = !!merged.bulletAutoNum && !merged.bulletChar;
      if (automaticNumber || !merged.bulletFont) {
        // Native automatic numbers follow the first text run, including when
        // buFont specifies another face. Character bullets honor buFont below.
        if (paragraphFonts) bulletSpan.style.fontFamily = cssFontFamilyStack(paragraphFonts);
      } else if (merged.bulletFont) {
        bulletSpan.style.fontFamily = cssFontFamilyStack(
          resolveThemeFontStack([merged.bulletFont], ctx),
        );
      }
      const markerBold = automaticNumber && paragraphRunStyle.bold === true;
      const markerItalic = automaticNumber && paragraphRunStyle.italic === true;
      bulletSpan.style.fontWeight = markerBold ? 'bold' : 'normal';
      bulletSpan.style.fontStyle = markerItalic ? 'italic' : 'normal';
      keepRunFontStyle(bulletSpan, markerBold, markerItalic);
      const bulletFontSize = merged.bulletSizePt ?? effectiveFontSize * (merged.bulletSizePct ?? 1);
      bulletSpan.style.fontSize = `${scaledGlyphFontSize(bulletFontSize)}pt`;
      // Bullet color: explicit buClr > first visible run text color > inherited defaults > fallback.
      let bulletColor: string | undefined;
      const firstVisibleRunTextColor = (): string | undefined => {
        if (!firstVisibleTextRun) return undefined;
        const runStyle = getParagraphDefaultRunStyle(merged, ctx);
        if (firstVisibleTextRun.properties) {
          mergeRunProps(runStyle, firstVisibleTextRun.properties, ctx);
        }
        return (
          runStyle.color ??
          options?.fontRefColor ??
          options?.cellTextColor ??
          (runStyle.textNoFill ? 'transparent' : undefined)
        );
      };
      if (merged.bulletColorNode && merged.bulletColorNode.exists()) {
        bulletColor = resolveColorToCss(merged.bulletColorNode, ctx);
      }
      if (bulletColor === undefined) {
        bulletColor = firstVisibleRunTextColor();
      }
      // Fallback: check shape's lstStyle defRPr for color (same as run fallback)
      if (bulletColor === undefined && textBody.listStyle) {
        const lstStyleLevel = findStyleAtLevel(textBody.listStyle, level, !ordinaryShapeText);
        if (lstStyleLevel.exists()) {
          const lstDefRPr = lstStyleLevel.child('defRPr');
          if (lstDefRPr.exists()) {
            const fallbackStyle: MergedRunStyle = {};
            mergeRunProps(fallbackStyle, lstDefRPr, ctx);
            if (fallbackStyle.color !== undefined) {
              bulletColor = fallbackStyle.color;
            }
          }
        }
      }
      bulletSpan.style.color =
        bulletColor ?? options?.fontRefColor ?? options?.cellTextColor ?? '#000000';
      paraDiv.appendChild(bulletSpan);
    }

    // ---- Render runs ----
    const compactNumericRunGroups = findCompactNumericRunGroups(paragraph.runs);
    const compactNumericGroupElements = new Map<number, HTMLElement>();
    const terminalHangingCandidates: { element: HTMLElement; text: string }[] = [];
    let lastContentRunIndex = -1;
    for (let index = paragraph.runs.length - 1; index >= 0; index--) {
      const run = paragraph.runs[index];
      if (run.math || (run.text !== undefined && run.text.length > 0)) {
        lastContentRunIndex = index;
        break;
      }
    }
    const explicitTabMarkers: HTMLElement[] = [];
    const hasSupportedVerticalTabAlignment =
      !options?.isVerticalText || merged.tabStops?.every((tab) => tab.align === 'l');
    // CSS skips a default stop when its gap is less than half a space glyph.
    // Office uses the authored grid even for that small gap. Reuse the measured
    // tab layout for horizontal LTR defaults; keep unverified axes/alignment on CSS.
    const canResolveExplicitTabs =
      (!!merged.tabStops?.length ||
        (!options?.isVerticalText && (merged.defaultTabSize ?? 96) > 0)) &&
      merged.rtl !== true &&
      hasSupportedVerticalTabAlignment &&
      (merged.align === undefined || merged.align === 'l');
    const explicitTabAxis: ExplicitTabAxis = options?.isVerticalText ? 'vertical' : 'horizontal';
    if (options?.isVerticalText) {
      // Vertical DrawingML advances on the physical Y axis. Give each paragraph
      // the text-frame height for wrapping and let its column shrink to content
      // so the parent flex container can place the column horizontally.
      paraDiv.style.width = 'auto';
      paraDiv.style.maxWidth = 'none';
      paraDiv.style.height = '100%';
      paraDiv.style.minHeight = '0px';
      paraDiv.style.maxHeight = '100%';
    }
    if (!hasVisibleRuns) {
      // Empty paragraph — still need to maintain spacing
      paraDiv.appendChild(document.createElement('br'));
    }

    // When line spacing is absolute (spcPts) and paragraph has line breaks,
    // wrap each line in a block-level div with explicit height. This ensures
    // exact spacing regardless of font metrics (CJK fonts e.g. Microsoft YaHei have
    // content areas taller than font-size, causing CSS line-height to be
    // overridden by the font's natural spacing).
    // Set tab-size when paragraph contains tab characters (default OOXML tab spacing = 914400 EMU = 96px)
    if (paragraph.runs.some((r) => r.text?.includes('\t'))) {
      const defaultTabPx = merged.defaultTabSize ?? 96; // 914400 EMU at 96 dpi
      paraDiv.style.tabSize = `${defaultTabPx}px`;
    }
    const useLineWrappers = merged.lineHeightAbsolute && hasLineBreaks && effectiveLineHeight;
    let currentLineDiv: HTMLElement | null = null;
    if (useLineWrappers) {
      currentLineDiv = document.createElement('div');
      currentLineDiv.style.height = effectiveLineHeight!;
      currentLineDiv.style.overflow = 'visible';
      paraDiv.appendChild(currentLineDiv);
    }

    for (const [runIndex, run] of paragraph.runs.entries()) {
      if (run.text === '\n' && useLineWrappers) {
        // Absolute line spacing owns the line height, so start the next fixed-height line.
        currentLineDiv = document.createElement('div');
        currentLineDiv.style.height = effectiveLineHeight!;
        currentLineDiv.style.overflow = 'visible';
        paraDiv.appendChild(currentLineDiv);
        continue;
      }

      // Build merged run style
      const runStyle: MergedRunStyle = {};

      // Apply default run properties from merged paragraph defRPr
      mergeParagraphDefaultRunProps(runStyle, merged, ctx);

      // Level 8: run rPr
      if (run.properties) {
        mergeRunProps(runStyle, run.properties, ctx);
      }

      // Fallback: if no color resolved yet, check the shape's lstStyle defRPr.
      // This handles the case where paragraph pPr has an empty <a:defRPr/> that
      // overwrites the lstStyle's defRPr (which may carry solidFill color).
      if (runStyle.color === undefined && textBody.listStyle) {
        const lstStyleLevel = findStyleAtLevel(textBody.listStyle, level, !ordinaryShapeText);
        if (lstStyleLevel.exists()) {
          const lstDefRPr = lstStyleLevel.child('defRPr');
          if (lstDefRPr.exists()) {
            const fallbackStyle: MergedRunStyle = {};
            mergeRunProps(fallbackStyle, lstDefRPr, ctx);
            if (fallbackStyle.color !== undefined) {
              runStyle.color = fallbackStyle.color;
            }
          }
        }
      }

      // Determine if this should be a link
      let element: HTMLElement;
      if (run.text === '\n') {
        element = document.createElement('span');
      } else if (run.math) {
        element = renderMathFormula(run.math);
      } else if (runStyle.hlinkSlideIndex !== undefined) {
        const span = document.createElement('span');
        const slideIndex = runStyle.hlinkSlideIndex;
        span.setAttribute('role', 'link');
        span.tabIndex = 0;
        span.title = runStyle.hlinkTooltip || slideJumpTitle(slideIndex);
        span.style.cursor = 'pointer';
        span.addEventListener('click', (e) => {
          e.stopPropagation();
          ctx.onNavigate?.({ slideIndex });
        });
        span.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          e.stopPropagation();
          ctx.onNavigate?.({ slideIndex });
        });
        element = span;
      } else if (runStyle.hlinkClick) {
        const a = document.createElement('a');
        a.href = runStyle.hlinkClick;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        element = a;
      } else {
        element = document.createElement('span');
      }

      // Preserve repeated spaces without introducing nonbreaking characters at
      // automatic line boundaries. Tabs retain their separate stop-layout path.
      const compactNumericToken = run.math ? undefined : compactNumericTokenText(run.text);
      const usesElementLevelTextPaint =
        !!runStyle.textGradientCss ||
        !!runStyle.textPatternCss ||
        !!runStyle.textPictureFill ||
        !!runStyle.textNoFill ||
        runStyle.textOutlineWidth !== undefined ||
        !!runStyle.textOutlineColor ||
        !!runStyle.textOutlineGradientCss;
      const shouldSplitCompactNumericToken =
        !!run.text &&
        !!compactNumericToken &&
        run.text !== compactNumericToken &&
        !usesElementLevelTextPaint;
      if (run.text === '\n') {
        element.appendChild(document.createElement('br'));
      } else if (run.math) {
        // The MathML subtree already carries the formula text and topology.
      } else if (canResolveExplicitTabs && run.text?.includes('\t')) {
        appendExplicitTabText(element, run.text, explicitTabMarkers, explicitTabAxis);
      } else if (run.text && run.text.includes('\t')) {
        element.textContent = run.text;
        element.style.whiteSpace = 'pre';
      } else if (
        merged.hangingPunctuation === true &&
        runIndex === lastContentRunIndex &&
        run.text &&
        !run.text.includes('  ') &&
        TERMINAL_HANGING_PUNCTUATION.test(run.text)
      ) {
        // Preserve normal layout unless the browser actually strands the final
        // punctuation on another line. The post-layout pass applies the fallback
        // only for that unsupported CSS hanging-punctuation case.
        element.textContent = run.text;
        terminalHangingCandidates.push({ element, text: run.text });
      } else if (shouldSplitCompactNumericToken) {
        const tokenStart = run.text.indexOf(compactNumericToken);
        const tokenEnd = tokenStart + compactNumericToken.length;
        appendWhitespacePreservingText(element, run.text.slice(0, tokenStart));
        const tokenSpan = document.createElement('span');
        tokenSpan.textContent = compactNumericToken;
        tokenSpan.style.whiteSpace = 'nowrap';
        element.appendChild(tokenSpan);
        appendWhitespacePreservingText(element, run.text.slice(tokenEnd));
      } else if (run.text && / {2}/.test(run.text) && !options?.isVerticalText) {
        element.style.whiteSpace = container.style.whiteSpace === 'nowrap' ? 'pre' : 'pre-wrap';
        const boundary =
          runIndex === lastContentRunIndex || paragraph.runs[runIndex + 1]?.text === '\n';
        const trailing = boundary ? run.text.match(/ +$/u)?.[0] : undefined;
        element.textContent = trailing ? run.text.slice(0, -trailing.length) : run.text;
        if (trailing) {
          // Native alignment excludes paragraph/soft-line edge spaces. Keep the
          // authored text, but let these spaces collapse outside the shaping run.
          const edge = document.createElement('span');
          edge.style.whiteSpace = 'normal';
          edge.textContent = trailing;
          element.appendChild(edge);
        }
      } else if (run.text && / {2}/.test(run.text)) {
        // Replace pairs of spaces with " &nbsp;" so browsers cannot collapse them,
        // while normal spaces between words remain stretchable for justify.
        const escaped = run.text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/ {2}/g, ' \u00a0');
        element.innerHTML = escaped;
      } else {
        element.textContent = run.text;
      }
      if (
        compactNumericToken &&
        (run.text === compactNumericToken ||
          (!!run.text && run.text !== compactNumericToken && usesElementLevelTextPaint))
      ) {
        // Office keeps compact number/unit tokens together, e.g. "80%" or "15 %".
        element.style.whiteSpace = 'nowrap';
      }

      // Apply run styles (with normAutofit fontScale)
      // Default to 12pt if no font size specified at any inheritance level
      const fontSize = runStyle.fontSize || 12;
      element.style.fontSize = `${scaledGlyphFontSize(fontSize)}pt`;
      // Bold: explicit run rPr > cellTextBold (table style tcTxStyle) > inherited styles
      const hasExplicitRunBold = run.properties?.attr('b') !== undefined;
      if (hasExplicitRunBold ? runStyle.bold : (options?.cellTextBold ?? runStyle.bold)) {
        element.style.fontWeight = 'bold';
      }
      // Italic: explicit run rPr > cellTextItalic (table style tcTxStyle) > inherited styles
      const hasExplicitRunItalic = run.properties?.attr('i') !== undefined;
      if (hasExplicitRunItalic ? runStyle.italic : (options?.cellTextItalic ?? runStyle.italic)) {
        element.style.fontStyle = 'italic';
      }
      keepRunFontStyle(
        element,
        hasExplicitRunBold ? runStyle.bold : (options?.cellTextBold ?? runStyle.bold),
        hasExplicitRunItalic ? runStyle.italic : (options?.cellTextItalic ?? runStyle.italic),
      );

      nativePaintRuns.push({
        element,
        bold:
          (hasExplicitRunBold ? runStyle.bold : (options?.cellTextBold ?? runStyle.bold)) === true,
        italic:
          (hasExplicitRunItalic
            ? runStyle.italic
            : (options?.cellTextItalic ?? runStyle.italic)) === true,
      });
      const decorations: string[] = [];
      // Text hyperlinks have their own underline in PowerPoint. The ordinary
      // run-level u="none" suppresses text underlining, not the link underline.
      if (runStyle.underline || hasRenderableHyperlink(runStyle)) decorations.push('underline');
      if (runStyle.strikethrough) decorations.push('line-through');
      if (decorations.length > 0) {
        element.style.textDecoration = decorations.join(' ');
      }
      // Authored horizontal underlines follow the face's metrics and continue
      // through descenders. PowerPoint hyperlinks have a separate underline lane.
      if (runStyle.underline && !hasRenderableHyperlink(runStyle) && !options?.isVerticalText) {
        element.style.textDecorationSkipInk = 'none';
        element.style.textUnderlinePosition = 'from-font';
        element.style.textDecorationThickness = 'from-font';
        element.style.textUnderlineOffset = 'auto';
      }
      if (runStyle.highlightColor) {
        element.style.backgroundColor = runStyle.highlightColor;
      }

      // Local run/paragraph fills override style references; inherited template fills do not.
      // Hyperlink theme rules are resolved independently below.
      const runColorKind = getRunColorKind(run.properties);
      const hasExplicitRunColor = runColorKind !== 'none';
      let effectiveColor: string | undefined;
      const hasParagraphColor = getRunColorKind(paragraph.properties?.child('defRPr')) !== 'none';
      if (hasExplicitRunColor || hasParagraphColor) {
        effectiveColor = runStyle.color;
      } else if (options?.cellTextColor) {
        effectiveColor = options.cellTextColor;
      } else if (options?.fontRefColor) {
        effectiveColor = options.fontRefColor;
      } else {
        effectiveColor = runStyle.color;
      }

      // Hyperlink default color: Office often writes default text fills on hyperlink
      // runs (tx1/tx2, or the same srgb color as surrounding text) but displays
      // those runs with the theme hlink color.
      if (
        shouldUseHyperlinkThemeColor(
          run,
          paragraph,
          runStyle,
          runColorKind,
          hasExplicitRunColor,
          ctx,
        )
      ) {
        const hlinkHex = ctx.theme.colorScheme.get('hlink');
        if (hlinkHex) {
          effectiveColor = hlinkHex.startsWith('#') ? hlinkHex : `#${hlinkHex}`;
        }
      }

      if (effectiveColor) {
        element.style.color = effectiveColor;
      } else {
        // No explicit color from run/paragraph/style: use black so text does not inherit page CSS (e.g. body { color: #e0e0e0 })
        element.style.color = '#000000';
      }
      if (runStyle.underlineFollowsText && effectiveColor) {
        element.style.textDecorationColor = effectiveColor;
      }
      if (runStyle.underlineColor) {
        element.style.textDecorationColor = runStyle.underlineColor;
      }
      if (runStyle.textShadow) {
        element.style.textShadow = runStyle.textShadow;
      }

      // Gradient text fill: use background-clip to paint text with gradient
      if (runStyle.textGradientCss) {
        applyClippedTextBackground(element, runStyle.textGradientCss);
      }
      if (runStyle.textPatternCss) {
        applyClippedTextBackground(element, runStyle.textPatternCss);
      }
      if (runStyle.textPictureFill) {
        applyTextPictureFill(element, runStyle.textPictureFill, ctx);
      }

      // Text outline (a:ln on rPr) and noFill handling
      if (runStyle.textNoFill || runStyle.textOutlineWidth) {
        const strokeW = runStyle.textOutlineWidth ?? 0.75;
        if (runStyle.textNoFill && runStyle.textOutlineGradientCss) {
          // Ghost text: no fill + gradient outline → show outline fading via mask
          const outlineColor = '#ffffff'; // base stroke color (gradient applied via mask)
          element.style.color = 'transparent';
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).webkitTextStrokeWidth = `${strokeW}px`;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).webkitTextStrokeColor = outlineColor;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).paintOrder = 'stroke fill';
          // Use mask-image to apply the gradient fade to the entire text element
          const maskGrad = runStyle.textOutlineGradientCss;
          element.style.maskImage = maskGrad;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).webkitMaskImage = maskGrad;
        } else if (runStyle.textNoFill && runStyle.textOutlineColor) {
          // Ghost text with solid outline
          element.style.color = 'transparent';
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).webkitTextStrokeWidth = `${strokeW}px`;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).webkitTextStrokeColor = runStyle.textOutlineColor;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).paintOrder = 'stroke fill';
        } else if (runStyle.textNoFill) {
          // noFill with no outline — invisible text (but keep space)
          element.style.color = 'transparent';
        } else if (runStyle.textOutlineColor) {
          // Outline with normal fill
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).webkitTextStrokeWidth = `${strokeW}px`;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).webkitTextStrokeColor = runStyle.textOutlineColor;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (element.style as any).paintOrder = 'stroke fill';
        }
      }

      // Font family: explicit run rPr > cellTextFontFamily (table style) > inherited > theme fallback
      const runFonts = resolvedTextFontStack(
        runStyle,
        run.properties,
        ctx,
        options?.cellTextFontFamily,
      );
      if (runFonts) element.style.fontFamily = cssFontFamilyStack(runFonts);

      // Character spacing (a:spc) — compact/tracking in points
      const usesWordArtVerticalAdvance =
        options?.verticalTextMode === 'wordArtVert' ||
        options?.verticalTextMode === 'wordArtVertRtl';
      if (runStyle.letterSpacingPt !== undefined) {
        element.style.letterSpacing = usesWordArtVerticalAdvance
          ? `calc(0.2em + ${runStyle.letterSpacingPt}pt)`
          : `${runStyle.letterSpacingPt}pt`;
      } else if (usesWordArtVerticalAdvance) {
        // PowerPoint's stacked WordArt advances glyphs at 1.3x the font size.
        // Chromium's upright glyph box supplies the remaining ~1.1em.
        element.style.letterSpacing = '0.2em';
      }
      // Native PowerPoint treats zero as the kerning opt-out, rather than a
      // threshold that every font size meets. Positive values remain thresholds.
      if (runStyle.kern !== undefined) {
        const effectivePt = scaledGlyphFontSize(runStyle.fontSize || 12);
        element.style.fontKerning =
          runStyle.kern > 0 && effectivePt >= runStyle.kern ? 'normal' : 'none';
      }

      // Text capitalization (a:rPr@cap)
      if (runStyle.cap === 'all') {
        element.style.textTransform = 'uppercase';
      } else if (runStyle.cap === 'small') {
        element.style.fontVariant = 'small-caps';
      }

      // Baseline shift (superscript/subscript)
      if (runStyle.baseline !== undefined && runStyle.baseline !== 0) {
        // OOXML baseline is in 1000ths of percent; positive = superscript, negative = subscript
        const shiftPct = runStyle.baseline / 1000;
        element.style.verticalAlign = `${shiftPct}%`;
        // Reduce font size for super/subscript
        if (Math.abs(shiftPct) >= 20) {
          element.style.fontSize = `${fontSize * fontScale * 0.65}pt`;
        }
      }

      if (
        !options?.isVerticalText &&
        !run.math &&
        !runStyle.symbolFontFamilyStack &&
        runFonts?.length
      ) {
        const paint = nativePaintRuns[nativePaintRuns.length - 1];
        const font = ctx.fontAdvanceFont?.(
          runFonts[0],
          parseFloat(element.style.fontSize),
          paint.bold,
          paint.italic,
        );
        if (font) {
          element.style.fontFamily = cssFontFamilyStack([font.family, ...runFonts]);
          nativeAdvanceTasks.push(font.ready);
          ctx.asyncTasks?.push(font.ready);
          if (!ctx.asyncTasks) void font.ready.catch(() => undefined);
        }
      }

      if (
        !options?.isVerticalText &&
        !merged.rtl &&
        !run.math &&
        !runStyle.symbolFontFamilyStack &&
        runFonts?.length &&
        /[\u00bc-\u00be\u2150-\u215f\u2189\u{1d100}-\u{1d1ff}]/u.test(run.text ?? '')
      ) {
        const paint = nativePaintRuns[nativePaintRuns.length - 1];
        const applyFallback = () => {
          if (!ctx.signal?.aborted) {
            applyFractionFontFallback(element, runFonts[0], ctx, paint.bold, paint.italic);
            applyMusicalSymbolFontFallback(element, runFonts[0], ctx, paint.bold, paint.italic);
          }
        };
        if (ctx.configuredFontsReady) {
          // Failed/disposed registrations must not select a face that never loaded.
          const ready = ctx.configuredFontsReady.then(applyFallback);
          nativeAdvanceTasks.push(ready);
          ctx.asyncTasks?.push(ready);
        } else applyFallback();
      }

      // Office stores legacy symbol-font characters in U+F000..U+F0FF.
      // a:sym is independent of a:latin; scope it to those characters so a mixed
      // run retains its ordinary text face, hyperlink and whitespace behavior.
      if (!run.math && runStyle.symbolFontFamilyStack && /[\uF000-\uF0FF]/u.test(run.text ?? '')) {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const textNodes: Text[] = [];
        while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
        for (const textNode of textNodes) {
          if (!/[\uF000-\uF0FF]/u.test(textNode.data)) continue;
          const fragment = document.createDocumentFragment();
          for (const part of textNode.data.split(/([\uF000-\uF0FF]+)/u)) {
            if (!part) continue;
            if (/^[\uF000-\uF0FF]/u.test(part)) {
              const symbol = document.createElement('span');
              symbol.style.fontFamily = cssFontFamilyStack(runStyle.symbolFontFamilyStack);
              symbol.textContent = part;
              fragment.appendChild(symbol);
            } else {
              fragment.appendChild(document.createTextNode(part));
            }
          }
          textNode.replaceWith(fragment);
        }
      }

      // Append to the current line wrapper (when using absolute line spacing)
      // or directly to the paragraph div
      const appendTarget = currentLineDiv ?? paraDiv;
      const compactGroupId = compactNumericRunGroups.get(runIndex);
      if (compactGroupId !== undefined) {
        let group = compactNumericGroupElements.get(compactGroupId);
        if (!group) {
          group = document.createElement('span');
          group.style.whiteSpace = 'nowrap';
          compactNumericGroupElements.set(compactGroupId, group);
          appendTarget.appendChild(group);
        }
        group.appendChild(element);
      } else {
        appendTarget.appendChild(element);
      }
    }

    // HTML discards the empty line after a final <br>. DrawingML retains it,
    // including when endParaRPr inherits its size instead of declaring @sz.
    let terminalNativeStyle: MergedRunStyle | undefined;
    const lastRun = paragraph.runs[paragraph.runs.length - 1];
    if (lastRun?.text === '\n') {
      const endStyle = getParagraphDefaultRunStyle(merged, ctx);
      if (paragraph.endParaRPr) mergeRunProps(endStyle, paragraph.endParaRPr, ctx);
      const spacer = document.createElement('span');
      spacer.textContent = '\u200B';
      spacer.style.fontSize = `${(endStyle.fontSize ?? 12) * fontScale}pt`;
      const endFont = endStyle.fontFamilyStack ?? endStyle.fontFamily;
      if (endFont) spacer.style.fontFamily = cssFontFamilyStack(endFont);
      keepRunFontStyle(spacer, endStyle.bold, endStyle.italic);
      terminalNativeStyle = endStyle;
      nativePaintRuns.push({
        element: spacer,
        bold: endStyle.bold === true,
        italic: endStyle.italic === true,
      });
      const target = currentLineDiv ?? paraDiv;
      target.appendChild(spacer);
    }

    const paragraphFontsReady = nativeAdvanceTasks.length
      ? Promise.all([ctx.configuredFontsReady, ...nativeAdvanceTasks]).then(() => undefined)
      : ctx.configuredFontsReady;

    if (
      options?.deferTableTextLayout &&
      options.isTableText &&
      (merged.fontAlignment === 't' ||
        merged.fontAlignment === 'ctr' ||
        merged.fontAlignment === 'b') &&
      textBody.paragraphs.length === 1 &&
      fontScale === 1 &&
      !normAutofit?.exists() &&
      !options.isVerticalText &&
      !textBody.bodyProperties?.attr('vert') &&
      !merged.rtl &&
      !merged.lineHeightAbsolute &&
      (merged.lineHeightPercent === undefined || merged.lineHeightPercent === 1) &&
      !hasExplicitMetricUnit &&
      paragraphFonts?.length &&
      (merged.bulletNone || (!merged.bulletChar && !merged.bulletAutoNum)) &&
      !ctx.usedEmbeddedFontFamilies?.has(paragraphFonts[0]) &&
      paragraph.runs.every((run) => {
        if (
          run.math ||
          !run.text ||
          /[\t\r\n]/u.test(run.text) ||
          /[^\u0020-\u024f\u2000-\u218f]/u.test(run.text) ||
          run.properties?.child('sym').exists()
        )
          return false;
        const style = { ...defaultRunStyle };
        if (options.cellTextBold !== undefined) style.bold = options.cellTextBold;
        if (options.cellTextItalic !== undefined) style.italic = options.cellTextItalic;
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          style.fontSize === effectiveFontSize &&
          !style.baseline &&
          !!style.bold === !!paragraphRunStyle.bold &&
          !!style.italic === !!paragraphRunStyle.italic &&
          JSON.stringify(
            resolvedTextFontStack(style, run.properties, ctx, options.cellTextFontFamily),
          ) === JSON.stringify(paragraphFonts)
        );
      })
    ) {
      options.deferTableTextLayout(() => {
        if (ctx.signal?.aborted || !ctx.measurementRoot) return;
        const metrics = ctx.fontFaceMetrics?.(
          paragraphFonts[0],
          paragraphRunStyle.bold === true,
          paragraphRunStyle.italic === true,
        );
        if (
          !metrics?.windowsLineMetrics ||
          metrics.syntheticBold === true ||
          !metrics.hasGlyph ||
          paragraph.runs.some((run) =>
            [...run.text!].some(
              (char) => !/\s/u.test(char) && !metrics.hasGlyph!(char.codePointAt(0)!),
            ),
          )
        )
          return;
        alignSingleLineTableText({
          cell: container,
          paragraph: paraDiv,
          runs: nativePaintRuns.map((run) => run.element),
          points: effectiveFontSize,
          alignment: merged.fontAlignment ?? 'auto',
          metrics: metrics.windowsLineMetrics,
          slideRoot: ctx.measurementRoot,
          slideHeight: ctx.presentation.height,
        });
      });
    }

    // Native controls use a font-independent line cell for unscaled, explicitly
    // percentage-spaced bullet and numbered paragraphs. Mixed styles share the cell only
    // when their font bounds match. Embedded faces retain their own lifecycle.
    const nativeSpacedBullet =
      effectiveFontSize >= 1 &&
      fontScale === 1 &&
      lnSpcReduction === 0 &&
      !options?.isVerticalText &&
      !options?.isTableText &&
      !hasExplicitMetricUnit &&
      !merged.rtl &&
      (getEffectiveBodyPrChild(textBody, 'spAutoFit')?.exists() ||
        getEffectiveBodyPrChild(textBody, 'noAutofit')?.exists()) &&
      !getEffectiveBodyPrChild(textBody, 'normAutofit')?.exists() &&
      textBody.bodyProperties?.attr('wrap') === 'square' &&
      lastRun?.text !== '\n' &&
      !!bulletPrefix &&
      (merged.bulletChar === '\u2022' || !!merged.bulletAutoNum) &&
      (merged.bulletAutoNum || (!!merged.bulletFont && !merged.bulletFont.startsWith('+'))) &&
      merged.align !== 'ctr' &&
      merged.align !== 'r' &&
      merged.lineHeightPercent !== undefined &&
      merged.lineHeightPercent > 1 &&
      merged.lineHeightPercent <= 3 &&
      paragraph.properties?.child('lnSpc').child('spcPct').exists() &&
      !paragraphFonts?.some((family) => ctx.usedEmbeddedFontFamilies?.has(family)) &&
      paragraph.runs.some((run) => !!run.text?.trim()) &&
      paragraph.runs.every((run) => {
        if (
          run.math ||
          run.properties?.child('sym').exists() ||
          (run.text && /[^\t\n\r\u0020-\u024f\u2000-\u218f]/u.test(run.text))
        )
          return false;
        const style = { ...defaultRunStyle };
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          style.fontSize === paragraphRunStyle.fontSize &&
          !style.baseline &&
          !paragraphRunStyle.baseline &&
          JSON.stringify(style.fontFamilyStack ?? style.fontFamily) ===
            JSON.stringify(paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily)
        );
      });
    if (nativeSpacedBullet && paragraphFonts) {
      const task = Promise.resolve(paragraphFontsReady).then(() => {
        if (ctx.signal?.aborted) return;
        const c = document.createElement('canvas').getContext('2d');
        const marker = paraDiv.firstElementChild as HTMLElement | null;
        if (!c || !marker) return;
        const px = (effectiveFontSize * 4) / 3;
        const textFont = `${paragraphRunStyle.italic ? 'italic' : 'normal'} ${paragraphRunStyle.bold ? 'bold' : 'normal'} ${effectiveFontSize}pt ${cssFontFamilyStack(paragraphFonts)}`;
        c.font = textFont;
        const textMetrics = c.measureText('AgQp');
        const markerPx = (parseFloat(marker.style.fontSize) * 4) / 3;
        if (!Number.isFinite(markerPx) || markerPx < 4 / 3) return;
        // Number markers inherit the paragraph's weight/slant. Circle bullets
        // retain their existing regular marker face.
        const markerWeight = merged.bulletAutoNum ? marker.style.fontWeight || 'normal' : 'normal';
        const markerItalic = merged.bulletAutoNum ? marker.style.fontStyle || 'normal' : 'normal';
        const markerStyle = merged.bulletAutoNum ? `${markerItalic} ${markerWeight}` : 'normal';
        const markerFont = `${markerStyle} ${marker.style.fontSize} ${marker.style.fontFamily || cssFontFamilyStack(paragraphFonts)}`;
        c.font = markerFont;
        const markerMetrics = c.measureText('AgQp');
        const valid = (m: TextMetrics) =>
          Number.isFinite(m.fontBoundingBoxAscent) &&
          Number.isFinite(m.fontBoundingBoxDescent) &&
          m.fontBoundingBoxAscent + m.fontBoundingBoxDescent > 0;
        if (!valid(textMetrics) || !valid(markerMetrics)) return;
        for (const run of nativePaintRuns) {
          c.font = `${run.italic ? 'italic' : 'normal'} ${run.bold ? 'bold' : 'normal'} ${effectiveFontSize}pt ${cssFontFamilyStack(paragraphFonts)}`;
          const variant = c.measureText('AgQp');
          if (
            variant.fontBoundingBoxAscent !== textMetrics.fontBoundingBoxAscent ||
            variant.fontBoundingBoxDescent !== textMetrics.fontBoundingBoxDescent
          )
            return;
        }
        for (const run of nativePaintRuns) {
          run.element.style.fontWeight = run.bold ? 'bold' : 'normal';
          run.element.style.fontStyle = run.italic ? 'italic' : 'normal';
        }
        const line = px * 1.2 * merged.lineHeightPercent!;
        const textShift = line * 0.75 - measureCssLineBaseline(textFont, line, textMetrics);
        const markerShift = line * 0.75 - measureCssLineBaseline(markerFont, line, markerMetrics);
        paraDiv.style.fontFamily = cssFontFamilyStack(paragraphFonts);
        paraDiv.style.fontWeight = paragraphRunStyle.bold ? 'bold' : 'normal';
        paraDiv.style.fontStyle = paragraphRunStyle.italic ? 'italic' : 'normal';
        paraDiv.style.lineHeight = String(1.2 * merged.lineHeightPercent!);
        for (const child of paraDiv.children) {
          const element = child as HTMLElement;
          if (element === marker) {
            element.style.fontWeight = markerWeight;
            element.style.fontStyle = markerItalic;
            element.style.lineHeight = `${line}px`;
          }
          if (element.style.position !== 'absolute') element.style.position = 'relative';
          element.style.top = `${element === marker ? markerShift : textShift}px`;
        }
        if (trimSpaceAfter && paragraphIndex === textBody.paragraphs.length - 1) {
          paraDiv.style.marginBottom = `${-Math.max(0, line * 0.25 - textMetrics.fontBoundingBoxDescent)}px`;
        }
      });
      ctx.asyncTasks?.push(task);
      if (!ctx.asyncTasks) void task.catch(() => undefined);
    }

    // Native controls use a 1.2em line cell for resolved percentage spacing,
    // including inherited list/presentation/master values.
    // Unscaled fitting modes share this cell; highlighted autofit text keeps its
    // existing paint geometry pending native highlight coverage. Mixed weight and
    // italic runs can share the cell only when every used variant has identical
    // font bounds; reset each run explicitly to avoid inheriting the strut's bold.
    const nativeLineRatio =
      merged.lineHeightPercent === undefined
        ? undefined
        : Math.max(0, merged.lineHeightPercent - lnSpcReduction);
    const nativeExplicitLineCell =
      fontScale === 1 &&
      effectiveFontSize >= 1 &&
      (getEffectiveBodyPrChild(textBody, 'noAutofit')?.exists() ||
        (!paragraphRunStyle.highlightColor &&
          !textBody.paragraphs.some(
            (p) =>
              p.properties?.child('defRPr').child('highlight').exists() ||
              p.runs.some((r) => r.properties?.child('highlight').exists()),
          ))) &&
      !options?.isVerticalText &&
      !options?.isTableText &&
      !hasExplicitMetricUnit &&
      !merged.rtl &&
      merged.lineHeightPercent !== undefined &&
      nativeLineRatio! > 1 &&
      nativeLineRatio! <= 1.5 &&
      (merged.bulletNone || (!merged.bulletChar && !merged.bulletAutoNum)) &&
      !paragraphFonts?.some((family) => ctx.usedEmbeddedFontFamilies?.has(family)) &&
      paragraph.runs.some((run) => !!run.text?.trim()) &&
      // The retained empty line has its own endParaRPr. Share the paragraph
      // cell only when that terminal style uses the same font and point size.
      (!terminalNativeStyle ||
        (terminalNativeStyle.fontSize === paragraphRunStyle.fontSize &&
          !terminalNativeStyle.baseline &&
          !terminalNativeStyle.highlightColor &&
          !paragraph.endParaRPr?.child('sym').exists() &&
          JSON.stringify(terminalNativeStyle.fontFamilyStack ?? terminalNativeStyle.fontFamily) ===
            JSON.stringify(paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily))) &&
      paragraph.runs.every((run) => {
        if (
          run.math ||
          run.properties?.child('sym').exists() ||
          (run.text && /[^\t\n\r\u0020-\u024f\u2000-\u218f]/u.test(run.text))
        )
          return false;
        const style = { ...defaultRunStyle };
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          style.fontSize === paragraphRunStyle.fontSize &&
          !style.baseline &&
          !paragraphRunStyle.baseline &&
          JSON.stringify(style.fontFamilyStack ?? style.fontFamily) ===
            JSON.stringify(paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily)
        );
      });
    if (nativeExplicitLineCell && paragraphFonts) {
      const task = Promise.resolve(paragraphFontsReady).then(() => {
        if (ctx.signal?.aborted) return;
        const c = document.createElement('canvas').getContext('2d');
        if (!c) return;
        const family = cssFontFamilyStack(paragraphFonts),
          px = (effectiveFontSize * 4) / 3;
        const font = `${paragraphRunStyle.italic ? 'italic' : 'normal'} ${paragraphRunStyle.bold ? 'bold' : 'normal'} ${effectiveFontSize}pt ${family}`;
        c.font = font;
        const m = c.measureText('AgQp');
        if (
          !Number.isFinite(m.fontBoundingBoxAscent) ||
          !Number.isFinite(m.fontBoundingBoxDescent) ||
          m.fontBoundingBoxAscent + m.fontBoundingBoxDescent <= 0
        )
          return;
        for (const run of nativePaintRuns) {
          c.font = `${run.italic ? 'italic' : 'normal'} ${run.bold ? 'bold' : 'normal'} ${effectiveFontSize}pt ${family}`;
          const variant = c.measureText('AgQp');
          if (
            variant.fontBoundingBoxAscent !== m.fontBoundingBoxAscent ||
            variant.fontBoundingBoxDescent !== m.fontBoundingBoxDescent
          )
            return;
        }
        const line = px * 1.2 * nativeLineRatio!;
        const baseline = measureCssLineBaseline(font, line, m);
        const shift = line * 0.75 - baseline;
        const nativeBounds = ctx.fontFaceMetrics?.(
          paragraphFonts[0],
          !!paragraphRunStyle.bold,
          !!paragraphRunStyle.italic,
        )?.lineMetrics;
        const anchor: NativeParagraphAnchor | undefined =
          options?.nativeVerticalFrame &&
          nativeBounds &&
          (nativeTextAnchor === 'ctr' || nativeTextAnchor === 'b')
            ? {
                frame: { ...options.nativeVerticalFrame, anchor: nativeTextAnchor },
                // The trailing edge uses the font's share of its default 1.2em
                // line unit, rather than Canvas's integer em-box descent.
                descent:
                  (px * 1.2 * nativeBounds.descent) / (nativeBounds.ascent + nativeBounds.descent),
                trimEdge:
                  !!options.trimOuterParagraphSpacing &&
                  paragraphIndex === textBody.paragraphs.length - 1,
                horizontalFrame: options.nativeHorizontalFrame,
              }
            : undefined;
        if (topNativeAnchor || anchor)
          recordNativeGlyphParagraph(
            paraDiv,
            nativePaintRuns,
            paragraphFonts[0],
            line,
            line * 0.75,
            ctx,
            anchor,
          );
        paraDiv.style.fontFamily = family;
        paraDiv.style.fontWeight = paragraphRunStyle.bold ? 'bold' : 'normal';
        paraDiv.style.fontStyle = paragraphRunStyle.italic ? 'italic' : 'normal';
        paraDiv.style.lineHeight = String(1.2 * nativeLineRatio!);
        for (const run of nativePaintRuns) {
          run.element.style.fontWeight = run.bold ? 'bold' : 'normal';
          run.element.style.fontStyle = run.italic ? 'italic' : 'normal';
          run.element.style.position = 'relative';
          run.element.style.top = `${shift}px`;
        }
        if (options?.trimOuterParagraphSpacing && paragraphIndex === textBody.paragraphs.length - 1)
          paraDiv.style.marginBottom = `${-Math.max(0, line * 0.25 - m.fontBoundingBoxDescent)}px`;
      });
      ctx.asyncTasks?.push(task);
      if (!ctx.asyncTasks) void task.catch(() => undefined);
    }
    // Default numbered lists own their font strut independently of the host UI.
    // Markers follow the paragraph weight; a regular marker changes both its
    // native outline and its baseline when the source text is bold.
    const nativeDefaultNumberCell =
      fontScale === 1 &&
      effectiveFontSize >= 1 &&
      (getEffectiveBodyPrChild(textBody, 'noAutofit')?.exists() ||
        getEffectiveBodyPrChild(textBody, 'spAutoFit')?.exists()) &&
      !options?.isVerticalText &&
      !options?.isTableText &&
      !hasExplicitMetricUnit &&
      !merged.rtl &&
      merged.bulletAutoNum &&
      !merged.bulletNone &&
      merged.lineHeightPercent === undefined &&
      merged.lineHeightAbsolute === undefined &&
      !paragraphFonts?.some((family) => ctx.usedEmbeddedFontFamilies?.has(family)) &&
      paragraph.runs.some((run) => !!run.text?.trim()) &&
      paragraph.runs[paragraph.runs.length - 1]?.text !== '\n' &&
      paragraph.runs.every((run) => {
        if (
          run.math ||
          run.properties?.child('sym').exists() ||
          (run.text && /[^\t\n\r\u0020-\u024f\u2000-\u218f]/u.test(run.text))
        )
          return false;
        const style = { ...defaultRunStyle };
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          style.fontSize === paragraphRunStyle.fontSize &&
          !style.baseline &&
          !paragraphRunStyle.baseline &&
          JSON.stringify(style.fontFamilyStack ?? style.fontFamily) ===
            JSON.stringify(paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily)
        );
      });
    if (
      nativeDefaultNumberCell &&
      paragraphFonts &&
      !ctx.groupDepth &&
      !placeholder &&
      options?.isShapeText &&
      !paragraphRunStyle.italic &&
      (!merged.align || merged.align === 'l') &&
      (paraDiv.firstElementChild as HTMLElement)?.style.position === 'absolute' &&
      !paraDiv.firstElementChild?.childElementCount &&
      (!textBody.bodyProperties?.attr('anchor') ||
        textBody.bodyProperties.attr('anchor') === 't') &&
      (!merged.fontAlignment ||
        merged.fontAlignment === 'auto' ||
        merged.fontAlignment === 'base') &&
      paragraph.runs.every((run) => {
        const style = { ...defaultRunStyle };
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          !!style.bold === !!paragraphRunStyle.bold &&
          !style.italic &&
          !style.textNoFill &&
          !style.textOutlineWidth &&
          !style.textOutlineColor &&
          !style.textGradientCss &&
          !style.textPatternCss &&
          !style.textPictureFill
        );
      })
    ) {
      numberRows.push({
        paragraph: paraDiv,
        marker: paraDiv.firstElementChild as HTMLElement,
        runs: nativePaintRuns,
        points: effectiveFontSize,
        family: paragraphFonts[0],
        bold: paragraphRunStyle.bold === true,
      });
    }
    if (nativeDefaultNumberCell && paragraphFonts) {
      const task = Promise.resolve(paragraphFontsReady).then(() => {
        if (ctx.signal?.aborted) return;
        const c = document.createElement('canvas').getContext('2d'),
          marker = paraDiv.firstElementChild as HTMLElement | null;
        if (!c || !marker) return;
        const family = cssFontFamilyStack(paragraphFonts),
          font = `${paragraphRunStyle.italic ? 'italic' : 'normal'} ${paragraphRunStyle.bold ? 'bold' : 'normal'} ${effectiveFontSize}pt ${family}`;
        c.font = font;
        const m = c.measureText('AgQp');
        if (
          !Number.isFinite(m.fontBoundingBoxAscent) ||
          !Number.isFinite(m.fontBoundingBoxDescent) ||
          m.fontBoundingBoxAscent + m.fontBoundingBoxDescent <= 0
        )
          return;
        for (const run of nativePaintRuns) {
          c.font = `${run.italic ? 'italic' : 'normal'} ${run.bold ? 'bold' : 'normal'} ${effectiveFontSize}pt ${family}`;
          const v = c.measureText('AgQp');
          if (
            v.fontBoundingBoxAscent !== m.fontBoundingBoxAscent ||
            v.fontBoundingBoxDescent !== m.fontBoundingBoxDescent
          )
            return;
        }
        const line = ((effectiveFontSize * 4) / 3) * 1.2,
          markerFont = `${paragraphRunStyle.italic ? 'italic' : 'normal'} ${paragraphRunStyle.bold ? 'bold' : 'normal'} ${marker.style.fontSize} ${marker.style.fontFamily || family}`;
        c.font = markerFont;
        const mm = c.measureText('AgQp');
        if (
          !Number.isFinite(mm.fontBoundingBoxAscent) ||
          !Number.isFinite(mm.fontBoundingBoxDescent)
        )
          return;
        const textBaseline = measureCssLineBaseline(font, line, m),
          markerBaseline = measureCssLineBaseline(markerFont, line, mm);
        paraDiv.style.fontFamily = family;
        paraDiv.style.fontWeight = paragraphRunStyle.bold ? 'bold' : 'normal';
        paraDiv.style.fontStyle = paragraphRunStyle.italic ? 'italic' : 'normal';
        paraDiv.style.lineHeight = '1.2';
        for (const run of nativePaintRuns) {
          run.element.style.fontWeight = run.bold ? 'bold' : 'normal';
          run.element.style.fontStyle = run.italic ? 'italic' : 'normal';
        }
        marker.style.fontWeight = paragraphRunStyle.bold ? 'bold' : 'normal';
        marker.style.fontStyle = paragraphRunStyle.italic ? 'italic' : 'normal';
        marker.style.lineHeight = `${line}px`;
        marker.style.top = `${textBaseline - markerBaseline}px`;
      });
      ctx.asyncTasks?.push(task);
      if (!ctx.asyncTasks) void task.catch(() => undefined);
    }
    // Default body text uses its own font strut and an ascent-bounded baseline.
    // Multiline bodies share this cell for authored 100% spacing.
    // Single-line percentage text, titles/metadata, point spacing, metric
    // overrides and shrinking text retain their separate contracts. Numbered markers
    // retain the verified default-number lane above.
    const reducedBodyCell =
      lnSpcReduction > 0 &&
      lnSpcReduction <= 0.1 &&
      (merged.lineHeightPercent === undefined ||
        (merged.lineHeightPercent >= 1 && merged.lineHeightPercent <= 1.5)) &&
      !paragraphRunStyle.highlightColor &&
      !paragraph.runs.some((run) => run.properties?.child('highlight').exists());
    const bodyLineRatio = reducedBodyCell ? (merged.lineHeightPercent ?? 1) - lnSpcReduction : 1;
    const nativeDefaultBodyCell =
      fontScale === 1 &&
      !suppressBullet &&
      (!merged.bulletAutoNum || merged.bulletNone) &&
      !options?.compactSingleLineSpacing &&
      effectiveFontSize >= 1 &&
      (lnSpcReduction === 0 || reducedBodyCell) &&
      !options?.isVerticalText &&
      !options?.isTableText &&
      !hasExplicitMetricUnit &&
      !merged.rtl &&
      (merged.lineHeightPercent === undefined ||
        merged.lineHeightPercent === 1 ||
        reducedBodyCell) &&
      !merged.lineHeightAbsolute &&
      !paragraphFonts?.some((family) => ctx.usedEmbeddedFontFamilies?.has(family)) &&
      paragraph.runs.some((run) => !!run.text?.trim()) &&
      paragraph.runs[paragraph.runs.length - 1]?.text !== '\n' &&
      paragraph.runs.every((run) => {
        if (
          run.math ||
          run.properties?.child('sym').exists() ||
          (run.text && /[^\t\n\r\u0020-\u024f\u2000-\u218f]/u.test(run.text))
        )
          return false;
        const style = { ...defaultRunStyle };
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          style.fontSize === paragraphRunStyle.fontSize &&
          !style.baseline &&
          !paragraphRunStyle.baseline &&
          JSON.stringify(style.fontFamilyStack ?? style.fontFamily) ===
            JSON.stringify(paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily)
        );
      });
    if (nativeDefaultBodyCell && paragraphFonts) {
      const task = Promise.resolve(paragraphFontsReady).then(() => {
        if (ctx.signal?.aborted) return;
        const c = document.createElement('canvas').getContext('2d'),
          marker = paraDiv.firstElementChild as HTMLElement | null;
        if (!c) return;
        const family = cssFontFamilyStack(paragraphFonts),
          font = `${paragraphRunStyle.italic ? 'italic' : 'normal'} ${paragraphRunStyle.bold ? 'bold' : 'normal'} ${effectiveFontSize}pt ${family}`;
        c.font = font;
        const m = c.measureText('AgQp');
        if (
          !Number.isFinite(m.fontBoundingBoxAscent) ||
          !Number.isFinite(m.fontBoundingBoxDescent) ||
          m.fontBoundingBoxAscent <= 0 ||
          m.fontBoundingBoxDescent < 0 ||
          m.fontBoundingBoxAscent + m.fontBoundingBoxDescent <= 0
        )
          return;
        for (const run of nativePaintRuns) {
          c.font = `${run.italic ? 'italic' : 'normal'} ${run.bold ? 'bold' : 'normal'} ${effectiveFontSize}pt ${family}`;
          const v = c.measureText('AgQp');
          if (
            v.fontBoundingBoxAscent !== m.fontBoundingBoxAscent ||
            v.fontBoundingBoxDescent !== m.fontBoundingBoxDescent
          )
            return;
        }
        // A single authored-100% line retains its existing leading. Native
        // soft breaks and physical wraps use the same cells as multiple body
        // paragraphs; measure wrapping before changing the paragraph strut.
        if (
          merged.lineHeightPercent === 1 &&
          lnSpcReduction === 0 &&
          firstVisibleParagraphIndex === lastVisibleParagraphIndex &&
          !paragraph.runs.some((run) => run.text === '\n') &&
          !hasWrappedTextRuns(paraDiv, nativePaintRuns, ctx)
        )
          return;
        const base = ((effectiveFontSize * 4) / 3) * 1.2;
        const line = base * bodyLineRatio;
        // Reduction removes leading without shrinking glyphs. At/below single
        // spacing the removed leading comes from the native default cell.
        const targetBaseline =
          bodyLineRatio > 1
            ? line * 0.75
            : defaultParagraphBaseline(
                base,
                m,
                nativeBodyLineMetrics(ctx, paragraphFonts[0], paragraphRunStyle, topNativeAnchor),
              ) -
              (base - line);
        const shift = targetBaseline - measureCssLineBaseline(font, line, m);
        if (topNativeAnchor)
          recordNativeGlyphParagraph(
            paraDiv,
            nativePaintRuns,
            paragraphFonts[0],
            line,
            targetBaseline,
            ctx,
          );
        paraDiv.style.fontFamily = family;
        paraDiv.style.fontWeight = paragraphRunStyle.bold ? 'bold' : 'normal';
        paraDiv.style.fontStyle = paragraphRunStyle.italic ? 'italic' : 'normal';
        paraDiv.style.lineHeight = String(1.2 * bodyLineRatio);
        for (const run of nativePaintRuns) {
          run.element.style.fontWeight = run.bold ? 'bold' : 'normal';
          run.element.style.fontStyle = run.italic ? 'italic' : 'normal';
          run.element.style.position = 'relative';
          run.element.style.top = `${shift}px`;
        }
        if (marker && bulletPrefix) {
          marker.style.fontWeight = 'normal';
          marker.style.fontStyle = 'normal';
          if (marker.querySelector('svg')) {
            // A zero-height SVG gutter already starts at the paragraph baseline.
            marker.style.top = `${shift}px`;
          } else {
            const markerFont = `normal normal ${marker.style.fontSize} ${marker.style.fontFamily || family}`;
            c.font = markerFont;
            const mm = c.measureText('AgQp');
            if (
              Number.isFinite(mm.fontBoundingBoxAscent) &&
              Number.isFinite(mm.fontBoundingBoxDescent) &&
              mm.fontBoundingBoxAscent + mm.fontBoundingBoxDescent > 0
            ) {
              marker.style.lineHeight = `${line}px`;
              marker.style.top = `${targetBaseline - measureCssLineBaseline(markerFont, line, mm)}px`;
            }
          }
        }
      });
      ctx.asyncTasks?.push(task);
      if (!ctx.asyncTasks) void task.catch(() => undefined);
    }
    // Native shrinking text quantizes the font strut as well as the glyphs.
    // Percentage spacing uses the same 1.2em cell across compact and roomy
    // paragraphs; mixed styles share it only with identical font bounds.
    const nativeShrinkingBodyCell =
      !options?.isVerticalText &&
      !options?.isTableText &&
      !hasExplicitMetricUnit &&
      !options?.compactSingleLineSpacing &&
      lnSpcReduction >= 0 &&
      lnSpcReduction <= 0.2 &&
      !merged.rtl &&
      !suppressBullet &&
      (!merged.bulletAutoNum || merged.bulletNone) &&
      !paragraphFonts?.some((f) => ctx.usedEmbeddedFontFamilies?.has(f)) &&
      paragraph.runs[paragraph.runs.length - 1]?.text !== '\n' &&
      paragraph.runs.some((run) => !!run.text?.trim()) &&
      fontScale > 0 &&
      fontScale < 1 &&
      effectiveFontSize * fontScale >= 1 &&
      merged.lineHeightPercent !== undefined &&
      merged.lineHeightPercent - lnSpcReduction >= 0.8 &&
      merged.lineHeightPercent - lnSpcReduction <= 1.5 &&
      paragraph.runs.every((run) => {
        if (
          run.math ||
          run.properties?.child('sym').exists() ||
          (run.text && /[^\t\n\r\u0020-\u024f\u2000-\u218f]/u.test(run.text))
        )
          return false;
        if (run.text == null) return true;
        const style = { ...defaultRunStyle };
        if (options?.cellTextBold !== undefined) style.bold = options.cellTextBold;
        if (options?.cellTextItalic !== undefined) style.italic = options.cellTextItalic;
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          style.fontSize === paragraphRunStyle.fontSize &&
          !style.baseline &&
          !paragraphRunStyle.baseline &&
          JSON.stringify(style.fontFamilyStack ?? style.fontFamily) ===
            JSON.stringify(paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily)
        );
      });

    if (nativeShrinkingBodyCell && paragraphFonts) {
      const task = Promise.resolve(paragraphFontsReady).then(() => {
        if (ctx.signal?.aborted) return;
        const c = document.createElement('canvas').getContext('2d');
        if (!c) return;
        const family = cssFontFamilyStack(paragraphFonts),
          points = scaledGlyphFontSize(effectiveFontSize);
        const font = `${paragraphRunStyle.italic ? 'italic' : 'normal'} ${paragraphRunStyle.bold ? 'bold' : 'normal'} ${points}pt ${family}`;
        c.font = font;
        const m = c.measureText('AgQp');
        if (
          !Number.isFinite(m.fontBoundingBoxAscent) ||
          !Number.isFinite(m.fontBoundingBoxDescent) ||
          m.fontBoundingBoxAscent <= 0 ||
          m.fontBoundingBoxDescent < 0
        )
          return;
        for (const run of nativePaintRuns) {
          c.font = `${run.italic ? 'italic' : 'normal'} ${run.bold ? 'bold' : 'normal'} ${points}pt ${family}`;
          const variant = c.measureText('AgQp');
          if (
            variant.fontBoundingBoxAscent !== m.fontBoundingBoxAscent ||
            variant.fontBoundingBoxDescent !== m.fontBoundingBoxDescent
          )
            return;
        }
        const ratio = merged.lineHeightPercent! - lnSpcReduction,
          base = ((points * 4) / 3) * 1.2,
          line = base * ratio;
        const target =
          ratio > 1
            ? line * 0.75
            : defaultParagraphBaseline(
                base,
                m,
                nativeBodyLineMetrics(ctx, paragraphFonts[0], paragraphRunStyle, topNativeAnchor),
              ) -
              (base - line);
        const shift = target - measureCssLineBaseline(font, line, m);
        if (topNativeAnchor)
          recordNativeGlyphParagraph(
            paraDiv,
            nativePaintRuns,
            paragraphFonts[0],
            line,
            target,
            ctx,
          );
        paraDiv.style.fontSize = points + 'pt';
        paraDiv.style.fontFamily = family;
        paraDiv.style.fontWeight = paragraphRunStyle.bold ? 'bold' : 'normal';
        paraDiv.style.fontStyle = paragraphRunStyle.italic ? 'italic' : 'normal';
        paraDiv.style.lineHeight = String(1.2 * ratio);
        for (const run of nativePaintRuns) {
          run.element.style.fontWeight = run.bold ? 'bold' : 'normal';
          run.element.style.fontStyle = run.italic ? 'italic' : 'normal';
          run.element.style.position = 'relative';
          run.element.style.top = shift + 'px';
        }
        const marker = paraDiv.firstElementChild as HTMLElement | null;
        if (marker && bulletPrefix) {
          marker.style.fontWeight = 'normal';
          marker.style.fontStyle = 'normal';
          if (marker.querySelector('svg')) marker.style.top = shift + 'px';
          else {
            const markerFont = `normal normal ${marker.style.fontSize} ${marker.style.fontFamily || family}`;
            c.font = markerFont;
            const mm = c.measureText('AgQp');
            if (
              Number.isFinite(mm.fontBoundingBoxAscent) &&
              Number.isFinite(mm.fontBoundingBoxDescent)
            ) {
              marker.style.lineHeight = line + 'px';
              marker.style.top = target - measureCssLineBaseline(markerFont, line, mm) + 'px';
            }
          }
        }
      });
      ctx.asyncTasks?.push(task);
      if (!ctx.asyncTasks) void task.catch(() => undefined);
    }
    // Mixed-size percentage paragraphs must size each rendered line from its
    // own runs, rather than retaining the first visible run's paragraph strut.
    const mixedSizes = nativePaintRuns.map((r) => parseFloat(r.element.style.fontSize));
    const nativeMixedLineCell =
      fontScale === 1 &&
      effectiveFontSize >= 1 &&
      nativeLineRatio !== undefined &&
      nativeLineRatio > 1 &&
      nativeLineRatio <= 1.5 &&
      !options?.isVerticalText &&
      !options?.isTableText &&
      !hasExplicitMetricUnit &&
      !merged.rtl &&
      paragraph.properties?.child('lnSpc').child('spcPct').exists() &&
      (merged.bulletNone || (!merged.bulletChar && !merged.bulletAutoNum)) &&
      !paragraphFonts?.some((f) => ctx.usedEmbeddedFontFamilies?.has(f)) &&
      mixedSizes.length > 1 &&
      Math.min(...mixedSizes) >= 1 &&
      Math.max(...mixedSizes) > Math.min(...mixedSizes) &&
      paragraph.runs.some((r) => !!r.text?.trim()) &&
      paragraph.runs[paragraph.runs.length - 1]?.text !== '\n' &&
      paragraph.runs.every((run) => {
        if (
          run.math ||
          run.properties?.child('sym').exists() ||
          (run.text && /[^\t\n\r\u0020-\u024f\u2000-\u218f]/u.test(run.text))
        )
          return false;
        const style = { ...defaultRunStyle };
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          (style.fontSize === undefined || style.fontSize >= 1) &&
          !style.baseline &&
          !paragraphRunStyle.baseline &&
          !style.highlightColor &&
          JSON.stringify(style.fontFamilyStack ?? style.fontFamily) ===
            JSON.stringify(paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily)
        );
      });
    if (nativeMixedLineCell && paragraphFonts) {
      const task = Promise.resolve(paragraphFontsReady).then(() => {
        if (ctx.signal?.aborted) return;
        normalizePercentageLineCells(
          paraDiv,
          nativePaintRuns,
          cssFontFamilyStack(paragraphFonts),
          nativeLineRatio,
        );
      });
      ctx.asyncTasks?.push(task);
      if (!ctx.asyncTasks) void task.catch(() => undefined);
    }
    // A blank paragraph owns a line even though it has no paint runs. Use its
    // effective endParaRPr size rather than the visible paragraphs' first run.
    const emptyLineRatio = (merged.lineHeightPercent ?? 1) - lnSpcReduction;
    const shrinkingEmptyCell = fontScale > 0 && fontScale < 1 && effectiveFontSize * fontScale >= 1;
    const nativeEmptyCell =
      (fontScale === 1 || shrinkingEmptyCell) &&
      effectiveFontSize >= 1 &&
      !options?.isVerticalText &&
      !options?.isTableText &&
      !hasExplicitMetricUnit &&
      !merged.rtl &&
      !merged.lineHeightAbsolute &&
      lnSpcReduction >= 0 &&
      lnSpcReduction <= (shrinkingEmptyCell ? 0.2 : 0.1) &&
      emptyLineRatio >= (shrinkingEmptyCell ? 0.8 : 0.9) &&
      emptyLineRatio <= 1.5 &&
      paragraph.runs.every((r) => !r.math && (r.text === undefined || r.text === '')) &&
      !paragraphRunStyle.baseline &&
      !paragraphRunStyle.highlightColor &&
      !paragraphRunProperties?.child('sym').exists() &&
      !paragraphFonts?.some((f) => ctx.usedEmbeddedFontFamilies?.has(f));
    if (nativeEmptyCell && paragraphFonts) {
      const task = Promise.resolve(paragraphFontsReady).then(() => {
        if (ctx.signal?.aborted) return;
        if (
          ctx.fontLineHeightUnit?.(
            paragraphFonts[0],
            paragraphRunStyle.bold === true,
            paragraphRunStyle.italic === true,
          ) !== undefined
        )
          return;
        paraDiv.style.fontFamily = cssFontFamilyStack(paragraphFonts);
        paraDiv.style.fontWeight = paragraphRunStyle.bold ? 'bold' : 'normal';
        paraDiv.style.fontStyle = paragraphRunStyle.italic ? 'italic' : 'normal';
        if (shrinkingEmptyCell)
          paraDiv.style.fontSize = `${scaledGlyphFontSize(effectiveFontSize)}pt`;
        paraDiv.style.lineHeight = String(1.2 * emptyLineRatio);
      });
      ctx.asyncTasks?.push(task);
      if (!ctx.asyncTasks) void task.catch(() => undefined);
    }
    const percentageAnchor =
      textBody.bodyProperties?.attr('anchor') ?? textBody.layoutBodyProperties?.attr('anchor');
    const percentageEligible =
      options?.isShapeText === true &&
      (!percentageAnchor || percentageAnchor === 't') &&
      (!merged.fontAlignment ||
        merged.fontAlignment === 'auto' ||
        merged.fontAlignment === 'base') &&
      fontScale === 1 &&
      !options?.isTableText &&
      !options?.isVerticalText &&
      !merged.rtl &&
      !hasExplicitMetricUnit &&
      !merged.bulletAutoNum &&
      !merged.bulletChar &&
      percentageLineCell(effectiveFontSize, nativeLineRatio ?? 0, 0) !== undefined;
    const percentageFaces = (percentageEligible ? paragraph.runs : [])
      .filter((run) => run.text?.trim())
      .map((run) => {
        const style = { ...defaultRunStyle };
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return {
          family: resolvedTextFontStack(
            style,
            run.properties,
            ctx,
            options?.cellTextFontFamily,
          )?.[0],
          bold: style.bold === true,
          italic: style.italic === true,
          text: run.text!,
          valid:
            !run.math &&
            !run.properties?.child('sym').exists() &&
            !style.baseline &&
            !style.highlightColor &&
            !style.textNoFill &&
            !style.textOutlineWidth &&
            !style.textGradientCss &&
            !style.textPatternCss &&
            style.fontSize === effectiveFontSize &&
            !/[^\t\u0020-\u024f\u2000-\u218f]/u.test(run.text!),
        };
      });
    percentageRows.push({
      paragraph: paraDiv,
      runs: nativePaintRuns,
      points: effectiveFontSize,
      ratio: nativeLineRatio,
      faces: percentageFaces,
      eligible:
        percentageEligible &&
        percentageFaces.every(
          (face) => face.valid && face.family && !ctx.usedEmbeddedFontFamilies?.has(face.family),
        ),
    });
    if (
      textBody.paragraphs.length === 1 &&
      options?.isShapeText &&
      !options?.isVerticalText &&
      !options?.isTableText &&
      fontScale === 1 &&
      getEffectiveBodyPrChild(textBody, 'noAutofit')?.exists() &&
      !hasExplicitMetricUnit &&
      !merged.rtl &&
      !bulletPrefix &&
      (!merged.fontAlignment ||
        merged.fontAlignment === 'auto' ||
        merged.fontAlignment === 'base') &&
      merged.lineHeightPercent === undefined &&
      !merged.lineHeightAbsolute &&
      (!percentageAnchor || ['t', 'ctr', 'b'].includes(percentageAnchor)) &&
      paragraphFonts?.[0] &&
      !ctx.usedEmbeddedFontFamilies?.has(paragraphFonts[0]) &&
      paragraph.runs.some((run) => !!run.text?.trim()) &&
      paragraph.runs.every((run) => {
        if (
          run.math ||
          run.properties?.child('sym').exists() ||
          (run.text && /[^\u0020-\u024f\u2000-\u218f]/u.test(run.text))
        )
          return false;
        const style = { ...defaultRunStyle };
        if (run.properties) mergeRunProps(style, run.properties, ctx);
        return (
          !style.baseline &&
          style.fontSize === paragraphRunStyle.fontSize &&
          !!style.bold === !!paragraphRunStyle.bold &&
          !!style.italic === !!paragraphRunStyle.italic &&
          JSON.stringify(style.fontFamilyStack ?? style.fontFamily) ===
            JSON.stringify(paragraphRunStyle.fontFamilyStack ?? paragraphRunStyle.fontFamily)
        );
      })
    ) {
      defaultSingleLine = {
        paragraph: paraDiv,
        runs: nativePaintRuns,
        points: effectiveFontSize,
        family: paragraphFonts[0],
        bold: !!paragraphRunStyle.bold,
        italic: !!paragraphRunStyle.italic,
        text: paragraph.runs.map((run) => run.text ?? '').join(''),
        horizontalFrame: options.nativeHorizontalFrame,
      };
    }
    container.appendChild(paraDiv);
    for (const candidate of terminalHangingCandidates) {
      scheduleTerminalHangingPunctuation(paraDiv, candidate.element, candidate.text, ctx);
    }
    if (canResolveExplicitTabs && explicitTabMarkers.length > 0) {
      scheduleExplicitTabLayout(
        paraDiv,
        explicitTabMarkers,
        merged.tabStops ?? [],
        merged.defaultTabSize ?? 96,
        ctx,
        explicitTabAxis,
      );
    }
  }
  if (ctx.asyncTasks && defaultSingleLine && ctx.measurementRoot && ctx.fontFaceMetrics) {
    const row = defaultSingleLine,
      prior = ctx.asyncTasks.slice(numberTaskOffset);
    ctx.asyncTasks.push(Promise.allSettled(prior).then(() => alignDefaultSingleLine(row, ctx)));
  }
  if (ctx.asyncTasks && percentageRows[0]?.eligible && ctx.measurementRoot && ctx.fontFaceMetrics) {
    const prior = ctx.asyncTasks.slice(percentageTaskOffset);
    ctx.asyncTasks.push(
      Promise.allSettled(prior).then(() => alignPercentageParagraphs(percentageRows, ctx)),
    );
  }
  if (
    ctx.asyncTasks &&
    numberRows.length &&
    numberRows.length === textBody.paragraphs.length &&
    numberRows.every(
      (row) =>
        row.points === numberRows[0].points &&
        row.family === numberRows[0].family &&
        row.bold === numberRows[0].bold,
    )
  ) {
    const prior = ctx.asyncTasks.slice(numberTaskOffset);
    ctx.asyncTasks.push(
      Promise.allSettled(prior).then(() => alignDefaultNumberedParagraphs(numberRows, ctx)),
    );
  }
}

function nativeBodyLineMetrics(
  ctx: RenderContext,
  family: string,
  style: MergedRunStyle,
  top: boolean,
) {
  if (!top || !ctx.nativeGlyphRuns) return;
  const metrics = ctx.fontFaceMetrics?.(family, style.bold === true, style.italic === true);
  return metrics?.syntheticBold === false && (!style.italic || metrics.syntheticItalic === false)
    ? metrics.lineMetrics
    : undefined;
}
