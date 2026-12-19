// What dsx must report for colour.html. Expected ratios come from test/wcag.mjs, not from dsx.
import { rgb, ratio, shown } from '../wcag.mjs';

export default ({ code, summary: s }, t) => {
  t.eq('dsx finishes', code, 0);
  if (!s) return;
  const pair = (text, background) => s.contrast.pairs.find((p) => p.text === text && p.background === background);
  const expect = (label, text, background, aa, rgbText = rgb(text)) => {
    const p = pair(text, background);
    t.ok(`${label}: pair ${text} on ${background} is listed`, p, JSON.stringify(s.contrast.pairs.map((x) => `${x.text} on ${x.background}`)));
    if (!p) return;
    t.eq(`${label}: ratio`, p.ratio, shown(ratio(rgbText, rgb(background))));
    t.eq(`${label}: meets AA`, p.aa, aa);
  };
  expect('body text', '#333333', '#ffffff', true);
  expect('4.48:1 is below AA, not rounded up', '#777777', '#ffffff', false);
  expect('4.54:1 passes', '#767676', '#ffffff', true);
  expect('white on the dark panel', '#ffffff', '#1a1a1a', true);
  expect('white on the brand button', '#ffffff', '#0055aa', true);
  expect('half-opacity black, laid over white', '#000000 @0.5', '#ffffff', false, [127.5, 127.5, 127.5]);

  const large = pair('#949494', '#ffffff');
  t.ok('large text: pair is listed', large);
  if (large) { t.eq('large text: ratio', large.ratio, shown(ratio(rgb('#949494'), rgb('#ffffff')))); t.eq('large text: meets AA as large text', [large.aa, large.largeTextOnly], [true, true]); }

  t.ok('text on the gradient is counted as not measured', parseFloat(s.contrast.notMeasured) > 0, s.contrast.notMeasured);
  t.ok('no pair is measured on the gradient\'s colours', !s.contrast.pairs.some((p) => ['#000000', '#444444'].includes(p.background)));
  t.ok('screen-reader-only red text is left out', !s.contrast.pairs.some((p) => p.text === '#ff0000'));
  t.ok('green text at opacity 0 is left out', !s.contrast.pairs.some((p) => p.text === '#00ff00'));
  t.ok('the undrawn red hover layer is not taken as a background', !s.contrast.pairs.some((p) => p.background === '#cc0000'));

  const colour = (hex) => s.colours.find((c) => c.hex === hex);
  t.eq('ink colour keeps its variable name', colour('#333333')?.variable, '--ink');
  t.eq('brand colour keeps its variable name', colour('#0055aa')?.variable, '--brand');
  t.ok('a colour no variable holds is listed', colour('#123456'), JSON.stringify(s.colours.map((c) => c.hex)));
  t.eq('…with no variable', colour('#123456')?.variable, null);
};
