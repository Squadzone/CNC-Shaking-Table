import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendRecordsToBuffer,
  buildEarthquakeDataFromBuffer,
  createSlidingBuffer,
  getBufferFillSeconds,
  isPrivateOrLocalIp,
  parseFdsnwsStationText,
  parseSeedlinkInfoStreamsXml,
  sanitizeSeedCode,
  selectHorizontalChannels,
  validateFdsnwsBaseUrl,
  validateSeedlinkHost,
} from './seedlink';
import { decodeMiniSEEDRecordsWithTime, encodeMiniSEED } from './mseedParser';

test('selectHorizontalChannels prioritizes BHE/BHN over fallback pairs', () => {
  const pair = selectHorizontalChannels([
    { location: '00', channel: 'HHE', samplingRate: 100 },
    { location: '00', channel: 'HHN', samplingRate: 100 },
    { location: '00', channel: 'BHE', samplingRate: 20 },
    { location: '00', channel: 'BHN', samplingRate: 20 },
    { location: '00', channel: 'BHZ', samplingRate: 20 },
  ]);
  assert.ok(pair);
  assert.equal(pair.xChannel, 'BHE');
  assert.equal(pair.yChannel, 'BHN');
  assert.equal(pair.isPrimaryBh, true);
  assert.equal(pair.samplingRate, 20);
});

test('selectHorizontalChannels falls back cleanly to HHE/HHN and BH1/BH2', () => {
  const hh = selectHorizontalChannels([
    { location: '00', channel: 'HHE', samplingRate: 100 },
    { location: '00', channel: 'HHN', samplingRate: 100 },
  ]);
  assert.ok(hh);
  assert.equal(hh.xChannel, 'HHE');
  assert.equal(hh.yChannel, 'HHN');
  assert.equal(hh.isPrimaryBh, false);

  const bh12 = selectHorizontalChannels([
    { location: '10', channel: 'BH1', samplingRate: 20 },
    { location: '10', channel: 'BH2', samplingRate: 20 },
    { location: '10', channel: 'BHZ', samplingRate: 20 },
  ]);
  assert.ok(bh12);
  assert.equal(bh12.xChannel, 'BH1');
  assert.equal(bh12.yChannel, 'BH2');
  assert.equal(bh12.location, '10');
});

test('selectHorizontalChannels returns null when only vertical channel exists', () => {
  const pair = selectHorizontalChannels([
    { location: '00', channel: 'BHZ', samplingRate: 20 },
  ]);
  assert.equal(pair, null);
});

test('parseFdsnwsStationText groups channels per station and skips Z-only stations', () => {
  const sample = `#Network|Station|Location|Channel|Latitude|Longitude|Elevation|Depth|Azimuth|Dip|SensorDescription|Scale|ScaleFreq|ScaleUnits|SampleRate|StartTime|EndTime
GE|UGM|00|BHE|-7.9125|110.5231|350|0|90|0|Yogyakarta STS-2|1000|0.1|M/S|20.0|2008-01-01T00:00:00|
GE|UGM|00|BHN|-7.9125|110.5231|350|0|0|0|Yogyakarta STS-2|1000|0.1|M/S|20.0|2008-01-01T00:00:00|
GE|ONLYZ|00|BHZ|0|0|0|0|0|-90|Vertical Only|1000|0.1|M/S|20.0|2008-01-01T00:00:00|
GE|PLAI|00|HHE|-8.7|115.2|100|0|90|0|Bali Broadband|1000|0.1|M/S|100.0|2012-01-01T00:00:00|
GE|PLAI|00|HHN|-8.7|115.2|100|0|0|0|Bali Broadband|1000|0.1|M/S|100.0|2012-01-01T00:00:00|
`;
  const stations = parseFdsnwsStationText(sample);
  assert.equal(stations.length, 2);
  assert.equal(stations[0].id, 'GE.UGM');
  assert.equal(stations[0].pair?.xChannel, 'BHE');
  assert.equal(stations[0].pair?.yChannel, 'BHN');
  assert.equal(stations[1].id, 'GE.PLAI');
  assert.equal(stations[1].pair?.xChannel, 'HHE');
});

test('parseSeedlinkInfoStreamsXml extracts stations and horizontal pairs', () => {
  const xml = `<?xml version="1.0"?>
<seedlink software="SeedLink v3.1">
  <station name="JAGI" network="GE" description="Jajag, East Java">
    <stream location="00" seedname="BHE" type="D"/>
    <stream location="00" seedname="BHN" type="D"/>
    <stream location="00" seedname="BHZ" type="D"/>
  </station>
  <station name="VERT" network="GE" description="Only Z">
    <stream location="00" seedname="BHZ" type="D"/>
  </station>
</seedlink>`;
  const stations = parseSeedlinkInfoStreamsXml(xml);
  assert.equal(stations.length, 1);
  assert.equal(stations[0].id, 'GE.JAGI');
  assert.equal(stations[0].pair?.xChannel, 'BHE');
  assert.equal(stations[0].pair?.yChannel, 'BHN');
});

