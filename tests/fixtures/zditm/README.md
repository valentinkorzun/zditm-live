# ZDiTM API v2 fixtures

Real answers of `https://www.zditm.szczecin.pl/api/v2`, recorded on 2026-12-11 around 22:55 UTC
(night: few departures). Agents cannot reach the API from their sandbox, so tests use these files
with a mocked `fetch`; the app calls the API straight from the browser (no key, CORS `*`).

| File                         | Endpoint                              | Cache-Control        | Notes                                                        |
| ---------------------------- | ------------------------------------- | -------------------- | ------------------------------------------------------------ |
| `stops.json`                 | `GET /stops`                          | `max-age=28800`      | trimmed to 46 of 1563 posts: every post of 10 names          |
| `lines.json`                 | `GET /lines`                          |                      | all lines                                                    |
| `vehicles.json`              | `GET /vehicles`                       | `max-age=5`          | all vehicles on the road at that time                        |
| `trajectory-line-1.json`     | `GET /trajectories/{line id}`         |                      | GeoJSON `FeatureCollection` of line id 1                     |
| `departure-board-10812.json` | `GET /departure-boards/{post number}` | `max-age=10`, `ETag` | Brama Portowa, post 10812                                    |
| `departure-board-10813.json` | `GET /departure-boards/{post number}` | `max-age=10`, `ETag` | Brama Portowa, post 10813; has real-time and scheduled times |

Facts the app depends on:

- Every answer is `{ "data": ... }`, except a trajectory, which is GeoJSON with `attributes`.
- A post (`stops[].number`) is one pole; a user's stop is every post with the same `name`
  (680 names, 1563 posts). `stops.json` has Brama Portowa with 10 posts, names with Polish letters
  (Bałtycka, Będargowo, Basen Górniczy, Arkońska Szpital, Plac Rodła), a near-duplicate
  (Będargowo and Będargowo 12), a technical post (`(tech.) Elektrownia`, `technical: true`) and a
  railway stop (`SKM Dworzec Główny (Kolumba)`, `railway_station_name` set).
- A departure board takes one post number. `departures[].departure_time` has `scheduled`,
  `estimated`, `real_time`, `departing_now` and `canceled`; `trip.headsign.short` is the direction.
- All times are UTC (`...Z`); the app shows them in Europe/Warsaw.
- `trajectories/{id}` takes the line's `id`, not its `number`; `vehicles[].line.id` matches it.
- Rate limit: 100 requests per minute per IP, and `304 Not Modified` answers count too.
