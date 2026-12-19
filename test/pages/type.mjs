// What dsx must report for type.html: sizes at each width, and the rule behind them.
export default ({ code, summary: s, tokens }, t) => {
  t.eq('dsx finishes', code, 0);
  if (!s) return;
  const style = (start) => s.type.find((x) => x.sample?.startsWith(start));
  const px = (x) => x && Object.fromEntries(Object.entries(x.px).map(([w, v]) => [w, Math.round(v.size * 10) / 10]));
  const h1 = style('A heading sized with clamp');
  t.ok('clamp heading is listed', h1, JSON.stringify(s.type.map((x) => x.sample)));
  t.eq('clamp heading: px at each width', px(h1), { 390: 32, 768: 46.7, 1280: 64 });
  t.eq('clamp heading: size as written', h1?.size, 'clamp(2rem, 1rem + 4vw, 4rem)');
  const lead = style('A lead paragraph');
  t.eq('media-query lead: px at each width', px(lead), { 390: 18, 768: 22, 1280: 22 });
  t.ok('media query is listed', s.mediaQueries.some((m) => m.query === '(min-width: 48em)'), JSON.stringify(s.mediaQueries));
  const step = style('A paragraph sized with a custom');
  t.eq('variable size: px at each width', px(step), { 390: 20, 768: 20, 1280: 20 });
  t.eq('variable size: as written', step?.size, 'var(--step-1)');
  const caps = style('Small capitals');
  t.eq('letter spacing, case and weight', caps && { letterSpacing: caps.letterSpacing, transform: caps.transform, weight: caps.weight }, { letterSpacing: '0.1em', transform: 'uppercase', weight: '700' });
  t.ok('no "undefined" in tokens.css', !/undefined/.test(tokens), tokens?.split('\n').filter((l) => /undefined/.test(l)).join(' | '));
  t.ok('no "NaN" in tokens.css', !/NaN/.test(tokens), tokens?.split('\n').filter((l) => /NaN/.test(l)).join(' | '));
  t.ok('no NaN in summary.json', !/NaN|null,"lineHeight":null/.test(JSON.stringify(s.type)) && s.type.every((x) => Object.values(x.px).every((v) => Number.isFinite(v.size) && (v.lineHeight === null || Number.isFinite(v.lineHeight)))), JSON.stringify(s.type.map((x) => [x.sample?.slice(0, 20), x.lineHeight, x.px])));
};
