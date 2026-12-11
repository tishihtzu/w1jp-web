# W1JP high altitude balloon tracker

Open `/hab.html` from the home page's Etcetera section. The initial view shows the launch day so both telemetry and individual reception reports are available. **Full flight** expands the range to the configured historical boundaries. The summary, charts and exports use the selected UTC dates. Only the linked operator report describes the whole flight independently of the selected range.

## Architecture

```mermaid
flowchart LR
    F[flights.json] --> C[Browser controller]
    C --> A[Validated HTTPS queries]
    A --> S[SondeHub Amateur]
    A --> W[WSPR.live ClickHouse]
    S --> B[Browser response cache]
    W --> B
    B --> N[Normalize telemetry and RF reports]
    N --> G[Track and solar geometry]
    G --> M[Leaflet map]
    N --> T[Chart.js charts and report table]
    N --> E[Local download]
```

Vite builds a standalone HTML entry and bundles its ES modules. Bootstrap supplies controls and base styles. The responsive layout lives in `hab.css`. The page uses the site’s Bootstrap light appearance. Firebase serves the generated files from `dist`. The requests originate in the visitor's browser. A proxy would add a deployment, operational responsibility and potentially billing for centralized caching or credentials. Both upstreams supported anonymous browser reads during validation.

## N4EAR evidence

Amateur Radio Newsline's interview places the SKY Academy launch in Englewood on February 18, 2026. Some subsequent reports give February 19. Decoded positions already show ascent and travel over Florida on February 18. The first returned timestamp was 14:18:45 UTC. The precise launch instant is unknown. The map uses an approximate Englewood town marker. EARS reports 103 days aloft, about 6⅔ circuits and last transmissions on June 2. The historical boundary comes from that report. [Launch interview](https://www.arnewsline.org/news-text/2026/2/27/joint-balloon-launch-for-florida-hams-students) · [March local report](https://tamiamiarc.org/tarc/files/Communicator-2024-2028/Communicator_26_03.pdf#page=14) · [EARS flight report](https://earsradioclub.org/June2026EARS.pdf#page=2)

