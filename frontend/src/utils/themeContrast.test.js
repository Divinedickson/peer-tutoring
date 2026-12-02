import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { themeBackgrounds, themeChromeColors } from './themePreference.js'

const css = readFileSync(new URL('../theme.css', import.meta.url), 'utf8')
const values = (block) => Object.fromEntries([...block.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]))
const light = values(css.match(/:root \{([^}]+)\}/)[1])
const dark = { ...light, ...values(css.match(/:root\[data-theme='dark'\] \{([^}]+)\}/)[1]) }
function luminance(hex) {
  const linear = hex.slice(1).match(/../g).map((pair) => parseInt(pair, 16) / 255)
    .map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
  return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722
}
function contrast(first, second) {
  const [bright, dim] = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (bright + .05) / (dim + .05)
}

for (const [theme, colors] of Object.entries({ light, dark })) {
  test(`${theme}: shared text/buttons/statuses meet 4.5:1; stars, controls and focus meet 3:1`, () => {
    const textPairs = ['background', 'surface', 'surface-raised', 'surface-muted'].flatMap((background) =>
      ['text', 'text-muted', 'brand'].map((foreground) => [foreground, background]))
    textPairs.push(['brand', 'brand-soft'], ['on-action', 'action'], ['on-action', 'action-hover'],
      ['success', 'success-soft'], ['scheduled', 'scheduled-soft'], ['warning', 'warning-soft'], ['danger', 'danger-soft'])
    const graphicPairs = ['surface', 'background', 'brand-soft'].flatMap((background) =>
      ['star', 'star-empty', 'focus'].map((foreground) => [foreground, background]))
    graphicPairs.push(['control-border', 'surface'], ['control-border', 'background'])
    graphicPairs.push(['focus', 'danger-soft'])
    graphicPairs.push(['scheduled', 'surface'], ['warning', 'surface'])
    for (const [minimum, pairs] of [[4.5, textPairs], [3, graphicPairs]]) {
      for (const [foreground, background] of pairs) {
        const ratio = contrast(colors[foreground], colors[background])
        assert.ok(ratio >= minimum, `${theme} ${foreground}/${background}: ${ratio.toFixed(2)}:1 < ${minimum}:1`)
      }
    }
  })
}

test('theme bootstrap colors agree with shared tokens without changing saved preference behavior', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  for (const [name, theme] of Object.entries({ light, dark })) {
    assert.equal(themeBackgrounds[name], theme.background)
    assert.equal(themeChromeColors[name], name === 'light' ? theme.action : theme.surface)
    assert.ok(html.includes(themeBackgrounds[name]))
    assert.ok(html.includes(themeChromeColors[name]))
  }
})
