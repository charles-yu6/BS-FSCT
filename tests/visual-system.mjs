import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const pages = [
  ['plan', '预测总表', '.finance-sheet'],
  ['monthly', '分月明细', '.month-table'],
  ['posm', 'POSM', '.delivery-row.total'],
  ['foc', 'FOC', '.delivery-row.total'],
  ['fg', 'FG', '.delivery-row.total'],
  ['dashboard', '看板', '.deck-panels'],
]

// Use the computed foreground and alpha-composited ancestor backgrounds, including SVG text.
export function measure() {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const colors = new Map(), styles = new Map()
  function style(el) {
    if (!styles.has(el)) styles.set(el, getComputedStyle(el))
    return styles.get(el)
  }
  function rgba(color) {
    if (!colors.has(color)) {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      colors.set(color, Array.from(ctx.getImageData(0, 0, 1, 1).data))
    }
    return colors.get(color)
  }
  function over(front, under) {
    return under.map((v, i) => v + front[3] / 255 * (front[i] - v))
  }
  function luminance(rgb) {
    return rgb.reduce((sum, byte, i) => {
      const x = byte / 255
      return sum + [0.2126, 0.7152, 0.0722][i] *
        (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
    }, 0)
  }
  const backgrounds = new Map()
  function bg(el) {
    if (!el) return [255, 255, 255]
    if (!backgrounds.has(el)) backgrounds.set(el, over(rgba(style(el).backgroundColor), bg(el.parentElement)))
    return backgrounds.get(el)
  }
  const minima = { text: Infinity, numbers: Infinity }
  const smallest = {}, sizes = new Set()
  for (const el of document.querySelectorAll('.workspace *')) {
    const text = el.matches('input') ? el.value : Array.from(el.childNodes)
      .filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('')
    if (!text?.trim() || el.closest('button:disabled, input:disabled') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const css = style(el), ink = rgba(el instanceof SVGElement ? css.fill : css.color)
    if (!ink[3]) continue // Unfocused editors paint the formatted sibling span.
    const background = bg(el)
    const l1 = luminance(over(ink, background)), l2 = luminance(background)
    const contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
    sizes.add(parseFloat(css.fontSize))
    const kind = /^\s*[-+\d][\d.,%\s]*$/.test(text) ? 'numbers' : 'text'
    if (contrast < minima[kind]) {
      minima[kind] = contrast
      smallest[kind] = el.tagName + '.' + el.className
    }
  }
  const nav = document.querySelector('nav .nav-active svg')
  return {
    document: document.documentElement.scrollWidth, viewport: innerWidth, minima, smallest,
    navSize: style(nav?.parentElement || document.querySelector('nav [aria-current=page]')).fontSize,
    fontSizes: [...sizes].sort((a, b) => a-b), navIcon: nav ? [nav.clientWidth, nav.clientHeight, style(nav).strokeWidth] : null,
    controlsHeight: Math.max(
      0,
      ...Array.from(
        document.querySelectorAll('.top-right, .side-foot, .wb-mobilebar, .wb-tools'),
      ).map((el) => el.offsetHeight),
    ),
  }
}

export async function verifyVisualSystem(page, directory) {
  await mkdir(join(directory, 'shots'), { recursive: true })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  page.setDefaultTimeout(10000)
  const measurements = []
  for (const width of [1440, 380]) {
    await page.setViewportSize({ width, height: width === 380 ? 820 : 900 })
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme)
        await click(theme === 'light' ? '切换亮色' : '切换暗色')
      for (const [id, name, selector] of pages) {
        await click(name)
        await page.locator(selector).first().waitFor()
        await page.mouse.move(0, 0)
        await page.evaluate(async () => {
          scrollTo(0, 0)
          await document.fonts.ready
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
        })
        const result = await page.evaluate(measure)
        const tag = id + '-' + theme + '-' + width
        console.log(tag, JSON.stringify(result))
        assert.equal(result.document, width, tag)
        assert.equal(result.navSize, '13px')
        assert.deepEqual(result.navIcon, [16, 16, '1.5px'])
        assert.ok(result.controlsHeight >= 44)
        assert.ok(result.minima.text >= 4.5 && result.minima.numbers >= 4.5, tag + ' contrast')
        assert.ok(result.fontSizes.every(v => [10, 11, 12, 13, 20, 28].includes(v)), tag + ' type')
        await page.screenshot({ path: join(directory, 'shots', '18-ui-' + tag + '.png'), fullPage: id === 'dashboard', animations: 'disabled' })
        if (width === 380 && id !== 'dashboard') {
          const grid = page.locator('.sheet-scroll,.month-scroll,.delivery-viewport').first()
          result.sticky = await grid.evaluate(async (el, id) => {
            const node = el.querySelector(id === 'plan' ? '.product-cell' : id === 'monthly' ? '.month-table th:first-child' : '.delivery-frozen')
            const footer = el.querySelector('.delivery-row.total, tfoot tr:last-child th')
            const before = node.getBoundingClientRect().x
            const bottom = footer?.getBoundingClientRect().bottom
            el.scrollTo(220, 240)
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
            const out = { scroll: el.scrollLeft, pinDrift: node.getBoundingClientRect().x-before }
            if (footer) out.totalDrift = footer.getBoundingClientRect().bottom - bottom
            el.scrollTo(0,0)
            return out
          }, id)
          assert.ok(result.sticky.scroll > 0 && Math.abs(result.sticky.pinDrift) < 1)
          if ('totalDrift' in result.sticky) assert.ok(Math.abs(result.sticky.totalDrift) < 1, tag+' total')
        }
        if (id === 'plan') {
          const controls = page.locator('nav button,.top-right > button,.workspace-menu > summary')
          await controls.nth(1).focus()
          await page.keyboard.press('Shift+Tab')
          for (const control of await controls.all()) {
            const ring = await control.evaluate(el => [el === document.activeElement,
              getComputedStyle(el).outlineWidth, getComputedStyle(el).outlineColor])
            assert.deepEqual(ring, [true, '2px', theme === 'light' ? 'rgb(44, 154, 143)' : 'rgb(79, 209, 197)'])
            await page.keyboard.press('Tab')
          }
          const metric = await page.locator('.metric-name').first().evaluate(el => ({
            width: el.clientWidth, fits: el.scrollWidth === el.clientWidth,
            tabHeight: document.querySelector('[role=tab]').offsetHeight,
          }))
          assert.ok(metric.fits)
          assert.ok(metric.tabHeight >= 44)
          result.keyboardStops = await controls.count()
        }
        measurements.push({ id, theme, width, ...result })
      }
    }
  }
  await writeFile(join(directory, 'ui-visual-measurements.json'), JSON.stringify(measurements, null, 2) + '\n')
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('切换亮色')
  await click('预测总表')
}
