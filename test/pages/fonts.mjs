// What dsx must report for fonts.html. Needs Arial installed (Windows and macOS have it).
export default ({ code, summary: s }, t) => {
  t.eq('dsx finishes', code, 0);
  if (!s) return;
  const fam = (name) => s.fonts.find((f) => f.family.toLowerCase() === name.toLowerCase());
  const face = (name, weight) => fam(name)?.faces.find((f) => f.weight === weight);
  t.ok('all three families are listed', ['Local Test', 'Missing Test', 'Unused Test'].every(fam), JSON.stringify(s.fonts.map((f) => f.family)));
  t.eq('local face 400: loaded, no file', face('Local Test', '400') && { loaded: face('Local Test', '400').loaded, file: face('Local Test', '400').file }, { loaded: true, file: null });
  t.eq('local face 700: loaded', face('Local Test', '700')?.loaded, true);
  t.eq('missing file: not loaded', face('Missing Test', '400')?.loaded, false);
  t.ok('missing file: its address is given', face('Missing Test', '400')?.file?.endsWith('/missing.woff2'), face('Missing Test', '400')?.file);
  t.eq('unused face: not loaded', face('Unused Test', '400')?.loaded, false);
  t.eq('loaded families come first', s.fonts[0]?.family.toLowerCase(), 'local test');
};
