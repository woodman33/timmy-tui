/**
 * Round R4 (helper H93): the operator's token for Timmy Cloud's backend, as the client may hold it: only in a file of the
 * operator's own, readable by its owner alone (0600 or 0400), named by its path. The client reads the file at each read of
 * the backend and keeps the token in memory for that read only: it never copies it into a file of its own, never prints it,
 * and takes it out of every word it prints or stores (redactToken). A looser file, a symbolic link, another account's file,
 * an empty or oversized one are refused, in words that name the file and never its contents.
 *
 * The backend's address: http:// only to a loopback address (127.0.0.1, ::1, localhost: the token never crosses a network
 * unencrypted), https:// anywhere; no user name or password, query or fragment in it.
 */
export { TOKEN_SHAPE, readTokenFile, redactToken, type TokenRead } from '../utils/owner-token-file.js';

const LOOPBACK = new Set(['127.0.0.1', '[::1]', 'localhost']);

/** The backend's address as the client keeps it (origin and path, no trailing slash), or why it is refused. */
export function checkBackendUrl(raw: string): { url: string } | { why: string } {
  let u: URL;
  try { u = new URL(raw); } catch { return { why: `${JSON.stringify(raw)} is not an address (http://127.0.0.1:<port>, or https://<host>)` }; }
  if (u.username || u.password) return { why: 'the address holds a user name or password: give the address alone, and the token in its file' };
  if (u.search || u.hash) return { why: 'the address has a query or a fragment: give the backend\'s address alone' };
  if (u.protocol === 'http:' && !LOOPBACK.has(u.hostname)) {
    return { why: `http:// sends the operator's token unencrypted: it is allowed only to this computer (127.0.0.1, ::1, localhost); use https:// for ${u.hostname}` };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { why: `${u.protocol} is not http: or https:` };
  const pathPart = u.pathname.replace(/\/+$/, '');
  return { url: `${u.protocol}//${u.host}${pathPart}` };
}
