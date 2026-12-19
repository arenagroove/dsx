// What dsx must report for states.html: the rules each state adds, and whether keyboard focus can be seen.
const hex = (v) => v.replace(/rgba?\((\d+),\s*(\d+),\s*(\d+)\)/g, (_, ...c) => '#' + c.slice(0, 3).map((x) => (+x).toString(16).padStart(2, '0')).join(''));
export default ({ code, summary: s }, t) => {
  t.eq('dsx finishes', code, 0);
  if (!s) return;
  const comp = (cls) => s.components.find((c) => c.example.includes(cls));
  const has = (c, state, text) => (c?.states[state] || []).some((l) => hex(l).includes(text));
  const btn = comp('btn');
  t.ok('button is listed', btn, JSON.stringify(s.components.map((c) => c.example)));
  t.eq('button: count', btn?.count, 2);
  t.ok('button: hover background', has(btn, 'hover', 'background-color: #003377'), JSON.stringify(btn?.states));
  t.ok('button: focus-visible outline', has(btn, 'focus-visible', '#ffbf47') && has(btn, 'focus-visible', 'outline-offset: 2px'), JSON.stringify(btn?.states));
  t.ok('button: active background', has(btn, 'active', 'background-color: #002255'), JSON.stringify(btn?.states));
  t.eq('button: active differs from hover', btn?.activeSameAsHover, false);
  t.eq('button: keyboard focus can be seen', btn?.keyboardFocus, 'shown');
  const link = comp('quiet');
  t.ok('link is listed', link);
  t.ok('link: hover colour', has(link, 'hover', 'color: #003377'), JSON.stringify(link?.states));
  t.eq('link: keyboard focus cannot be seen', link?.keyboardFocus, 'none');
};
