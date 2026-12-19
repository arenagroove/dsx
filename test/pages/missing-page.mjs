// A page the server answers with 404: dsx must stop, say why, and write nothing.
export const path = 'no-such-page.html';
export default ({ code, stderr, summary }, t) => {
  t.eq('dsx stops with exit code 1', code, 1);
  t.ok('the message names HTTP 404', /HTTP 404/.test(stderr), stderr.trim());
  t.eq('no summary.json is written', summary, null);
};
