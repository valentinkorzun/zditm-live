const API = 'https://www.zditm.szczecin.pl/api/v2';

/** What a path answered last: its `ETag` when it gave one, and the parsed body. */
const remembered = new Map<string, { etag: string | null; body: unknown }>();

/** The `data` of an answer. A trajectory has none: it is its own answer. */
function dataOf<T>(body: unknown): T {
	return (typeof body === 'object' && body !== null && 'data' in body ? body.data : body) as T;
}

/**
 * GETs a path of the ZDiTM API v2, such as `/departure-boards/10812`, and resolves the parsed
 * `data` of the answer; a trajectory is GeoJSON without a `data` and is resolved whole. `T` is
 * the type of what is resolved, one of those in `./types`.
 *
 * Each 2xx answer is remembered with its `ETag`. The next request for the same path sends the
 * `ETag` as `If-None-Match`, and the `304` that answers it resolves the remembered data. Any other
 * answer rejects with an error that names the path and the status.
 */
export async function get<T>(path: string): Promise<T> {
	const known = remembered.get(path);
	const response = await fetch(
		API + path,
		known?.etag ? { headers: { 'If-None-Match': known.etag } } : undefined
	);
	if (response.status === 304 && known) return dataOf<T>(known.body);
	if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
	const body: unknown = await response.json();
	remembered.set(path, { etag: response.headers.get('ETag'), body });
	return dataOf<T>(body);
}