On December 11, 2026, a 106-day request ending June 3 returned 4,094 JSON records, 2,873,711 bytes after decompression. The 3,646 distinct timestamps extended through June 2 at 05:08:46 UTC. The launch-day query returned 51 fixes. This verifies availability for this payload and period. No guaranteed amateur retention period or completeness SLA was found. The live endpoint made redistribution of a local archive unnecessary. The repository contains no balloon telemetry snapshot. [Reproduce the archive request](https://api.v2.sondehub.org/amateur/telemetry/N4EAR-1?last=9158400&datetime=2026-06-03T00%3A00%3A00Z&format=json)

The WB8ELK gateway frame at 23:38:43 UTC on February 26 identifies grid QL63KI and both encoded calls. WSPR.live independently records BU2DR receiving N4EAR, 1Z2LKI and 1C2VKS at 23:30, 23:32 and 23:34 UTC, respectively, all in QL63 at 21,096,111 Hz. VK5ARG records the same sequence at 21,096,114 Hz. These are successive two-minute slots. Other decoded frames contain different calls. The configuration associates these specific time/call/grid combinations with the flight. All remaining primary callsign matches are candidates. The uplinked power field can carry telemetry, so its value alone cannot establish transmitter output. [Gateway records for the interval](https://api.v2.sondehub.org/amateur/telemetry/N4EAR-1?last=1200&datetime=2026-02-26T23%3A40%3A00Z&format=json) · [SkyTracker encoding reference](https://sites.google.com/view/picoballoonsbyk9yo/tracking/wspr-message-format) · [Channel and receiver fingerprinting](https://traquito.github.io/pro/telemetry/channels/)

The observed ten-minute schedule and changing 1?2??? calls describe this sample. A unique channel assignment and complete transmitter schedule for the entire flight remain unverified. The decoder used here is upstream of SondeHub. The dashboard reads the APRS-IS gateway's decoded positions and bounded numeric comment fields. It does not run a speculative U4B decoder on coincident traffic.

## Data access

**SondeHub Amateur.** The payload-specific endpoint returns a JSON array. Supply a UTC end timestamp and lookback in seconds. A recent interval yields the latest returned fix after sorting. The collection endpoint also documents `duration=0` and `payload_callsign` for a current-state lookup. The payload history endpoint supports JSON, CSV and KML. The observed HTTP response carried gzip encoding and wildcard CORS. Browsers handle content decoding. The API describes rate limiting and discourages regular polling. The automatic timer refreshes RF data. Manual refresh and range changes retrieve SondeHub history. There is no MQTT subscription in this version. [API specification](https://github.com/projecthorus/sondehub-infra/blob/main/swagger.yaml) · [Telemetry fields and units](https://github.com/projecthorus/sondehub-infra/wiki/%5BDRAFT%5D-Amateur-Balloon-Telemetry-Format)

```text
GET https://api.v2.sondehub.org/amateur/telemetry/N4EAR-1?format=json&last=86400&datetime=2026-02-19T00:00:00Z
GET https://api.v2.sondehub.org/amateur/telemetry?duration=0&payload_callsign=N4EAR-1
```

**WSPR.live.** Send an HTTPS GET to `https://db1.wspr.live/` with a single URL-encoded `query` parameter. The service documents 20 requests/minute, support for HTTP stream compression and filtering of other query parameters. No guaranteed execution-time budget was found. The public archive extends back to 2008 and has documented historical ingestion gaps. Both this service and SondeHub returned `Access-Control-Allow-Origin: *` to a W1JP Origin header. Headless Chrome also successfully fetched both across origins. [Database documentation and service history](https://wspr.live/)

Live `DESCRIBE wspr.rx` returned the following schema on December 11, 2026. The band code for 15 meters is 21. Frequency is a receiver measurement in Hz, power is reported dBm, SNR is dB and distance is reported km. The provider leaves drift units uncertain. Chart and table values preserve the signed source reading.

|                       Columns                       |    ClickHouse type     |
|:---------------------------------------------------:|:----------------------:|
|                  `id`, `frequency`                  |         UInt64         |
|                       `time`                        |        DateTime        |
|                       `band`                        |         Int16          |
| `rx_sign`, `tx_sign`, `rx_loc`, `tx_loc`, `version` | LowCardinality(String) |
|       `rx_lat`, `rx_lon`, `tx_lat`, `tx_lon`        |        Float32         |
|         `distance`, `azimuth`, `rx_azimuth`         |         UInt16         |
|           `power`, `snr`, `drift`, `code`           |          Int8          |

```sql
DESCRIBE wspr.rx;

SELECT time, tx_sign, tx_loc, rx_sign, rx_loc, frequency, power, drift, snr, distance
FROM wspr.rx
WHERE band = 21 AND tx_sign IN ('N4EAR', '1Z2LKI', '1C2VKS')
  AND time >= toDateTime('2026-02-26 23:30:00', 'UTC')
  AND time < toDateTime('2026-02-26 23:36:00', 'UTC')
ORDER BY rx_sign, time LIMIT 100;

SELECT count(), uniqExact(rx_sign)
FROM wspr.rx
WHERE band = 21 AND tx_sign = 'N4EAR'
  AND time >= toDateTime('2026-02-18 00:00:00', 'UTC')
  AND time < toDateTime('2026-02-19 00:00:00', 'UTC');
```

The app limits a selection to 120 days. Up to seven days, it fetches 5,001 ordered rows to detect a 5,000-row interactive detail cap. A visible notice identifies partial results. Local paging and searching operate on loaded reports. Narrow the dates to inspect omitted records. Longer selections request count and unique receiver totals from ClickHouse. RF detail charts use the loaded reports. **All WSPR reports in range** downloads the complete selection on demand, using successive seven-day windows and keyset pages ordered by time and UInt64 spot ID. Pages start at least 3.5 seconds apart. Changing the selection or pressing Cancel interrupts the export. To bound client memory, selections above 100,000 valid reports require a shorter range. **Filtered WSPR reports** exports the current table search. The current SondeHub payload endpoint delivers one array per query without a documented pagination cursor. [WSPRnet](https://wsprnet.org/) and [WSPR Rocks](https://wspr.rocks/) provide additional reception context.

## Measurements and calculations

- UTC ranges include the first calendar day and the entire final day, capped at the present instant. Storage and comparisons use epoch milliseconds. Charts, downloads and map popups display UTC.
- Normalization checks payload identity, timestamps, coordinates and field ranges, orders by time and retains the first valid fix per timestamp. Separate gateway timestamps may describe the same transmission. Optional missing measurements remain null. Sample-average altitude weights each valid returned observation equally.
- SondeHub supplies altitude in meters, horizontal velocity in m/s or speed in km/h, and heading in degrees true. Gateway comments can supply knots, volts, a grid and sensor temperature. Only the explicit external temperature field populates outside temperature. Internal or gateway sensor temperature has its own series. Missing angular and speed observations can use initial bearing and speed from the preceding accepted leg.
- Distances use the haversine formula and mean Earth radius 6,371.0088 km. Speed is segment distance divided by elapsed hours. The initial bearing uses spherical forward azimuth. Zero-distance legs have undefined bearing. Segments over 24 hours or 350 km/h are excluded from derived totals and connecting lines. These are engineering heuristics. Individual valid source fixes remain inspectable.
- The shortest signed longitude change falls in the interval from −180° inclusive to +180° exclusive. Summing accepted changes unwraps the track. The magnitude divided by 360 estimates net circuits, counting reversal against progress. Missing portions, near-polar motion and quantized positions increase uncertainty. Total track length sums accepted great-circle legs. Reported duration covers the first through last observation in the selection.
- Display lines split at ±180°. The seam latitude is linearly estimated for drawing. Track legs over one hour use dashes, and time-series lines break there. Map color progresses with observation time. Playback steps through actual fixes. RF overlays link reported locator centers with schematic lines. Four-character cells span 2° by 1°, six-character cells span 1/12° by 1/24°. Receiver popups show the supplied cell precision.
- RF counts and rankings include candidate transmissions. Day/night uses approximate solar declination and local hour angle at the reported receiver grid center. The optional terminator follows the selected playback fix. Neither calculation models refraction or ionospheric propagation. [Approximate solar coordinates](https://aa.usno.navy.mil/faq/sun_approx)
- Chart windows share UTC bounds. The time slider beside the chart-window selector pans the zoomed view. Chart.js min/max reduction applies to dense continuous telemetry. Gapped series retain separators. CSV and JSON carry units and source metadata. GeoJSON and KML export individual timestamped fixes or receiver cell centers and retain both RF locators.

## Caching, privacy and dependencies

Cache Storage holds responses keyed by exact query URLs. Historical entries stay fresh for seven days and recent entries for fifteen minutes. A write evicts the oldest key when the cache reaches sixteen entries. Manual refresh bypasses freshness. A source failure can fall back to the matching saved response with the original retrieval time. Storage denial or quota exhaustion allows an in-memory session. There is no service worker or offline page installation.

Requests share a cancellation signal for the active selection. Each attempt has a 25-second timeout. Transient errors allow two retries with 0.5 and 1 second delays. Client errors including rate limits stop the retry loop. A late response cannot replace a newer selection. The timer defaults to off, skips background tabs and has 15- and 30-minute options.

SQL templates use fixed fields and tables, strict radio identifier and grid validation, an enumerated numeric band and validated epoch bounds. Reception IDs retain their UInt64 digits as strings. API labels and map popups use DOM text nodes. KML escapes XML and CSV neutralizes formula prefixes in string values. Public source requests omit credentials. The only analytics code is the site's existing GA module. Firebase Hosting has no repository-defined security headers. This feature requires no change to hosting security settings.

The bundled Bootstrap CSS, Chart.js and its color dependency use MIT licenses. Leaflet uses BSD-2-Clause. Distribution notices are in `public/hab-licenses.txt`. The default atlas uses public-domain Natural Earth 1:110m land polygons rounded to two decimals. The optional OSM street layer requests visible tiles with attribution and browser-managed caching. The app does not prefetch tiles. [Natural Earth land](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson) · [Natural Earth terms](https://www.naturalearthdata.com/about/terms-of-use/) · [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/)

## Add a flight

1. Append an object to `hab/flights.json` using the existing object as the template. Set the display name, unique payload callsign, WSPR callsign, organization, protocol, band code and band label.
2. Supply a launch date and optionally a verified ISO UTC `launchTime`. Use an inclusive `endDate` for historical flights and null for active flights. Specify launch coordinates in latitude/longitude order, or null when unknown. Record the location precision.
3. Enable either or both source identifiers, `sondehub` and `wspr`. Keep unverified telemetry IDs out of `verifiedSequence`. Each verified slot requires its exact UTC instant, encoded callsign and transmitted grid. Keep the evidence in this document. An optional operator flight report supplies the duration, circuit estimate and source link.
4. Exercise the known launch day and an empty interval. For flights longer than 120 days, review successive date windows. Full flight selects at most the latest 120 calendar days.

## Develop, test and deploy

Use Node 24, matching the merge build. Run from the repository root.

```sh
npm ci
npm test
npm run dev
```

Open the printed local address with `/hab.html`. To review the static production build, run the following commands.

```sh
npm run build
npm run preview
```

Run `npm run test:browser` with Google Chrome installed to build the distribution and exercise it with Playwright Core (development only, Apache-2.0). The browser suite starts a loopback preview and intercepts the public APIs with explicitly synthetic responses. The Node tests also use synthetic frames and reception records. For live acceptance, open launch day, select Full flight, inspect date-line segments, scrub playback, toggle receivers on the launch-day map, change a chart window, sort and filter the report table, and download data. Test a fresh request with one source blocked, then repeat a previously cached selection offline. Verify the light appearance under both system color preferences and at a 375-pixel viewport.

A separate live Chrome run on December 11 retrieved 1,268 launch-day reports from 98 receivers. The full-range aggregate returned 61,271 reports from 713 receivers. A paged full-range JSON export independently returned all 61,271 unique spot IDs, including 14 reports in the three corroborated slots. Accepted position segments gave 6.46 net longitudinal circuits, with six legs excluded. The operator estimate uses its own flight record.

GitHub's existing PR workflow builds a Firebase preview. Production publishing is tied to pushes to master. Review the preview and approve production separately before merging. Generated dist files are ignored.
