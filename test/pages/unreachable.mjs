// An address that cannot be reached (.invalid never resolves): dsx must stop, say why, and write nothing.
export const path = 'http://dsx-test.invalid/';
export default ({ code, stderr, summary }, t) => {
  t.eq('dsx stops with exit code 1', code, 1);
  t.ok('the message gives Chrome\'s reason', /ERR_NAME_NOT_RESOLVED/.test(stderr), stderr.trim());
  t.eq('no summary.json is written', summary, null);
};
