// What dsx must report for cascade.html: the rule the browser applies, for each case.
// Chrome reports a colour written as #120000 as rgb(18, 0, 0): both name the same colour, so colours are compared as hex.
const hex = (v) => typeof v !== 'string' ? v : v.replace(/rgba?\((\d+),\s*(\d+),\s*(\d+)\)/g, (_, ...c) => '#' + c.slice(0, 3).map((x) => (+x).toString(16).padStart(2, '0')).join(''));
export default ({ code, evidence: e, summary: s }, t) => {
  t.eq('dsx finishes', code, 0);
  if (!e) return;
  // the rule dsx cites for the text colour `key`
  const cites = (label, key, want) => {
    const c = e.color.find((x) => x.key === key);
    if (!c) return t.ok(`${label}: colour ${key} is found`, false, JSON.stringify(e.color.map((x) => x.key)));
    const got = c.src && Object.fromEntries(Object.keys(want).map((k) => [k, hex(c.src[k])]));
    t.eq(label, got, want);
  };
  cites('later of two equal rules', '#120000', { selector: '.order', value: '#120000' });
  cites('more specific rule, though earlier', '#210000', { selector: '#spec .spec', value: '#210000' });
  cites('!important over a later plain rule', '#310000', { selector: '.imp', value: '#310000', important: true });
  cites('stylesheet !important over a plain style attribute', '#410000', { selector: '.inline-beaten', value: '#410000' });
  cites('style attribute !important over stylesheet !important', '#510000', { selector: '(style attribute)', value: '#510000' });
  cites('later cascade layer, though earlier in the file', '#610000', { selector: '.layers', value: '#610000' });
  cites('unlayered rule over a more specific layered one', '#720000', { selector: '.unlayered', value: '#720000' });
  cites('!important: the earlier layer wins', '#810000', { selector: '.reversed', value: '#810000' });
  cites('revert-layer hands back to the earlier layer', '#910000', { selector: '.revert', value: '#910000' });
  cites('@scope: the nearer scope root wins', '#a10000', { selector: 'p', value: '#a10000' });
  cites('nested rule is named in full', '#b10000', { selector: '.nest .child', value: '#b10000' });
  cites('colour set through a variable', '#c20000', { selector: '.uses-var', value: 'var(--c)' });
  cites('colour passed down through inherit', '#d10000', { selector: '.inherit-from', value: '#d10000', inherited: true });

  const text = (start) => e.text.find((x) => x.sample?.startsWith(start));
  const sh = text('The font shorthand');
  // Chrome lists the `font` shorthand as its longhands, so the rule is cited with font-size itself
  t.eq('font-size set by the font shorthand', sh && { selector: sh.src['font-size']?.selector, value: sh.src['font-size']?.value }, { selector: '.shorthand', value: '20px' });
  const h2 = text('A heading with');
  t.eq('heading size from the browser\'s own stylesheet', h2?.src['font-size']?.sheet, 'browser default');

  if (!s) return;
  const v = s.colours.find((c) => c.hex === '#c20000');
  t.eq('the variable\'s value where it is used is named after the variable', v && { variable: v.variable, declared: v.declared }, { variable: '--c', declared: '#c20000' });
};
