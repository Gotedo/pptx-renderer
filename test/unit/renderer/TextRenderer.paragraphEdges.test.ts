import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';

describe('paragraph edge leading without configured metric overrides', () => {
  const content = (lineSpacing = '<spcPct val="150000"/>'): TextBody => ({
    paragraphs: [0, 1].map(() => ({
      level: 0,
      properties: xmlNode(`<pPr><lnSpc>${lineSpacing}</lnSpc><buNone/></pPr>`),
      runs: [{ text: 'Ag', properties: xmlNode('<rPr sz="2000"><latin typeface="Arial"/></rPr>') }],
    })),
  });
  it('restores fallback edge leading when a configured font fails after initial layout', async () => {
    const ctx = createMockRenderContext();
    let unit: number | undefined = 1.2;
    ctx.fontLineHeightUnit = () => unit;
    let settled!: () => void;
    ctx.configuredFontsReady = new Promise<void>((resolve) => {
      settled = resolve;
    });
    ctx.asyncTasks = [];
    const container = document.createElement('div');
    renderTextBody(content(), undefined, ctx, container, { trimOuterParagraphSpacing: true });
    expect((container.lastElementChild as HTMLElement).style.marginBottom).toBe('-6pt');
    unit = undefined;
    settled();
    await Promise.all(ctx.asyncTasks);
    expect((container.lastElementChild as HTMLElement).style.marginBottom).toBe('-5.95pt');
  });
  it('omits the last half-leading using the same Office unit as percentage line spacing', () => {
    const container = document.createElement('div');
    renderTextBody(content(), undefined, createMockRenderContext(), container, {
      trimOuterParagraphSpacing: true,
    });
    expect((container.children[0] as HTMLElement).style.marginBottom).toBe('');
    expect((container.children[1] as HTMLElement).style.marginBottom).toBe('-5.95pt');
  });
  it.each(['<spcPts val="3000"/>', '<spcPct val="100000"/>', '<spcPct val="80000"/>'])(
    'preserves absolute or compact line spacing: %s',
    (spacing) => {
      const container = document.createElement('div');
      renderTextBody(content(spacing), undefined, createMockRenderContext(), container, {
        trimOuterParagraphSpacing: true,
      });
      expect((container.lastElementChild as HTMLElement).style.marginBottom).toBe('0px');
    },
  );
  it.each([
    { trimOuterParagraphSpacing: false },
    { trimOuterParagraphSpacing: true, isVerticalText: true },
  ])('preserves the opt-out or vertical text: %j', (options) => {
    const container = document.createElement('div');
    renderTextBody(content(), undefined, createMockRenderContext(), container, options);
    expect((container.lastElementChild as HTMLElement).style.marginBottom).not.toContain('-');
  });
  it('scales the removed leading with the paragraph under shrinking autofit', () => {
    const body = content();
    body.bodyProperties = xmlNode('<bodyPr><normAutofit fontScale="50000"/></bodyPr>');
    const container = document.createElement('div');
    renderTextBody(body, undefined, createMockRenderContext(), container, {
      trimOuterParagraphSpacing: true,
    });
    expect((container.lastElementChild as HTMLElement).style.marginBottom).toBe('-2.975pt');
  });
});
