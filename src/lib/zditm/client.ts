const API = 'https://www.zditm.szczecin.pl/api/v2';

/** The `data` of an answer. A trajectory has none: it is its own answer. */
function dataOf<T>(body: unknown): T {
	return (typeof body === 'object' && body !== null && 'data' in body ? body.data : body) as T;
}

/**
 * GETs a path of the ZDiTM API v2, such as `/departure-boards/10812`, and resolves the parsed
 * `data` of the answer; a trajectory is GeoJSON without a `data` and is resolved whole. `T` is
 * the type of what is resolved, one of those in `./types`.
 *
 * The request carries no header of its own, so the browser sends it without a preflight. It is
 * the browser's HTTP cache that honours `Cache-Control` and asks again with an `ETag`: a header
 * set here, `If-None-Match` included, would put an `OPTIONS` request before every GET, because
 * the API lets the browser remember no preflight (`access-control-max-age: 0`). Any non-2xx
 * answer rejects with an error that names the path and the status.
 */
export async function get<T>(path: string): Promise<T> {
	const response = await fetch(API + path);
	if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
	return dataOf<T>(await response.json());
}
