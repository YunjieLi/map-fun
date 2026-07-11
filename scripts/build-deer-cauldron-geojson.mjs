import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'src/deer-cauldron');

const KEY_LOCATIONS = new Set([
  '皇宫',
  '北京城',
  '五台山',
  '神龙岛',
  '昆明',
  '鹿鼎山',
  '莫斯科',
  '通吃岛',
  '台湾',
  '大理',
]);

const COORDINATES_BY_MAP_NAME = {
  桐乡市崇福镇: [120.4315751, 30.5291736],
  嘉兴: [120.7510971, 30.7474425],
  扬州: [119.4077658, 32.3968554],
  故宫博物院: [116.3907817, 39.9174311],
  礼亲王府: [116.3700922, 39.9191843],
  北京天桥: [116.3919347, 39.8899984],
  北京郭公庄: [116.2960281, 39.8133778],
  周口店镇: [115.9456128, 39.6797024],
  五台山清凉寺: [113.491112, 38.9619905],
  椵岛: [124.6532201, 39.5554238],
  少林寺: [112.9352133, 34.5084042],
  崇祯思陵: [116.2322, 40.2912],
  沧州: [116.872441, 38.3089457],
  河间: [116.0901457, 38.4425293],
  帽儿胡同: [116.3912318, 39.9358889],
  郑州: [113.6536663, 34.7475076],
  昆明: [102.720287, 25.0186616],
  曲靖: [103.986131, 25.719931],
  柳州: [109.3833252, 24.3105845],
  'Taehwa-Do': [124.6936678, 39.5210819],
  'Tavrichanka, Russia': [131.8633645, 43.3266836],
  牡丹江: [130.013384, 44.635006],
  'Albazino, Russia': [124.08445, 53.380463],
  莫斯科: [37.6063916, 55.625578],
  廊坊: [116.6926134, 39.5302055],
  王屋山国家地质公园: [112.3211581, 35.2204861],
  安平古堡: [120.1605683, 23.0016115],
  瑷珲古城: [126.8502818, 50.0968842],
  'Nerchinsk, Russia': [116.588341, 51.97694],
  泗阳: [118.6982386, 33.7248317],
  大理: [100.2651597, 25.6074778],
};

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && next === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  const [header, ...body] = rows;
  return body.map((cells) => Object.fromEntries(header.map((key, index) => [key, cells[index] ?? ''])));
}

function featureId(parts) {
  return crypto.createHash('md5').update(parts.join('|')).digest('hex');
}

function ensureSpaceAfterLeadingEmoji(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^(\p{Extended_Pictographic}+\uFE0F?)/u);
  if (!match) return trimmed;
  const emoji = match[0];
  const rest = trimmed.slice(emoji.length);
  if (rest.charAt(0) === ' ') return trimmed;
  return `${emoji} ${rest}`;
}

function splitHuaziDetail(detail) {
  const text = String(detail || '').trim().replace(/[,，]+\s*$/, '');
  if (!text) return [];
  return text
    .split(/(?=\p{Extended_Pictographic})/u)
    .map((part) => ensureSpaceAfterLeadingEmoji(part.replace(/[,，]+\s*$/, '').trim()))
    .filter(Boolean);
}

function normalizeHuaziDetail(detail) {
  return splitHuaziDetail(detail).join('，');
}

function readCsv(name) {
  return parseCsv(fs.readFileSync(path.join(dataDir, 'references', name), 'utf8'));
}

function buildLocations() {
  const rows = readCsv('locations.csv');
  const features = rows.map((row, index) => {
    const bookName = row['书中地点'].trim();
    const mapName = row['地图地点'].trim();
    const coords = COORDINATES_BY_MAP_NAME[mapName];
    if (!coords) {
      throw new Error(`Missing coordinates for map location: ${mapName}`);
    }

    return {
      type: 'Feature',
      id: featureId(['location', bookName]),
      properties: {
        name: bookName,
        mapName,
        pointID: index,
        key: KEY_LOCATIONS.has(bookName),
        critical: false,
        description: row['地点解释'] || '',
        notes: row['地点备注'] || '',
        type: '',
        debut: 1,
      },
      geometry: {
        type: 'Point',
        coordinates: coords.slice(),
      },
    };
  });

  return {
    type: 'FeatureCollection',
    features,
  };
}

function buildEvents(locations) {
  const byName = new Map(locations.features.map((feature) => [feature.properties.name, feature]));
  const rows = readCsv('events.csv');
  let lastChapter = '1';
  const features = rows.map((row, index) => {
    const locationName = row['地点'].trim();
    const location = byName.get(locationName);
    if (!location) {
      throw new Error(`Unknown event location: ${row['地点']} (resolved: ${locationName})`);
    }

    const rawChapter = row['章回'].trim();
    if (rawChapter) lastChapter = rawChapter;
    const chapter = rawChapter || lastChapter;
    const title = row['头衔'].trim();
    const eventText = row['事件'].trim();
    const huaziDetail = normalizeHuaziDetail(row['花字-详细'].trim());
    const notes = row['地点备注'].trim();

    return {
      type: 'Feature',
      id: featureId(['event', String(index), chapter, locationName, eventText]),
      properties: {
        name: locationName,
        event: eventText,
        huaziDetail,
        chapter,
        segID: `seg${index}`,
        segIndex: index,
        title: title === '-' ? '' : title,
        notes,
        pointID: location.properties.pointID,
        'dress code': '',
      },
      geometry: {
        type: 'Point',
        coordinates: location.geometry.coordinates.slice(),
      },
    };
  });

  return {
    type: 'FeatureCollection',
    features,
  };
}

function writeGeojson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

const locations = buildLocations();
const events = buildEvents(locations);

writeGeojson(path.join(dataDir, 'locations.geojson'), locations);
writeGeojson(path.join(dataDir, 'events.geojson'), events);

console.log(`Wrote ${locations.features.length} locations and ${events.features.length} events to ${dataDir}`);
