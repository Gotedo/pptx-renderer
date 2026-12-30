import { expect, test } from '@playwright/test';

for (const grouped of [false, true]) {
  for (const callback of [false, true]) {
    test(`internal link appearance in static and interactive shapes: group=${grouped}, callback=${callback}`, async ({
      page,
    }) => {
      await page.goto('/test/browser/blank.html');
      const result = await page.evaluate(
        async ({ grouped, callback }) => {
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
          const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const p = presentation();
          p.themes.set('', {
            colorScheme: new Map([['hlink', '0563C1']]),
            majorFont: { latin: 'Arial', ea: '', cs: '' },
            minorFont: { latin: 'Arial', ea: '', cs: '' },
            fillStyles: [],
            lineStyles: [],
            bgFillStyles: [],
            effectStyles: [],
          });
          p.slides[0].rels.set('jump', { type: 'slide', target: 'slide2.xml' });
          p.slides.push({
            ...p.slides[0],
            index: 1,
            slidePath: 'ppt/slides/slide2.xml',
            nodes: [],
          });
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
          const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="internal links"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2857500" cy="1428750"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr sz="1600"><a:latin typeface="Arial"/><a:hlinkClick r:id="jump" action="ppaction://hlinksldjump"/></a:rPr><a:t>Types of Voices</a:t></a:r></a:p><a:p><a:r><a:rPr sz="1600" u="none"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:hlinkClick r:id="jump" action="ppaction://hlinksldjump"/></a:rPr><a:t>Authored red with ordinary underlining disabled</a:t></a:r></a:p></p:txBody></p:sp>`;
          p.slides[0].nodes = grouped
            ? [
                parseGroupNode(
                  parseXml(
                    `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3810000" cy="1905000"/><a:chOff x="0" y="0"/><a:chExt cx="2857500" cy="1428750"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                  ),
                ),
              ]
            : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
          const calls: number[] = [];
          const h = renderSlide(p, p.slides[0], {
            pdfjs: false,
            ...(callback
              ? {
                  onNavigate: (target) => {
                    calls.push(target.slideIndex!);
                  },
                }
              : {}),
          });
          document.body.append(h.element);
          await h.ready;
          const links = [...h.element.querySelectorAll<HTMLElement>('[role="link"]')];
          const styles = links.map((link) => {
            const css = getComputedStyle(link);
            return {
              text: link.textContent,
              color: css.color,
              decoration: css.textDecorationLine,
              width: link.getBoundingClientRect().width,
            };
          });
          links[0]?.click();
          h.dispose();
          return { styles, calls };
        },
        { grouped, callback },
      );
      expect(result.styles).toHaveLength(2);
      expect(result.styles[0].color).toBe('rgb(5, 99, 193)');
      expect(result.styles[0].decoration).toBe('underline');
      expect(result.styles[0].width).toBeGreaterThan(40);
      expect(result.styles[1].color).toBe('rgb(255, 0, 0)');
      expect(result.styles[1].decoration).toBe('underline');
      expect(result.calls).toEqual(callback ? [1] : []);
    });
  }
}