test('sliding buffer keeps 30s window and deduplicates overlapping timestamps', () => {
  const start = Date.UTC(2026, 0, 1, 0, 0, 0);
  let buf = createSlidingBuffer(30);

  // Add 20 seconds of data at 10 Hz
  buf = appendRecordsToBuffer(buf, [
    {
      id: 'GE.UGM.00.BHE',
      network: 'GE',
      station: 'UGM',
      location: '00',
      channel: 'BHE',
      samplingRate: 10,
      startTimeMs: start,
      samples: Array.from({ length: 200 }, (_, i) => i),
    },
    {
      id: 'GE.UGM.00.BHN',
      network: 'GE',
      station: 'UGM',
      location: '00',
      channel: 'BHN',
      samplingRate: 10,
      startTimeMs: start,
      samples: Array.from({ length: 200 }, (_, i) => -i),
    },
  ]);

  // Add overlapping 20 seconds (t=15s..35s) -> should deduplicate 15..20s and trim 0..5s
  buf = appendRecordsToBuffer(buf, [
    {
      id: 'GE.UGM.00.BHE',
      network: 'GE',
      station: 'UGM',
      location: '00',
      channel: 'BHE',
      samplingRate: 10,
      startTimeMs: start + 15000,
      samples: Array.from({ length: 200 }, (_, i) => 1000 + i),
    },
    {
      id: 'GE.UGM.00.BHN',
      network: 'GE',
      station: 'UGM',
      location: '00',
      channel: 'BHN',
      samplingRate: 10,
      startTimeMs: start + 15000,
      samples: Array.from({ length: 200 }, (_, i) => -(1000 + i)),
    },
  ]);

  const span = getBufferFillSeconds(buf, 'BHE');
  assert.ok(span <= 30 && span >= 29.5, `expected ~30s span, got ${span}`);
  assert.equal(buf.channels.BHE.samples.length, 301);

  const station = parseFdsnwsStationText(
    'GE|UGM|00|BHE|-7.9|110.5|350|0|90|0|UGM|1|1|M/S|10|2020-01-01|\nGE|UGM|00|BHN|-7.9|110.5|350|0|0|0|UGM|1|1|M/S|10|2020-01-01|'
  )[0];
  const eq = buildEarthquakeDataFromBuffer(buf, station, 'BHE', 'BHN');
  assert.ok(eq);
  assert.equal(eq.x.length, 301);
  assert.equal(eq.y.length, 301);
});

test('security validators block private IPs, arbitrary hosts, and CRLF commands', () => {
  assert.equal(isPrivateOrLocalIp('127.0.0.1'), true);
  assert.equal(isPrivateOrLocalIp('localhost'), true);
  assert.equal(isPrivateOrLocalIp('169.254.169.254'), true);
  assert.equal(isPrivateOrLocalIp('10.0.0.5'), true);
  assert.equal(isPrivateOrLocalIp('192.168.1.10'), true);
  assert.equal(isPrivateOrLocalIp('::1'), true);
  assert.equal(isPrivateOrLocalIp('geofon.gfz.de'), false);

  assert.equal(validateSeedlinkHost('geofon.gfz.de'), 'geofon.gfz.de');
  assert.equal(validateSeedlinkHost('evil.example.com'), null);
  assert.equal(validateSeedlinkHost('127.0.0.1'), null);

  assert.equal(validateFdsnwsBaseUrl('https://geofon.gfz.de/fdsnws'), 'https://geofon.gfz.de/fdsnws');
  assert.equal(validateFdsnwsBaseUrl('http://geofon.gfz.de/fdsnws'), null);
  assert.equal(validateFdsnwsBaseUrl('https://127.0.0.1/fdsnws'), null);

  assert.equal(sanitizeSeedCode('GE', 4), 'GE');
  assert.equal(sanitizeSeedCode('GE\r\nDATA', 10), null);
  assert.equal(sanitizeSeedCode('UGM END', 10), null);
  assert.equal(sanitizeSeedCode('', 2, { allowEmpty: true }), '');
});

test('decodeMiniSEEDRecordsWithTime round-trips encodeMiniSEED samples and timestamp', () => {
  const encoded = encodeMiniSEED([
    {
      id: 'GE.UGM.00.BHE',
      network: 'GE',
      station: 'UGM',
      location: '00',
      channel: 'BHE',
      samplingRate: 20,
      samples: [10, 20, 30, 40, -15, 25, 0, 12],
    },
  ]);
  const decoded = decodeMiniSEEDRecordsWithTime(encoded);
  assert.equal(decoded.length, 1);
  assert.equal(decoded[0].network, 'GE');
  assert.equal(decoded[0].station, 'UGM');
  assert.equal(decoded[0].channel, 'BHE');
  assert.equal(decoded[0].samplingRate, 20);
  assert.deepEqual(decoded[0].samples, [10, 20, 30, 40, -15, 25, 0, 12]);
  assert.equal(decoded[0].startTimeMs, Date.UTC(2026, 0, 1, 0, 0, 0));
});
