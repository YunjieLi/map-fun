mapboxgl.accessToken = window.MAPBOX_ACCESS_TOKEN || '';

var UI_ICONS = {
	play: '<svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5a1 1 0 0 1 1.528-.852l12 7a1 1 0 0 1 0 1.704l-12 7A1 1 0 0 1 5 19z"></path></svg>',
	pause: '<svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="14" y="3" width="5" height="18" rx="1"></rect><rect x="5" y="3" width="5" height="18" rx="1"></rect></svg>',
};

function setButtonIcon(button, iconName) {
	if (button && UI_ICONS[iconName]) {
		button.innerHTML = UI_ICONS[iconName];
	}
}

var map;
var events;
var locations;
var worldBackground;
var beijingAreas;
var sortedPanelEvents = [];
var chapterTimeline = [];
var historicalEvents = [];
var eventRoutes = [];
var routeTravelState = {
	active: false,
	toChapterIndex: null,
	pathCoords: null,
	progress: 0,
};
var locationArcCache = {};
var selectedChapterIndex = 0;
var routeDisplayChapterIndex = 0;
var activeEventId = null;
var timelinePlaying = false;
var timelineAnimationId = null;
var WEI_START_CHAPTER = 2;
var WEI_ASSET_DIR = './assets/';
var WEI_DEFAULT_DRESS_CODE = '小屁孩';
var WEI_DRESS_CODE_ASSETS = {
	小屁孩: '韦小宝-小屁孩.png',
	小太监: '韦小宝-小太监.png',
	大太监: '韦小宝-大太监.png',
	亲贵: '韦小宝-亲贵.png',
	江湖: '韦小宝-江湖.png',
	朝服: '韦小宝-朝服.png',
	和尚: '韦小宝-和尚.png',
	荒岛: '韦小宝-荒岛.png',
	罗刹: '韦小宝-罗刹.png',
	出征: '韦小宝-出征.png',
	黄马褂: '韦小宝-黄马褂.png',
	船上: '韦小宝-船上.png',
};
var LOCATION_ASSET_DIR = './assets/';
var DEFAULT_LOCATION_TYPE = '小镇';
var LOCATION_ICON_PIXEL_RATIO = 2;
var LOCATION_TYPE_ASSETS = {
	城堡: 'location-城堡.png',
	乡间: 'location-乡间.png',
	北京: 'location-北京.png',
	城市: 'location-城市.png',
	大宅: 'location-大宅.png',
	小镇: 'location-小镇.png',
	山岭: 'location-山岭.png',
	海岛: 'location-海岛.png',
	皇宫: 'location-皇宫.png',
	船: 'location-船.png',
	莫斯科: 'location-莫斯科.png',
	鹿鼎山: 'location-鹿鼎山.png',
};

var weiMarker = null;
var weiMarkerAnimationId = null;
var travelCameraMoveHandler = null;
var travelCameraMoveTimeout = null;
var huaziPopupLayer = null;
var huaziPopupStack = null;
var huaziPopupFallbackCoords = null;
var HUAZI_POPUP_DURATION_MS = 2600;
var HUAZI_POPUP_STAGGER_MS = 380;
var HUAZI_POPUP_ENTER_MS = 320;
var HUAZI_POPUP_EXIT_MS = 280;
var HUAZI_POPUP_STACK_GAP_PX = 6;
var HUAZI_POPUP_ENTER_OFFSET_PX = 18;
var HUAZI_POPUP_EXIT_OFFSET_PX = 22;
var HUAZI_POPUP_MARKER_GAP_PX = 8;
var HUAZI_VIEWPORT_STACK_ESTIMATE_PX = 160;
var HUAZI_VIEWPORT_EXTRA_MARGIN_PX = 24;
var huaziViewportAdjustFrame = null;

var locationByPointId = {};
var tripEndpointPointIds = null;
var LOCATION_MARKER_ZOOM_THRESHOLD = 6;
var LOCATION_MARKER_COLLISION_PX = 40;
var ISLAND_LOCATION_NAMES = ['神龙岛', '通吃岛'];
var TIANJIN_TANGGU_COORDS = [117.657, 38.989];
var TONGCHI_TO_BEIBU_SEA_WAYPOINTS = [
	[124.3480223, 38.0258731],
	[125.885206, 34.0559528],
	[128.7599018, 34.6111209],
	[129.9825667, 35.8469973],
];
var basemapStyle = {
	style: 'mapbox://styles/mapbox/light-v11',
	center: [112, 38],
	zoom: 3.2,
	pitch: 0,
	maxZoom: 12,
	language: 'zh-Hans',
	worldview: 'CN',
};

function isValidEventFeature(feature) {
	if (!feature || !feature.properties || !feature.geometry) return false;
	if (!feature.geometry.coordinates || feature.geometry.coordinates.length < 2) return false;

	var props = feature.properties;
	if (props.chapter == null || String(props.chapter).trim() === '') return false;
	if (props.pointID == null) return false;

	if (props.segIndex == null) {
		if (!props.segID) return false;
		var derivedSegIndex = parseInt(String(props.segID).replace('seg', ''), 10);
		if (isNaN(derivedSegIndex)) return false;
	}

	return true;
}

function normalizeEventsData() {
	events.features = events.features.filter(isValidEventFeature);
	events.features.forEach(function(feature) {
		if (feature.properties.segIndex == null && feature.properties.segID) {
			var segIndex = parseInt(String(feature.properties.segID).replace('seg', ''), 10);
			if (!isNaN(segIndex)) feature.properties.segIndex = segIndex;
		}
	});
}

function eventSortKey(feature) {
	var chapter = parseInt(feature.properties.chapter, 10) || 0;
	var seg = feature.properties.segIndex;
	if (seg == null) seg = 0;
	return chapter * 1000 + seg;
}

function groupEventsByChapter(features) {
	var groups = [];
	var byChapter = new Map();

	features.forEach(function(feature) {
		var chapter = feature.properties.chapter || '0';
		if (!byChapter.has(chapter)) byChapter.set(chapter, []);
		byChapter.get(chapter).push(feature);
	});

	Array.from(byChapter.keys()).sort(function(a, b) {
		return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0);
	}).forEach(function(chapter) {
		groups.push({ chapter: chapter, features: byChapter.get(chapter) });
	});

	return groups;
}

function getChapterLabel(chapter) {
	return chapter === '0' ? '插曲' : '第' + chapter + '回';
}

function buildChapterTimeline() {
	sortedPanelEvents = events.features.slice().sort(function(a, b) {
		return eventSortKey(a) - eventSortKey(b);
	});

	return groupEventsByChapter(sortedPanelEvents).map(function(group, index) {
		return {
			chapter: group.chapter,
			label: getChapterLabel(group.chapter),
			index: index,
			features: group.features,
		};
	});
}

function getLastEventForChapter(entry) {
	if (!entry || !entry.features.length) return null;
	return entry.features[entry.features.length - 1];
}

function getEventDressCode(feature) {
	if (!feature || !feature.properties) return '';
	return String(feature.properties['dress code'] || '').trim();
}

function getEventDressCodeEnd(feature) {
	if (!feature || !feature.properties) return '';
	return String(feature.properties['dress code - end'] || '').trim();
}

function parseDressCodeParts(dressCode) {
	var raw = String(dressCode || '').trim();
	if (!raw) return [];
	return raw.split(/[，,]/).map(function(part) {
		return part.trim();
	}).filter(Boolean);
}

function getEventTravelDressCode(feature) {
	var parts = parseDressCodeParts(getEventDressCode(feature));
	if (parts.indexOf('船上') >= 0) return '船上';
	return parts[0] || '';
}

function getEventArrivalDressCode(feature) {
	var endCode = getEventDressCodeEnd(feature);
	if (endCode) return endCode;

	var parts = parseDressCodeParts(getEventDressCode(feature));
	if (parts.length > 1) return parts[parts.length - 1];
	return parts[0] || '';
}

function getWeiAssetForDressCode(dressCode) {
	var code = String(dressCode || '').trim();
	var fileName = WEI_DRESS_CODE_ASSETS[code] || WEI_DRESS_CODE_ASSETS[WEI_DEFAULT_DRESS_CODE];
	return WEI_ASSET_DIR + fileName;
}

function getChapterNumeric(entry) {
	if (!entry) return 0;
	return parseInt(entry.chapter, 10) || 0;
}

function shouldAnimateChapterTransition(prevIndex, nextIndex) {
	var prevChapter = getChapterNumeric(chapterTimeline[prevIndex]);
	var nextChapter = getChapterNumeric(chapterTimeline[nextIndex]);
	// Chapter 1 is setup only — no camera or travel animation into or out of it.
	if (prevChapter === 1 || nextChapter === 1) return false;
	return true;
}

function shouldShowWeiMarkerAtIndex(chapterIndex) {
	var entry = chapterTimeline[chapterIndex];
	return !!(entry && getChapterNumeric(entry) >= WEI_START_CHAPTER);
}

function getChapterEndCoords(chapterIndex) {
	var entry = chapterTimeline[chapterIndex];
	var lastEvent = getLastEventForChapter(entry);
	return lastEvent && lastEvent.geometry && lastEvent.geometry.coordinates
		? lastEvent.geometry.coordinates.slice()
		: null;
}

function getChapterEndPointId(chapterIndex) {
	var entry = chapterTimeline[chapterIndex];
	var lastEvent = getLastEventForChapter(entry);
	return lastEvent && lastEvent.properties ? lastEvent.properties.pointID : null;
}

function ensureWeiMarkerOverlay() {
	if (!map) return null;
	var container = map.getContainer();
	var overlay = container.querySelector('.wei-marker-overlay');
	if (!overlay) {
		overlay = document.createElement('div');
		overlay.className = 'wei-marker-overlay';
		container.appendChild(overlay);
	}
	return overlay;
}

function createWeiMarkerElement() {
	var el = document.createElement('div');
	el.className = 'wei-marker';
	var img = document.createElement('img');
	img.className = 'wei-marker__img';
	img.src = getWeiAssetForDressCode(WEI_DEFAULT_DRESS_CODE);
	img.alt = '韦小宝';
	el.appendChild(img);
	return el;
}

function ensureWeiMarker() {
	if (weiMarker) return weiMarker;
	var overlay = ensureWeiMarkerOverlay();
	var element = createWeiMarkerElement();
	overlay.appendChild(element);
	weiMarker = {
		element: element,
		img: element.querySelector('.wei-marker__img'),
		coords: null,
		visible: false,
		dressCode: WEI_DEFAULT_DRESS_CODE,
	};
	return weiMarker;
}

function setWeiMarkerDressCode(dressCode) {
	ensureWeiMarker();
	var code = String(dressCode || '').trim() || WEI_DEFAULT_DRESS_CODE;
	var nextSrc = getWeiAssetForDressCode(code);
	if (weiMarker.dressCode === code && weiMarker.img && weiMarker.img.getAttribute('src') === nextSrc) {
		return;
	}
	if (weiMarker.img) {
		weiMarker.img.src = nextSrc;
		weiMarker.img.alt = '韦小宝·' + code;
	}
	weiMarker.dressCode = code;
}

function syncWeiMarkerPosition() {
	if (!weiMarker || !weiMarker.visible || !weiMarker.coords || !map) return;
	var point = map.project(weiMarker.coords);
	weiMarker.element.style.transform =
		'translate(' + point.x + 'px, ' + point.y + 'px) translate(-50%, -100%)';
	syncHuaziPopupPositions();
}

function setWeiMarkerVisible(visible) {
	ensureWeiMarker();
	weiMarker.visible = visible;
	weiMarker.element.style.display = visible ? 'block' : 'none';
}

function cancelWeiMarkerAnimation() {
	if (weiMarkerAnimationId) {
		cancelAnimationFrame(weiMarkerAnimationId);
		weiMarkerAnimationId = null;
	}
	clearRouteTravel();
}

function clearRouteTravel() {
	routeTravelState.active = false;
	routeTravelState.toChapterIndex = null;
	routeTravelState.pathCoords = null;
	routeTravelState.progress = 0;
	clearTripEndpointPointIds();
	updateRouteLayers();
	updateLocationMarkersVisibility();
}

function clearPendingRouteTravel() {
	syncRouteDisplayToSelection();
}

function syncRouteDisplayToSelection() {
	routeDisplayChapterIndex = selectedChapterIndex;
	updateRouteLayers();
}

function setWeiMarkerCoords(coords) {
	ensureWeiMarker();
	weiMarker.coords = coords.slice();
	syncWeiMarkerPosition();
}

function concatPathCoords(first, second) {
	if (!first || first.length < 2) return second ? second.slice() : [];
	if (!second || second.length < 2) return first.slice();

	var merged = first.slice();
	var startIdx = coordsEqual(merged[merged.length - 1], second[0]) ? 1 : 0;
	for (var i = startIdx; i < second.length; i += 1) {
		merged.push(second[i]);
	}
	return merged;
}

function isIslandLocationName(name) {
	return ISLAND_LOCATION_NAMES.indexOf(name) >= 0;
}

function buildWaypointTravelPath(from, waypoints, to) {
	var points = [from].concat(
		waypoints.map(function(waypoint) { return waypoint.slice(); })
	).concat([to]);
	var pathCoords = [];

	for (var i = 0; i < points.length - 1; i += 1) {
		var leg = buildLocationArcCoords(points[i], points[i + 1]);
		pathCoords = concatPathCoords(
			pathCoords,
			leg || [points[i].slice(), points[i + 1].slice()]
		);
	}

	return pathCoords;
}

function buildIslandTravelPath(from, to) {
	return buildWaypointTravelPath(from, [TIANJIN_TANGGU_COORDS], to);
}

function buildTongchiToBeibuSeaPath(from, to) {
	return buildWaypointTravelPath(from, TONGCHI_TO_BEIBU_SEA_WAYPOINTS, to);
}

function buildTravelPath(from, to, options) {
	options = options || {};
	var fromName = options.fromName || '';
	var toName = options.toName || '';

	if (fromName === '通吃岛' && toName === '北部海中') {
		return buildTongchiToBeibuSeaPath(from, to);
	}
	if (fromName === '通吃岛' && toName === '台湾') {
		var directArc = buildLocationArcCoords(from, to);
		if (!directArc || directArc.length < 2) return [from.slice(), to.slice()];
		return directArc;
	}
	if (
		(isIslandLocationName(toName) && !isIslandLocationName(fromName)) ||
		(isIslandLocationName(fromName) && !isIslandLocationName(toName))
	) {
		return buildIslandTravelPath(from, to);
	}

	var arcCoords = buildLocationArcCoords(from, to);
	if (!arcCoords || arcCoords.length < 2) return [from.slice(), to.slice()];
	return arcCoords;
}

function shouldSkipEventRoute(fromEvent, toEvent) {
	if (!fromEvent || !toEvent || !fromEvent.properties || !toEvent.properties) return false;

	var fromChapter = parseInt(fromEvent.properties.chapter, 10) || 0;
	var toChapter = parseInt(toEvent.properties.chapter, 10) || 0;
	// Chapter 1 is prologue — no travel line between it and later chapters.
	return (fromChapter === 1) !== (toChapter === 1);
}

function slicePathToProgress(pathCoords, progress) {
	if (pathCoords.length < 2) return pathCoords.slice();
	if (progress >= 1) return pathCoords.slice();
	if (progress <= 0) {
		return [pathCoords[0].slice(), pathCoords[0].slice()];
	}

	var line = turf.lineString(pathCoords);
	var totalLength = turf.length(line, { units: 'kilometers' });
	if (totalLength === 0) {
		return [pathCoords[0].slice(), pathCoords[0].slice()];
	}

	var targetDist = progress * totalLength;
	var sliced = turf.lineSlice(
		turf.point(pathCoords[0]),
		turf.along(line, targetDist, { units: 'kilometers' }),
		line
	);

	return sliced.geometry.coordinates;
}

function getTravelDuration(pathCoords) {
	if (!pathCoords || pathCoords.length < 2) return 0;
	var km = turf.length(turf.lineString(pathCoords), { units: 'kilometers' });
	return Math.min(Math.max(km * 500, 1200), 4500);
}

function animateWeiMarker(pathCoords, duration, onComplete, travelMeta) {
	cancelWeiMarkerAnimation();
	if (!pathCoords || !pathCoords.length) {
		if (onComplete) onComplete();
		return;
	}

	var end = pathCoords[pathCoords.length - 1];
	if (pathCoords.length < 2 || duration <= 0) {
		setWeiMarkerVisible(true);
		setWeiMarkerCoords(end);
		if (onComplete) onComplete();
		return;
	}

	setWeiMarkerVisible(true);
	setWeiMarkerCoords(pathCoords[0]);

	if (travelMeta) {
		setTripEndpointPointIds(travelMeta.fromPointId, travelMeta.toPointId);
		routeTravelState.active = true;
		routeTravelState.toChapterIndex = travelMeta.toChapterIndex;
		routeTravelState.pathCoords = pathCoords;
		routeTravelState.progress = 0;
		updateRouteLayers();
		updateLocationMarkersVisibility();
	}

	var startTime = null;
	function frame(timestamp) {
		if (!startTime) startTime = timestamp;
		var progress = Math.min((timestamp - startTime) / duration, 1);
		var partial = slicePathToProgress(pathCoords, progress);
		setWeiMarkerCoords(partial[partial.length - 1]);

		if (travelMeta) {
			routeTravelState.progress = progress;
			updateRouteLayers();
		}

		if (progress < 1) {
			weiMarkerAnimationId = requestAnimationFrame(frame);
		} else {
			weiMarkerAnimationId = null;
			if (!travelMeta || !travelMeta.continueSequence) {
				routeDisplayChapterIndex = selectedChapterIndex;
				clearRouteTravel();
			}
			continueAfterHuazi(
				travelMeta && travelMeta.huaziSession,
				travelMeta && travelMeta.toEvent,
				onComplete
			);
		}
	}

	weiMarkerAnimationId = requestAnimationFrame(frame);
}

function getEventsBetweenChapterEnds(prevIndex, nextIndex) {
	var fromEvent = prevIndex >= 0 ? getLastEventForChapter(chapterTimeline[prevIndex]) : null;
	var toEvent = getLastEventForChapter(chapterTimeline[nextIndex]);
	if (!toEvent) return [];

	var fromSeg = fromEvent && fromEvent.properties && fromEvent.properties.segIndex != null
		? fromEvent.properties.segIndex
		: -1;
	var toSeg = toEvent.properties && toEvent.properties.segIndex != null
		? toEvent.properties.segIndex
		: -1;

	return sortedPanelEvents.filter(function(event) {
		var seg = event.properties && event.properties.segIndex != null
			? event.properties.segIndex
			: 0;
		return seg > fromSeg && seg <= toSeg;
	});
}

function buildChapterTravelSegments(prevIndex, nextIndex) {
	var eventsChain = getEventsBetweenChapterEnds(prevIndex, nextIndex);
	if (!eventsChain.length) return [];

	var fromEvent = prevIndex >= 0 ? getLastEventForChapter(chapterTimeline[prevIndex]) : null;
	var segments = [];
	var prev = fromEvent;

	eventsChain.forEach(function(toEvent) {
		if (shouldSkipEventRoute(prev, toEvent)) {
			prev = toEvent;
			return;
		}

		var fromCoords = prev && prev.geometry && prev.geometry.coordinates
			? prev.geometry.coordinates
			: (toEvent.geometry ? toEvent.geometry.coordinates : null);
		var toCoords = toEvent.geometry && toEvent.geometry.coordinates
			? toEvent.geometry.coordinates
			: null;
		if (!fromCoords || !toCoords) {
			prev = toEvent;
			return;
		}

		var pathCoords = null;
		if (!coordsEqual(fromCoords, toCoords)) {
			pathCoords = buildTravelPath(fromCoords, toCoords, {
				fromName: prev ? prev.properties.name : '',
				toName: toEvent.properties.name,
			});
		}

		segments.push({
			fromEvent: prev,
			toEvent: toEvent,
			pathCoords: pathCoords,
			travelDressCode: getEventTravelDressCode(toEvent),
			arrivalDressCode: getEventArrivalDressCode(toEvent),
		});
		prev = toEvent;
	});

	return segments;
}

function animateWeiMarkerSequence(segments, onComplete, travelMeta) {
	cancelWeiMarkerAnimation();
	if (!segments.length) {
		if (onComplete) onComplete();
		return;
	}

	var segmentIndex = 0;

	function playNextSegment() {
		while (segmentIndex < segments.length) {
			var segment = segments[segmentIndex];
			segmentIndex += 1;

			if (!segment.pathCoords || segment.pathCoords.length < 2) {
				setWeiMarkerDressCode(segment.arrivalDressCode);
				setWeiMarkerVisible(true);
				if (segment.toEvent && segment.toEvent.geometry) {
					setWeiMarkerCoords(segment.toEvent.geometry.coordinates);
				}
				continueAfterHuazi(
					travelMeta && travelMeta.huaziSession,
					segment.toEvent,
					playNextSegment
				);
				return;
			}

			var duration = getTravelDuration(segment.pathCoords);
			var isLastSegment = segmentIndex >= segments.length;
			setWeiMarkerDressCode(segment.travelDressCode);
			animateWeiMarker(segment.pathCoords, duration, function() {
				setWeiMarkerDressCode(segment.arrivalDressCode);
				playNextSegment();
			}, Object.assign({}, travelMeta, {
				fromPointId: segment.fromEvent ? segment.fromEvent.properties.pointID : null,
				toPointId: segment.toEvent ? segment.toEvent.properties.pointID : null,
				toEvent: segment.toEvent,
				continueSequence: !isLastSegment,
			}));
			return;
		}

		routeDisplayChapterIndex = selectedChapterIndex;
		clearRouteTravel();
		if (onComplete) onComplete();
	}

	playNextSegment();
}

function updateWeiMarkerForChapter(prevIndex, nextIndex, options) {
	options = options || {};
	cancelWeiMarkerAnimation();

	var nextEvent = getLastEventForChapter(chapterTimeline[nextIndex]);
	var nextDressCode = getEventArrivalDressCode(nextEvent);

	function finish() {
		setWeiMarkerDressCode(nextDressCode);
		var huaziPromise = Promise.resolve();
		if (options.huaziSession) {
			var huaziFeature = null;
			if (options.huaziEventId != null) {
				huaziFeature = events.features.find(function(item) {
					return item.id === options.huaziEventId;
				});
			} else if (nextEvent) {
				huaziFeature = nextEvent;
			}
			if (huaziFeature) {
				huaziPromise = options.huaziSession.showForEvent(huaziFeature);
			}
		}
		huaziPromise.then(function() {
			if (options.onTravelComplete) options.onTravelComplete();
		});
	}

	if (!shouldShowWeiMarkerAtIndex(nextIndex)) {
		setWeiMarkerVisible(false);
		clearPendingRouteTravel();
		finish();
		return;
	}

	var toCoords = getChapterEndCoords(nextIndex);
	if (!toCoords) {
		clearPendingRouteTravel();
		finish();
		return;
	}

	if (options.instant) {
		setWeiMarkerDressCode(nextDressCode);
		setWeiMarkerVisible(true);
		setWeiMarkerCoords(toCoords);
		finish();
		return;
	}

	var segments = buildChapterTravelSegments(prevIndex, nextIndex);
	if (!segments.length) {
		setWeiMarkerDressCode(nextDressCode);
		setWeiMarkerVisible(true);
		setWeiMarkerCoords(toCoords);
		clearPendingRouteTravel();
		finish();
		return;
	}

	var hasMovement = segments.some(function(segment) {
		return segment.pathCoords && segment.pathCoords.length >= 2;
	});
	if (!hasMovement) {
		setWeiMarkerDressCode(nextDressCode);
		setWeiMarkerVisible(true);
		setWeiMarkerCoords(toCoords);
		clearPendingRouteTravel();
		finish();
		return;
	}

	animateWeiMarkerSequence(segments, finish, {
		toChapterIndex: nextIndex,
		huaziSession: options.huaziSession,
	});
}

function setupWeiMarkerSync() {
	if (!map || map._weiMarkerSyncReady) return;
	map._weiMarkerSyncReady = true;
	ensureWeiMarkerOverlay();
	setupHuaziPopupSync();
	map.on('move', syncWeiMarkerPosition);
	map.on('resize', syncWeiMarkerPosition);
}

function getChapterTimelineIndex(chapterNum) {
	for (var i = 0; i < chapterTimeline.length; i += 1) {
		if (getChapterNumeric(chapterTimeline[i]) === chapterNum) return i;
	}
	return -1;
}

function parseHistoricalEventsTsv(text) {
	var lines = String(text || '').trim().split('\n');
	if (lines.length < 2) return [];

	return lines.slice(1).map(function(line) {
		var cols = line.split('\t');
		return {
			name: cols[0] || '',
			time: cols[1] || '',
			summary: cols[2] || '',
			chapter: parseInt(cols[3], 10) || 0,
			tags: cols[4] || '',
		};
	}).filter(function(entry) {
		return entry.name && entry.chapter > 0;
	});
}

function getTimelineEventShift(eventIndex, totalCount) {
	if (totalCount <= 1) return 0;
	return (eventIndex - (totalCount - 1) / 2) * 5;
}

function groupBookEventsByChapter() {
	var byChapter = new Map();
	sortedPanelEvents.forEach(function(feature) {
		var chapter = feature.properties.chapter || '0';
		if (!byChapter.has(chapter)) byChapter.set(chapter, []);
		byChapter.get(chapter).push(feature);
	});
	return byChapter;
}

var TIMELINE_TOOLTIP_PADDING = 8;
var TIMELINE_TOOLTIP_GAP = 8;

function getTimelineEventTooltip(button) {
	var tooltip = button._timelineTooltip;
	if (tooltip && !tooltip.isConnected) {
		tooltip = button.querySelector('.timeline-event__tooltip');
		button._timelineTooltip = tooltip;
	}
	return tooltip || null;
}

function clearTimelineEventTooltipStyles(tooltip) {
	if (!tooltip) return;
	tooltip.classList.remove('is-positioned', 'is-visible');
	tooltip.style.left = '';
	tooltip.style.top = '';
	tooltip.style.right = '';
	tooltip.style.bottom = '';
	tooltip.style.transform = '';
	tooltip.style.maxHeight = '';
	tooltip.style.opacity = '';
	tooltip.style.visibility = '';
}

function restoreTimelineEventTooltip(tooltip, button) {
	if (!tooltip || !button) return;
	clearTimelineEventTooltipStyles(tooltip);
	if (tooltip.parentNode !== button) {
		button.appendChild(tooltip);
	}
}

function hideTimelineEventTooltip(button) {
	if (!button) return;
	var tooltip = getTimelineEventTooltip(button);
	button.classList.remove('is-tooltip-visible');
	restoreTimelineEventTooltip(tooltip, button);
}

function positionTimelineEventTooltip(button) {
	var tooltip = getTimelineEventTooltip(button);
	if (!tooltip) return;

	restoreTimelineEventTooltip(tooltip, button);
	document.body.appendChild(tooltip);
	tooltip.classList.add('is-positioned');
	tooltip.style.left = '-9999px';
	tooltip.style.top = '0';

	var isHistorical = button.classList.contains('timeline-event--historical');
	var anchor = button.querySelector('.timeline-event__mark') || button;
	var anchorRect = anchor.getBoundingClientRect();
	var viewportWidth = window.innerWidth;
	var viewportHeight = window.innerHeight;
	var pad = TIMELINE_TOOLTIP_PADDING;
	var gap = TIMELINE_TOOLTIP_GAP;
	var maxHeight = Math.min(256, Math.max(96, viewportHeight - pad * 2));

	tooltip.style.maxHeight = maxHeight + 'px';

	var tooltipRect = tooltip.getBoundingClientRect();
	var left = anchorRect.left + anchorRect.width / 2 - tooltipRect.width / 2;
	left = Math.max(pad, Math.min(left, viewportWidth - tooltipRect.width - pad));

	var top;
	if (isHistorical) {
		top = anchorRect.top - tooltipRect.height - gap;
		if (top < pad) {
			top = anchorRect.bottom + gap;
		}
	} else {
		top = anchorRect.bottom + gap;
		if (top + tooltipRect.height > viewportHeight - pad) {
			top = anchorRect.top - tooltipRect.height - gap;
		}
	}
	top = Math.max(pad, Math.min(top, viewportHeight - tooltipRect.height - pad));

	tooltip.style.left = left + 'px';
	tooltip.style.top = top + 'px';
	tooltip.style.opacity = '1';
	tooltip.style.visibility = 'visible';
	tooltip.classList.add('is-visible');
	button.classList.add('is-tooltip-visible');
}

function cleanupPortaledTimelineTooltips() {
	document.querySelectorAll('body > .timeline-event__tooltip').forEach(function(tooltip) {
		tooltip.remove();
	});
}

function setupTimelineEventTooltip(button) {
	button.addEventListener('mouseenter', function() {
		positionTimelineEventTooltip(button);
	});
	button.addEventListener('mouseleave', function() {
		hideTimelineEventTooltip(button);
	});
	button.addEventListener('focus', function() {
		positionTimelineEventTooltip(button);
	});
	button.addEventListener('blur', function() {
		hideTimelineEventTooltip(button);
	});
}

function setupTimelineTooltipContainers() {
	['timeline__historical-events', 'timeline__book-events'].forEach(function(containerId) {
		var container = document.getElementById(containerId);
		if (!container || container._timelineTooltipDelegationReady) return;
		container._timelineTooltipDelegationReady = true;

		container.addEventListener('mouseover', function(event) {
			var button = event.target.closest('.timeline-event');
			if (!button || !container.contains(button)) return;
			positionTimelineEventTooltip(button);
		});

		container.addEventListener('mouseout', function(event) {
			var button = event.target.closest('.timeline-event');
			if (!button || !container.contains(button)) return;
			var related = event.relatedTarget;
			if (related && button.contains(related)) return;
			hideTimelineEventTooltip(button);
		});
	});
}

function updateVisibleTimelineTooltips() {
	document.querySelectorAll('.timeline-event.is-tooltip-visible').forEach(function(button) {
		positionTimelineEventTooltip(button);
	});
}

function createTimelineEventButton(options) {
	var button = document.createElement('button');
	button.type = 'button';
	button.className = 'timeline-event timeline-event--' + options.kind;
	button.dataset.chapterIndex = String(options.chapterIndex);
	button.style.left = getTimelinePositionPercent(options.chapterIndex) + '%';
	button.style.setProperty('--timeline-event-shift', getTimelineEventShift(options.eventIndex, options.totalCount) + 'px');
	button.setAttribute('aria-label', options.ariaLabel);

	var mark = document.createElement('span');
	mark.className = 'timeline-event__mark';
	mark.setAttribute('aria-hidden', 'true');
	button.appendChild(mark);

	var tooltip = document.createElement('span');
	tooltip.className = 'timeline-event__tooltip';
	tooltip.setAttribute('role', 'tooltip');
	tooltip.innerHTML = options.tooltipHtml;
	button.appendChild(tooltip);
	button._timelineTooltip = tooltip;

	button.addEventListener('click', function() {
		pauseTimelineAnimation();
		var jumpOptions = { force: true };
		if (options.kind === 'book' && options.eventId != null) {
			jumpOptions.huaziEventId = options.eventId;
		}
		setSelectedChapterIndex(options.chapterIndex, jumpOptions);
	});

	setupTimelineEventTooltip(button);
	return button;
}

function parseHistoricalEventTags(tags) {
	return String(tags || '')
		.split(/[,，]/)
		.map(function(tag) {
			return tag.trim();
		})
		.filter(Boolean);
}

function buildHistoricalEventTooltipHtml(entry) {
	var html = '<strong class="timeline-event__title">' + entry.name + '</strong>';
	if (entry.time) {
		html += '<span class="timeline-event__meta">' + entry.time + '</span>';
	}
	if (entry.summary) {
		html += '<span class="timeline-event__desc">' + entry.summary + '</span>';
	}
	var tags = parseHistoricalEventTags(entry.tags);
	if (tags.length) {
		html += '<div class="timeline-event__tags">';
		tags.forEach(function(tag) {
			html += '<span class="timeline-event__tag">' + tag + '</span>';
		});
		html += '</div>';
	}
	return html;
}

function ensureSpaceAfterLeadingEmoji(text) {
	var trimmed = String(text || '').trim();
	if (!trimmed) return '';
	var match = trimmed.match(/^(\p{Extended_Pictographic}+\uFE0F?)/u);
	if (!match) return trimmed;
	var emoji = match[0];
	var rest = trimmed.slice(emoji.length);
	if (rest.charAt(0) === ' ') return trimmed;
	return emoji + ' ' + rest;
}

function splitHuaziLines(text) {
	var normalized = String(text || '').trim().replace(/[,，]+\s*$/, '');
	if (!normalized) return [];
	return normalized
		.split(/(?=\p{Extended_Pictographic})/u)
		.map(function(part) {
			return ensureSpaceAfterLeadingEmoji(part.replace(/[,，]+\s*$/, '').trim());
		})
		.filter(Boolean);
}

function splitHuaziDetail(detail) {
	return splitHuaziLines(detail);
}

function createHuaziSession() {
	var shownEventIds = new Set();
	return {
		showForEvent: function(feature) {
			if (!feature || feature.id == null || shownEventIds.has(feature.id)) {
				return Promise.resolve();
			}
			var lines = splitHuaziDetail(feature.properties.huaziDetail);
			if (!lines.length) return Promise.resolve();
			shownEventIds.add(feature.id);
			return displayHuaziPopups(feature.geometry && feature.geometry.coordinates, lines);
		},
	};
}

function continueAfterHuazi(session, feature, next) {
	var promise = session && feature ? session.showForEvent(feature) : Promise.resolve();
	return promise.then(function() {
		if (next) next();
	});
}

function getHuaziViewportTopBufferPx() {
	var markerHeight = 88;
	ensureWeiMarker();
	if (weiMarker && weiMarker.element && weiMarker.visible) {
		markerHeight = weiMarker.element.offsetHeight || markerHeight;
	}

	var stackHeight = 0;
	if (huaziPopupStack && huaziPopupStack.entries.length) {
		huaziPopupStack.entries.forEach(function(entry) {
			stackHeight += entry.el.getBoundingClientRect().height + HUAZI_POPUP_STACK_GAP_PX;
		});
	} else {
		stackHeight = HUAZI_VIEWPORT_STACK_ESTIMATE_PX;
	}

	return markerHeight + HUAZI_POPUP_MARKER_GAP_PX + stackHeight + HUAZI_VIEWPORT_EXTRA_MARGIN_PX;
}

function getMapFitPadding(distanceKm) {
	var base = distanceKm < 15
		? { top: 80, bottom: 160, left: 80, right: 80 }
		: { top: 60, bottom: 140, left: 60, right: 60 };
	var huaziTop = getHuaziViewportTopBufferPx();
	return {
		top: base.top + huaziTop,
		bottom: base.bottom,
		left: base.left,
		right: base.right,
	};
}

function getHuaziFlyToOffset() {
	return [0, Math.round(getHuaziViewportTopBufferPx() * 0.5)];
}

function scheduleEnsureHuaziPopupsInView() {
	if (!map) return;
	if (huaziViewportAdjustFrame) cancelAnimationFrame(huaziViewportAdjustFrame);
	huaziViewportAdjustFrame = requestAnimationFrame(function() {
		huaziViewportAdjustFrame = null;
		ensureHuaziPopupsInView();
	});
}

function ensureHuaziPopupsInView() {
	if (!map || !huaziPopupStack || !huaziPopupStack.entries.length) return;

	var container = map.getContainer();
	var containerRect = container.getBoundingClientRect();
	var edgePad = 16;
	var minTop = Infinity;
	var maxBottom = -Infinity;

	huaziPopupStack.entries.forEach(function(entry) {
		var rect = entry.el.getBoundingClientRect();
		minTop = Math.min(minTop, rect.top);
		maxBottom = Math.max(maxBottom, rect.bottom);
	});

	var panX = 0;
	var panY = 0;
	if (minTop < containerRect.top + edgePad) {
		panY += containerRect.top + edgePad - minTop;
	}
	if (maxBottom > containerRect.bottom - edgePad) {
		panY -= maxBottom - (containerRect.bottom - edgePad);
	}

	var stackRect = huaziPopupStack.el.getBoundingClientRect();
	if (stackRect.left < containerRect.left + edgePad) {
		panX = containerRect.left + edgePad - stackRect.left;
	} else if (stackRect.right > containerRect.right - edgePad) {
		panX = containerRect.right - edgePad - stackRect.right;
	}

	if (!panX && !panY) return;
	map.panBy([panX, panY], { duration: 280, essential: true });
}

function getHuaziAnchorScreenPoint() {
	if (!map) return null;

	if (weiMarker && weiMarker.visible && weiMarker.coords) {
		var point = map.project(weiMarker.coords);
		var markerHeight = weiMarker.element ? weiMarker.element.offsetHeight : 0;
		if (!markerHeight && weiMarker.img) markerHeight = weiMarker.img.offsetHeight;
		if (!markerHeight) markerHeight = 88;
		return {
			x: point.x,
			y: point.y - markerHeight - HUAZI_POPUP_MARKER_GAP_PX,
		};
	}

	if (huaziPopupFallbackCoords) {
		var fallbackPoint = map.project(huaziPopupFallbackCoords);
		return {
			x: fallbackPoint.x,
			y: fallbackPoint.y - 48,
		};
	}

	return null;
}

function ensureHuaziPopupLayer() {
	if (!map) return null;
	var container = map.getContainer();
	if (!huaziPopupLayer || !container.contains(huaziPopupLayer)) {
		huaziPopupLayer = container.querySelector('.huazi-popup-layer');
	}
	if (!huaziPopupLayer) {
		huaziPopupLayer = document.createElement('div');
		huaziPopupLayer.className = 'huazi-popup-layer';
		container.appendChild(huaziPopupLayer);
	}
	return huaziPopupLayer;
}

function ensureHuaziStack() {
	if (huaziPopupStack) return huaziPopupStack;

	var layer = ensureHuaziPopupLayer();
	if (!layer) return null;

	var el = document.createElement('div');
	el.className = 'huazi-popup-stack';
	layer.appendChild(el);

	huaziPopupStack = {
		el: el,
		entries: [],
	};
	return huaziPopupStack;
}

function layoutHuaziStack(stack) {
	var offsetFromBottom = 0;
	for (var index = stack.entries.length - 1; index >= 0; index -= 1) {
		var entry = stack.entries[index];
		entry.el.style.setProperty('--huazi-bottom', offsetFromBottom + 'px');
		var height = entry.el.getBoundingClientRect().height;
		offsetFromBottom += height + HUAZI_POPUP_STACK_GAP_PX;
	}
	scheduleEnsureHuaziPopupsInView();
}

function observeHuaziPopupHeight(entry, stack) {
	if (!window.ResizeObserver || entry.resizeObserver) return;
	entry.resizeObserver = new ResizeObserver(function() {
		if (!huaziPopupStack || huaziPopupStack !== stack) return;
		layoutHuaziStack(stack);
	});
	entry.resizeObserver.observe(entry.el);
}

function unobserveHuaziPopupHeight(entry) {
	if (!entry.resizeObserver) return;
	entry.resizeObserver.disconnect();
	entry.resizeObserver = null;
}

function syncHuaziPopupPositions() {
	if (!map || !huaziPopupStack || !huaziPopupStack.entries.length) return;
	var anchor = getHuaziAnchorScreenPoint();
	if (!anchor) return;
	huaziPopupStack.el.style.transform = 'translate(' + anchor.x + 'px, ' + anchor.y + 'px)';
}

function clearHuaziPopupTimers(entry) {
	if (entry.removeTimer) {
		window.clearTimeout(entry.removeTimer);
		entry.removeTimer = null;
	}
	if (entry.exitTimer) {
		window.clearTimeout(entry.exitTimer);
		entry.exitTimer = null;
	}
}

function removeHuaziStackEntry(stack, entry) {
	clearHuaziPopupTimers(entry);
	unobserveHuaziPopupHeight(entry);
	if (entry.el && entry.el.parentNode) entry.el.remove();
	stack.entries = stack.entries.filter(function(item) {
		return item !== entry;
	});
	if (stack.entries.length) {
		layoutHuaziStack(stack);
		return;
	}
	if (stack.el && stack.el.parentNode) stack.el.remove();
	huaziPopupStack = null;
}

function spawnHuaziPopup(text) {
	if (!text || !map) return;
	var stack = ensureHuaziStack();
	if (!stack) return;

	var el = document.createElement('div');
	el.className = 'huazi-popup';
	el.textContent = text;
	el.style.setProperty('--huazi-bottom', '0px');
	el.style.setProperty('--huazi-offset-y', HUAZI_POPUP_ENTER_OFFSET_PX + 'px');
	stack.el.appendChild(el);

	var entry = {
		el: el,
		removeTimer: null,
		exitTimer: null,
	};
	stack.entries.push(entry);
	observeHuaziPopupHeight(entry, stack);
	layoutHuaziStack(stack);
	syncHuaziPopupPositions();

	requestAnimationFrame(function() {
		requestAnimationFrame(function() {
			el.classList.add('is-visible');
			el.style.setProperty('--huazi-offset-y', '0px');
			layoutHuaziStack(stack);
			syncHuaziPopupPositions();
		});
	});

	entry.removeTimer = window.setTimeout(function() {
		el.classList.remove('is-visible');
		el.classList.add('is-exiting');
		el.style.setProperty('--huazi-offset-y', (-HUAZI_POPUP_EXIT_OFFSET_PX) + 'px');
		entry.exitTimer = window.setTimeout(function() {
			removeHuaziStackEntry(stack, entry);
		}, HUAZI_POPUP_EXIT_MS);
	}, HUAZI_POPUP_DURATION_MS);
}

function displayHuaziPopups(coords, lines) {
	if (!lines || !lines.length) return Promise.resolve();
	if (coords) huaziPopupFallbackCoords = coords.slice();
	return new Promise(function(resolve) {
		lines.forEach(function(line, index) {
			window.setTimeout(function() {
				spawnHuaziPopup(line);
				if (index === lines.length - 1) {
					window.setTimeout(resolve, HUAZI_POPUP_ENTER_MS);
				}
			}, index * HUAZI_POPUP_STAGGER_MS);
		});
	});
}

function setupHuaziPopupSync() {
	if (!map || map._huaziPopupSyncReady) return;
	map._huaziPopupSyncReady = true;
	ensureHuaziPopupLayer();
	map.on('move', syncHuaziPopupPositions);
	map.on('resize', syncHuaziPopupPositions);
}

function buildBookEventTooltipHtml(feature, chapterLabel) {
	var props = feature.properties || {};
	var html = '<strong class="timeline-event__title">' + (props.name || chapterLabel) + '</strong>';
	html += '<span class="timeline-event__meta">' + chapterLabel + '</span>';
	var lines = splitHuaziDetail(props.huaziDetail);
	if (lines.length) {
		html += '<ul class="timeline-event__bullets">';
		lines.forEach(function(line) {
			html += '<li>' + line + '</li>';
		});
		html += '</ul>';
	}
	return html;
}

function updateTimelineEventPositions(container) {
	if (!container) return;
	Array.prototype.forEach.call(container.querySelectorAll('.timeline-event'), function(button) {
		var index = Number(button.dataset.chapterIndex);
		if (isNaN(index)) return;
		button.style.left = getTimelinePositionPercent(index) + '%';
	});
}

function updateTimelineEventStates(container) {
	if (!container) return;
	Array.prototype.forEach.call(container.querySelectorAll('.timeline-event'), function(button) {
		var index = Number(button.dataset.chapterIndex);
		if (isNaN(index)) return;
		button.classList.toggle('is-current', index === selectedChapterIndex);
		button.classList.toggle('is-past', index <= selectedChapterIndex);
	});
}

function getTimelineThumbSizePx(wrap) {
	if (!wrap) return 18;
	var size = getComputedStyle(wrap).getPropertyValue('--timeline-thumb-size').trim();
	if (size.endsWith('rem')) {
		var rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
		return parseFloat(size) * rootSize;
	}
	if (size.endsWith('px')) return parseFloat(size);
	return parseFloat(size) || 18;
}

function getTimelinePositionPercent(index) {
	if (!chapterTimeline.length) return 0;
	if (chapterTimeline.length === 1) return 0;

	var progress = index / (chapterTimeline.length - 1);
	var slider = document.getElementById('timeline__range');
	if (!slider || !slider.clientWidth) return progress * 100;

	var trackWidth = slider.clientWidth;
	var wrap = document.getElementById('timeline__slider-wrap');
	var thumbSize = getTimelineThumbSizePx(wrap);
	if (trackWidth <= thumbSize) return progress * 100;

	var centerPx = progress * (trackWidth - thumbSize) + thumbSize / 2;
	return (centerPx / trackWidth) * 100;
}

function updateTimelineProgress() {
	var wrap = document.getElementById('timeline__slider-wrap');
	if (!wrap) return;
	wrap.style.setProperty('--timeline-progress', getTimelinePositionPercent(selectedChapterIndex) + '%');
}

function updateTimelinePositions() {
	var ticksEl = document.getElementById('timeline__ticks');
	if (ticksEl) {
		Array.prototype.forEach.call(ticksEl.children, function(tick) {
			var index = Number(tick.dataset.chapterIndex);
			if (isNaN(index)) return;
			tick.style.left = getTimelinePositionPercent(index) + '%';
		});
	}

	updateTimelineEventPositions(document.getElementById('timeline__historical-events'));
	updateTimelineEventPositions(document.getElementById('timeline__book-events'));
	updateTimelineProgress();
}

function updateTimelineTickStates() {
	var ticksEl = document.getElementById('timeline__ticks');
	if (!ticksEl) return;

	Array.prototype.forEach.call(ticksEl.children, function(tick) {
		var index = Number(tick.dataset.chapterIndex);
		if (isNaN(index)) return;
		tick.classList.toggle('is-past', index <= selectedChapterIndex);
	});
}

function renderTimelineTicks() {
	var ticksEl = document.getElementById('timeline__ticks');
	if (!ticksEl) return;

	ticksEl.innerHTML = '';
	chapterTimeline.forEach(function(entry) {
		var tick = document.createElement('div');
		tick.className = 'timeline-tick' + (entry.index <= selectedChapterIndex ? ' is-past' : '');
		tick.dataset.chapterIndex = String(entry.index);
		tick.style.left = getTimelinePositionPercent(entry.index) + '%';

		var mark = document.createElement('span');
		mark.className = 'timeline-tick__mark';
		tick.appendChild(mark);

		ticksEl.appendChild(tick);
	});
}

function renderTimelineHistoricalEvents() {
	var eventsEl = document.getElementById('timeline__historical-events');
	if (!eventsEl) return;

	cleanupPortaledTimelineTooltips();
	eventsEl.innerHTML = '';
	var byChapter = new Map();
	historicalEvents.forEach(function(entry) {
		var chapterKey = String(entry.chapter);
		if (!byChapter.has(chapterKey)) byChapter.set(chapterKey, []);
		byChapter.get(chapterKey).push(entry);
	});

	byChapter.forEach(function(entries, chapterKey) {
		var chapterIndex = getChapterTimelineIndex(parseInt(chapterKey, 10));
		if (chapterIndex < 0) return;

		entries.forEach(function(entry, eventIndex) {
			eventsEl.appendChild(createTimelineEventButton({
				kind: 'historical',
				chapterIndex: chapterIndex,
				eventIndex: eventIndex,
				totalCount: entries.length,
				ariaLabel: entry.name,
				tooltipHtml: buildHistoricalEventTooltipHtml(entry),
			}));
		});
	});
}

function renderTimelineBookEvents() {
	var eventsEl = document.getElementById('timeline__book-events');
	if (!eventsEl) return;

	cleanupPortaledTimelineTooltips();
	eventsEl.innerHTML = '';
	groupBookEventsByChapter().forEach(function(features, chapterKey) {
		var chapterIndex = getChapterTimelineIndex(parseInt(chapterKey, 10));
		if (chapterIndex < 0) return;

		var chapterLabel = getChapterLabel(chapterKey);
		features.forEach(function(feature, eventIndex) {
			var props = feature.properties || {};
			eventsEl.appendChild(createTimelineEventButton({
				kind: 'book',
				chapterIndex: chapterIndex,
				eventIndex: eventIndex,
				totalCount: features.length,
				eventId: feature.id,
				ariaLabel: (props.name || chapterLabel) + '：' + (props.huaziDetail || props.event || ''),
				tooltipHtml: buildBookEventTooltipHtml(feature, chapterLabel),
			}));
		});
	});
}

function updateTimelineUi() {
	var label = document.getElementById('timeline__label');
	if (label && chapterTimeline[selectedChapterIndex]) {
		label.textContent = chapterTimeline[selectedChapterIndex].label;
	}

	updateTimelineEventStates(document.getElementById('timeline__historical-events'));
	updateTimelineEventStates(document.getElementById('timeline__book-events'));
	updateTimelineTickStates();
	updateTimelineControls();
	updateTimelineProgress();
}

function getChapterTravel(prevIndex, nextIndex) {
	if (!shouldShowWeiMarkerAtIndex(nextIndex)) return null;

	var segments = buildChapterTravelSegments(prevIndex, nextIndex);
	if (!segments.length) return null;

	var fromEvent = prevIndex >= 0 ? getLastEventForChapter(chapterTimeline[prevIndex]) : null;
	var lastSegment = segments[segments.length - 1];
	var fromCoords = fromEvent && fromEvent.geometry ? fromEvent.geometry.coordinates : null;
	var toCoords = lastSegment.toEvent && lastSegment.toEvent.geometry
		? lastSegment.toEvent.geometry.coordinates
		: null;
	if (!fromCoords || !toCoords) return null;

	var hasMovement = segments.some(function(segment) {
		return segment.pathCoords && segment.pathCoords.length >= 2;
	});
	if (!hasMovement && coordsEqual(fromCoords, toCoords)) return null;

	var pathCoords = [];
	segments.forEach(function(segment) {
		if (segment.pathCoords && segment.pathCoords.length >= 2) {
			pathCoords = concatPathCoords(pathCoords, segment.pathCoords);
		}
	});
	if (!pathCoords.length) {
		pathCoords = [fromCoords.slice(), toCoords.slice()];
	}

	return {
		segments: segments,
		fromCoords: fromCoords,
		toCoords: toCoords,
		pathCoords: pathCoords,
	};
}

function cancelTravelCameraMove() {
	if (travelCameraMoveHandler && map) {
		map.off('moveend', travelCameraMoveHandler);
		travelCameraMoveHandler = null;
	}
	if (travelCameraMoveTimeout) {
		window.clearTimeout(travelCameraMoveTimeout);
		travelCameraMoveTimeout = null;
	}
	if (map) map.stop();
}

function flyToTravelPath(fromCoords, toCoords, options, callback, travelNames, pathCoordsOverride) {
	options = options || {};
	travelNames = travelNames || {};
	if (!map) {
		if (callback) callback();
		return;
	}

	cancelTravelCameraMove();

	var pathCoords = pathCoordsOverride || buildTravelPath(fromCoords, toCoords, {
		fromName: travelNames.fromName,
		toName: travelNames.toName,
	});
	var line = turf.lineString(pathCoords.length >= 2 ? pathCoords : [fromCoords, toCoords]);
	var bbox = turf.bbox(line);
	var distance = turf.length(line, { units: 'kilometers' });
	var duration = options.instant ? 0 : (options.duration || 1200);
	var padding = getMapFitPadding(distance);

	function finish() {
		cancelTravelCameraMove();
		if (callback) callback();
	}

	if (options.instant) {
		map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], {
			padding: padding,
			duration: 0,
			maxZoom: distance < 15 ? 14 : 10,
			essential: true,
		});
		finish();
		return;
	}

	travelCameraMoveHandler = function() {
		finish();
	};
	map.once('moveend', travelCameraMoveHandler);
	travelCameraMoveTimeout = window.setTimeout(finish, duration + 150);

	map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], {
		padding: padding,
		duration: duration,
		maxZoom: distance < 15 ? 14 : 10,
		essential: true,
	});
}

function setActiveEvent(eventId, options) {
	options = options || {};
	activeEventId = eventId;
	updateActiveLayers();

	var feature = events.features.find(function(item) {
		return item.id === eventId;
	});
	if (!feature || !map) return;

	if (options.instant) {
		map.jumpTo({
			center: feature.geometry.coordinates,
			zoom: Math.max(map.getZoom(), 5.5),
			offset: getHuaziFlyToOffset(),
		});
		scheduleEnsureHuaziPopupsInView();
		return;
	}

	map.flyTo({
		center: feature.geometry.coordinates,
		zoom: Math.max(map.getZoom(), 5.5),
		duration: options.force ? 1200 : 900,
		offset: getHuaziFlyToOffset(),
		essential: true,
	});
	map.once('moveend', scheduleEnsureHuaziPopupsInView);
}

function setSelectedChapterIndex(index, options) {
	options = options || {};
	if (!chapterTimeline.length) return;

	var nextIndex = Math.min(Math.max(index, 0), chapterTimeline.length - 1);
	var prevIndex = selectedChapterIndex;
	if (nextIndex === selectedChapterIndex && !options.force) return;

	options = Object.assign({ huaziSession: createHuaziSession() }, options);

	if (!options.instant && !shouldAnimateChapterTransition(prevIndex, nextIndex)) {
		options = Object.assign({}, options, { instant: true });
	}

	cancelTravelCameraMove();

	var travel = options.instant ? null : getChapterTravel(prevIndex, nextIndex);
	var isForwardAnimatedTravel = !!(travel && nextIndex > prevIndex);

	selectedChapterIndex = nextIndex;
	if (!isForwardAnimatedTravel) {
		routeDisplayChapterIndex = nextIndex;
	}

	var slider = document.getElementById('timeline__range');
	if (slider) slider.value = String(selectedChapterIndex);

	var entry = chapterTimeline[selectedChapterIndex];
	var lastEvent = getLastEventForChapter(entry);
	if (options.huaziEventId != null) {
		activeEventId = options.huaziEventId;
	} else if (lastEvent) {
		activeEventId = lastEvent.id;
	}

	function startWeiMarker() {
		updateWeiMarkerForChapter(prevIndex, nextIndex, {
			instant: options.instant,
			onTravelComplete: options.onTravelComplete,
			huaziSession: options.huaziSession,
			huaziEventId: options.huaziEventId,
		});
	}

	if (travel) {
		var travelFromEvent = prevIndex >= 0 ? getLastEventForChapter(chapterTimeline[prevIndex]) : null;
		var travelToEvent = getLastEventForChapter(chapterTimeline[nextIndex]);
		flyToTravelPath(travel.fromCoords, travel.toCoords, options, startWeiMarker, {
			fromName: travelFromEvent ? travelFromEvent.properties.name : '',
			toName: travelToEvent ? travelToEvent.properties.name : '',
		}, travel.pathCoords);
	} else {
		if (lastEvent) setActiveEvent(lastEvent.id, options);
		startWeiMarker();
	}

	updateRouteLayers();
	updateLocationMarkersVisibility();
	updateTimelineUi();
}

function stepTimelineChapter(delta) {
	pauseTimelineAnimation();
	setSelectedChapterIndex(selectedChapterIndex + delta);
}

function getCurrentTimelineEventIndex() {
	if (activeEventId != null) {
		for (var i = 0; i < sortedPanelEvents.length; i += 1) {
			if (sortedPanelEvents[i].id === activeEventId) return i;
		}
	}

	var entry = chapterTimeline[selectedChapterIndex];
	var lastEvent = getLastEventForChapter(entry);
	if (lastEvent) {
		for (var j = 0; j < sortedPanelEvents.length; j += 1) {
			if (sortedPanelEvents[j].id === lastEvent.id) return j;
		}
	}

	return 0;
}

function stepTimelineEvent(delta) {
	pauseTimelineAnimation();
	if (!sortedPanelEvents.length) return;

	var currentIndex = getCurrentTimelineEventIndex();
	var nextIndex = Math.min(Math.max(currentIndex + delta, 0), sortedPanelEvents.length - 1);
	if (nextIndex === currentIndex) return;

	var feature = sortedPanelEvents[nextIndex];
	var chapterIndex = getChapterTimelineIndex(parseInt(feature.properties.chapter, 10));
	if (chapterIndex < 0) return;

	setSelectedChapterIndex(chapterIndex, {
		force: true,
		huaziEventId: feature.id,
	});
}

function updateTimelineControls() {
	var prevBtn = document.getElementById('timeline__prev');
	var nextBtn = document.getElementById('timeline__next');
	var playBtn = document.getElementById('timeline__play');

	if (prevBtn) prevBtn.disabled = selectedChapterIndex <= 0;
	if (nextBtn) nextBtn.disabled = selectedChapterIndex >= chapterTimeline.length - 1;

	if (playBtn) {
		if (timelinePlaying) {
			setButtonIcon(playBtn, 'pause');
			playBtn.setAttribute('aria-label', '暂停');
		} else {
			setButtonIcon(playBtn, 'play');
			playBtn.setAttribute('aria-label', '播放');
		}
		playBtn.disabled = chapterTimeline.length <= 1;
	}
}

function pauseTimelineAnimation() {
	timelinePlaying = false;
	cancelTravelCameraMove();
	if (timelineAnimationId) {
		if (typeof timelineAnimationId === 'number') {
			window.clearTimeout(timelineAnimationId);
		} else {
			cancelAnimationFrame(timelineAnimationId);
		}
		timelineAnimationId = null;
	}
	updateTimelineControls();
}

function playTimelineAnimation() {
	if (timelinePlaying) {
		pauseTimelineAnimation();
		return;
	}

	if (selectedChapterIndex >= chapterTimeline.length - 1) {
		setSelectedChapterIndex(0, { force: true, instant: true });
	}

	timelinePlaying = true;
	updateTimelineControls();

	function advancePlayStep() {
		if (!timelinePlaying) return;

		if (selectedChapterIndex >= chapterTimeline.length - 1) {
			pauseTimelineAnimation();
			return;
		}

		setSelectedChapterIndex(selectedChapterIndex + 1, {
			onTravelComplete: function() {
				if (!timelinePlaying) return;
				timelineAnimationId = window.setTimeout(advancePlayStep, 250);
			},
		});
	}

	advancePlayStep();
}

function refreshTimeline() {
	chapterTimeline = buildChapterTimeline();

	var slider = document.getElementById('timeline__range');
	if (slider) {
		slider.min = '0';
		slider.max = String(Math.max(chapterTimeline.length - 1, 0));
		slider.value = String(Math.min(selectedChapterIndex, Math.max(chapterTimeline.length - 1, 0)));
	}

	renderTimelineTicks();
	renderTimelineHistoricalEvents();
	renderTimelineBookEvents();
	updateTimelinePositions();
	buildEventRoutes();
	updateRouteLayers();
	updateTimelineUi();
}

function setupTimeline() {
	var slider = document.getElementById('timeline__range');
	var prevBtn = document.getElementById('timeline__prev');
	var nextBtn = document.getElementById('timeline__next');
	var playBtn = document.getElementById('timeline__play');

	refreshTimeline();
	setupTimelineTooltipContainers();

	if (slider) {
		slider.addEventListener('input', function() {
			pauseTimelineAnimation();
			setSelectedChapterIndex(parseInt(slider.value, 10), { instant: true, force: true });
		});
		slider.addEventListener('change', function() {
			setSelectedChapterIndex(parseInt(slider.value, 10), { force: true });
		});
	}

	if (prevBtn) prevBtn.addEventListener('click', function() { stepTimelineChapter(-1); });
	if (nextBtn) nextBtn.addEventListener('click', function() { stepTimelineChapter(1); });
	if (playBtn) playBtn.addEventListener('click', playTimelineAnimation);

	window.addEventListener('resize', function() {
		window.clearTimeout(setupTimeline._resizeTimer);
		setupTimeline._resizeTimer = window.setTimeout(function() {
			updateTimelinePositions();
			updateVisibleTimelineTooltips();
		}, 100);
	});

	document.addEventListener('keydown', function(event) {
		if (isDataModalOpen()) return;
		if (event.target && /input|textarea|select/i.test(event.target.tagName)) return;
		if (event.target && event.target.isContentEditable) return;

		if (event.key === 'ArrowRight') {
			event.preventDefault();
			stepTimelineEvent(1);
		} else if (event.key === 'ArrowLeft') {
			event.preventDefault();
			stepTimelineEvent(-1);
		} else if (event.key === ' ') {
			event.preventDefault();
			playTimelineAnimation();
		}
	});
}

function initializeTimeline() {
	if (!chapterTimeline.length) return;
	var startIndex = getChapterTimelineIndex(WEI_START_CHAPTER);
	if (startIndex < 0) startIndex = 0;
	setSelectedChapterIndex(startIndex, { force: true, instant: true });
}

function getArcCurveOffset(distanceKm) {
	var shortOffset = Math.max(distanceKm * 0.02, 0.05);
	var longOffset = Math.min(Math.max(distanceKm * 0.12, 8), 120);
	var blendStart = 8;
	var blendEnd = 35;

	if (distanceKm <= blendStart) return shortOffset;
	if (distanceKm >= blendEnd) return longOffset;

	var t = (distanceKm - blendStart) / (blendEnd - blendStart);
	return shortOffset * (1 - t) + longOffset * t;
}

function getArcSharpness(distanceKm) {
	if (distanceKm <= 8) return 0.3;
	if (distanceKm >= 35) return 0.85;

	var t = (distanceKm - 8) / (35 - 8);
	return 0.3 + t * 0.55;
}

function coordsEqual(a, b) {
	return a[0] === b[0] && a[1] === b[1];
}

function compareCoords(a, b) {
	if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
	if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
	return 0;
}

function getLocationArcKey(from, to) {
	var a = from[0] + ',' + from[1];
	var b = to[0] + ',' + to[1];
	return a < b ? a + '|' + b : b + '|' + a;
}

function computeArcCoords(from, to) {
	var line = turf.lineString([from, to]);
	var distance = turf.length(line, { units: 'kilometers' });
	if (distance < 0.5) return null;

	var midPoint = turf.along(line, distance / 2, { units: 'kilometers' });
	var bearing = turf.bearing(turf.point(from), turf.point(to));
	var curveOffset = getArcCurveOffset(distance);
	var control = turf.destination(midPoint, curveOffset, bearing + 90, { units: 'kilometers' });
	var curved = turf.bezierSpline(
		turf.lineString([from, control.geometry.coordinates, to]),
		{ sharpness: getArcSharpness(distance), resolution: 10000 }
	);

	return curved.geometry.coordinates;
}

function buildLocationArcCoords(from, to) {
	if (coordsEqual(from, to)) return null;

	var cacheKey = getLocationArcKey(from, to);
	var cached = locationArcCache[cacheKey];

	if (!cached) {
		var canonicalFrom;
		var canonicalTo;
		if (compareCoords(from, to) <= 0) {
			canonicalFrom = from;
			canonicalTo = to;
		} else {
			canonicalFrom = to;
			canonicalTo = from;
		}

		var coords = computeArcCoords(canonicalFrom, canonicalTo);
		if (!coords) return null;

		cached = {
			canonicalFrom: canonicalFrom.slice(),
			coords: coords,
		};
		locationArcCache[cacheKey] = cached;
	}

	if (coordsEqual(from, cached.canonicalFrom)) {
		return cached.coords;
	}

	return cached.coords.slice().reverse();
}

function buildEventArcCoords(from, to) {
	return buildLocationArcCoords(from, to);
}

function buildEventRoutes() {
	locationArcCache = {};
	eventRoutes = [];

	for (var i = 1; i < sortedPanelEvents.length; i += 1) {
		var fromEvent = sortedPanelEvents[i - 1];
		var toEvent = sortedPanelEvents[i];
		var fromCoords = fromEvent.geometry && fromEvent.geometry.coordinates;
		var toCoords = toEvent.geometry && toEvent.geometry.coordinates;
		if (!fromCoords || !toCoords || coordsEqual(fromCoords, toCoords)) continue;
		if (shouldSkipEventRoute(fromEvent, toEvent)) continue;

		var pathCoords = buildTravelPath(fromCoords, toCoords, {
			fromName: fromEvent.properties.name,
			toName: toEvent.properties.name,
		});
		if (!pathCoords || pathCoords.length < 2) continue;

		var toChapter = parseInt(toEvent.properties.chapter, 10) || 0;
		eventRoutes.push({
			toSegIndex: toEvent.properties.segIndex != null ? toEvent.properties.segIndex : i,
			toChapterIndex: getChapterTimelineIndex(toChapter),
			coordinates: pathCoords,
		});
	}
}

function emptyFeatureCollection() {
	return { type: 'FeatureCollection', features: [] };
}

function getRouteDisplayCutoffSegIndex() {
	var entry = chapterTimeline[routeDisplayChapterIndex];
	var lastEvent = getLastEventForChapter(entry);
	if (!lastEvent || !lastEvent.properties) return -1;
	if (lastEvent.properties.segIndex == null) return -1;
	return lastEvent.properties.segIndex;
}

function getCompletedRoutesGeojson() {
	var cutoff = getRouteDisplayCutoffSegIndex();
	return {
		type: 'FeatureCollection',
		features: eventRoutes
			.filter(function(route) {
				return route.toSegIndex <= cutoff;
			})
			.map(function(route) {
				return {
					type: 'Feature',
					geometry: {
						type: 'LineString',
						coordinates: route.coordinates,
					},
					properties: {
						toSegIndex: route.toSegIndex,
						toChapterIndex: route.toChapterIndex,
					},
				};
			}),
	};
}

function getFutureRoutesGeojson() {
	var cutoff = getRouteDisplayCutoffSegIndex();
	return {
		type: 'FeatureCollection',
		features: eventRoutes
			.filter(function(route) {
				return route.toSegIndex > cutoff;
			})
			.map(function(route) {
				return {
					type: 'Feature',
					geometry: {
						type: 'LineString',
						coordinates: route.coordinates,
					},
					properties: {
						toSegIndex: route.toSegIndex,
						toChapterIndex: route.toChapterIndex,
					},
				};
			}),
	};
}

function getActiveRouteGeojson() {
	if (!routeTravelState.active || !routeTravelState.pathCoords || routeTravelState.progress <= 0) {
		return emptyFeatureCollection();
	}

	var partial = slicePathToProgress(routeTravelState.pathCoords, routeTravelState.progress);
	if (!partial || partial.length < 2) {
		return emptyFeatureCollection();
	}

	return {
		type: 'FeatureCollection',
		features: [{
			type: 'Feature',
			geometry: {
				type: 'LineString',
				coordinates: partial,
			},
			properties: {
				toChapterIndex: routeTravelState.toChapterIndex,
			},
		}],
	};
}

function updateRouteLayers() {
	if (!map || !map.isStyleLoaded()) return;
	if (map.getSource('routes-future')) {
		map.getSource('routes-future').setData(getFutureRoutesGeojson());
	}
	if (map.getSource('routes-completed')) {
		map.getSource('routes-completed').setData(getCompletedRoutesGeojson());
	}
	if (map.getSource('routes-active')) {
		map.getSource('routes-active').setData(getActiveRouteGeojson());
	}
}

function syncEventsWithLocations() {
	locationByPointId = {};
	locations.features.forEach(function(feature) {
		if (feature.properties.pointID == null) return;
		locationByPointId[feature.properties.pointID] = feature;
	});

	events.features.forEach(function(event) {
		var location = locationByPointId[event.properties.pointID];
		if (!location) return;
		event.properties.name = location.properties.name;
		event.geometry.coordinates = location.geometry.coordinates.slice();
	});
}

function isCriticalLocation(feature) {
	return !!(feature && feature.properties && (
		feature.properties.critical === true || feature.properties.key === true
	));
}

function getLocationByPointId(pointID) {
	return locationByPointId[pointID] || null;
}

function setTripEndpointPointIds(fromPointId, toPointId) {
	tripEndpointPointIds = new Set();
	[fromPointId, toPointId].forEach(function(pointID) {
		if (pointID != null) tripEndpointPointIds.add(pointID);
	});
}

function clearTripEndpointPointIds() {
	tripEndpointPointIds = null;
}

function getLocationDebutChapter(feature) {
	if (!feature || !feature.properties) return 1;
	var raw = feature.properties.debut;
	if (raw === '' || raw == null) return 1;
	var value = parseInt(raw, 10);
	return isNaN(value) ? 1 : value;
}

function getSelectedChapterNumber() {
	var entry = chapterTimeline[selectedChapterIndex];
	return getChapterNumeric(entry);
}

function isLocationRevealedByDebut(feature) {
	return getSelectedChapterNumber() >= getLocationDebutChapter(feature);
}

function isTripEndpointLocation(feature) {
	var pointID = feature && feature.properties && feature.properties.pointID;
	return !!(tripEndpointPointIds && pointID != null && tripEndpointPointIds.has(pointID));
}

function isLocationMarkerVisible(featureOrPointId) {
	var feature = typeof featureOrPointId === 'object'
		? featureOrPointId
		: getLocationByPointId(featureOrPointId);
	if (!feature) return false;

	if (isCriticalLocation(feature)) return true;
	if (!isLocationRevealedByDebut(feature) && !isTripEndpointLocation(feature)) return false;
	if (map && map.getZoom() > LOCATION_MARKER_ZOOM_THRESHOLD) return true;
	return isTripEndpointLocation(feature);
}

function getLocationLngLat(feature) {
	return feature && feature.geometry && feature.geometry.coordinates
		? feature.geometry.coordinates
		: null;
}

function distanceMeters(a, b) {
	var toRad = Math.PI / 180;
	var dLat = (b[1] - a[1]) * toRad;
	var dLon = (b[0] - a[0]) * toRad;
	var lat1 = a[1] * toRad;
	var lat2 = b[1] * toRad;
	var sinDLat = Math.sin(dLat / 2);
	var sinDLon = Math.sin(dLon / 2);
	var h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
	return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function markerSeparationMeters(zoom, lat) {
	var metersPerPixel = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, zoom);
	return LOCATION_MARKER_COLLISION_PX * metersPerPixel;
}

function locationMarkerPriority(feature) {
	if (isTripEndpointLocation(feature)) return 1000;
	if (!isCriticalLocation(feature)) return 100;
	var name = feature.properties && feature.properties.name;
	if (name === '神龙岛') return 900;
	if (name === '通吃岛') return 850;
	return 700;
}

function isTooCloseToShownMarkers(feature, shownFeatures, zoom) {
	var coords = getLocationLngLat(feature);
	if (!coords) return false;
	var minSep = markerSeparationMeters(zoom, coords[1]);
	for (var i = 0; i < shownFeatures.length; i++) {
		var other = getLocationLngLat(shownFeatures[i]);
		if (!other) continue;
		if (distanceMeters(coords, other) < minSep) return true;
	}
	return false;
}

function pickNonCollidingLocations(candidates, zoom) {
	var sorted = candidates.slice().sort(function(a, b) {
		return locationMarkerPriority(b) - locationMarkerPriority(a);
	});
	var shown = [];
	sorted.forEach(function(feature) {
		if (isTripEndpointLocation(feature) || !isTooCloseToShownMarkers(feature, shown, zoom)) {
			shown.push(feature);
		}
	});
	return shown;
}

function getVisibleCriticalLocations() {
	var zoom = map ? map.getZoom() : 0;
	return pickNonCollidingLocations(
		locations.features.filter(function(feature) {
			return isCriticalLocation(feature);
		}),
		zoom
	);
}

function getLocationType(feature) {
	if (!feature || !feature.properties) return DEFAULT_LOCATION_TYPE;
	return String(feature.properties.type || '').trim() || DEFAULT_LOCATION_TYPE;
}

function normalizeLocationProperties() {
	locations.features.forEach(function(feature) {
		var type = getLocationType(feature);
		feature.properties.iconId = getLocationIconId(type);
	});
}

function getLocationTypes() {
	var types = {};
	locations.features.forEach(function(feature) {
		types[getLocationType(feature)] = true;
	});
	Object.keys(LOCATION_TYPE_ASSETS).forEach(function(type) {
		types[type] = true;
	});
	types[DEFAULT_LOCATION_TYPE] = true;
	return Object.keys(types);
}

function getLocationIconId(type) {
	return 'location-' + (type || DEFAULT_LOCATION_TYPE);
}

function getLocationLabelOffsetExpression() {
	return [
		'match',
		['get', 'name'],
		'神龙岛', ['literal', [-0.2, 1]],
		'通吃岛', ['literal', [0.2, 1]],
		['literal', [0, 1.15]],
	];
}

function getLocationLabelAnchorExpression() {
	return [
		'match',
		['get', 'name'],
		'神龙岛', 'right',
		'通吃岛', 'left',
		'top',
	];
}

function getLocationIconLayout(iconSize) {
	return {
		'icon-image': ['get', 'iconId'],
		'icon-size': iconSize,
		'icon-anchor': 'center',
		'icon-allow-overlap': true,
		'icon-ignore-placement': true,
	};
}

function getLocationLabelLayout(textSize) {
	return {
		'text-field': ['get', 'name'],
		'text-size': textSize,
		'text-offset': [0, 1.15],
		'text-anchor': 'top',
		'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
		'text-allow-overlap': true,
		'text-ignore-placement': true,
		'text-optional': true,
	};
}

function getLocationLabelPaint(opacity) {
	var baseOpacity = opacity == null ? 1 : opacity;
	return {
		'text-color': '#92400e',
		'text-halo-color': '#fff',
		'text-halo-width': 2,
		'text-opacity': [
			'case',
			['<', ['zoom'], ['coalesce', ['to-number', ['get', 'labelMinZoom']], 0]],
			0,
			baseOpacity,
		],
	};
}

function getLocationAssetUrl(type) {
	var fileName = LOCATION_TYPE_ASSETS[type] || LOCATION_TYPE_ASSETS[DEFAULT_LOCATION_TYPE];
	return LOCATION_ASSET_DIR + fileName;
}

function loadLocationIconImages(callback) {
	var types = getLocationTypes().filter(function(type) {
		return LOCATION_TYPE_ASSETS[type] || type === DEFAULT_LOCATION_TYPE;
	});
	var pending = types.length;

	if (!pending) {
		callback();
		return;
	}

	types.forEach(function(type) {
		var iconId = getLocationIconId(type);
		if (map.hasImage(iconId)) {
			pending -= 1;
			if (pending === 0) callback();
			return;
		}

		map.loadImage(getLocationAssetUrl(type), function(error, image) {
			if (error) {
				console.error('Failed to load location icon for type:', type, error);
			} else if (image && !map.hasImage(iconId)) {
				map.addImage(iconId, image, { pixelRatio: LOCATION_ICON_PIXEL_RATIO });
			}
			pending -= 1;
			if (pending === 0) callback();
		});
	});
}

function getCriticalLocationsGeojson() {
	return {
		type: 'FeatureCollection',
		features: getVisibleCriticalLocations(),
	};
}

function updateActiveLayers() {
	if (!map || !map.isStyleLoaded()) return;
	updateRouteLayers();
}

function getVisibleNonCriticalLocationsGeojson() {
	var zoom = map ? map.getZoom() : 0;
	var shown = getVisibleCriticalLocations();
	var candidates = locations.features.filter(function(feature) {
		if (isCriticalLocation(feature)) return false;
		return isLocationMarkerVisible(feature);
	});

	return {
		type: 'FeatureCollection',
		features: pickNonCollidingLocations(shown.concat(candidates), zoom).filter(function(feature) {
			return !isCriticalLocation(feature);
		}),
	};
}

function updateLocationMarkersVisibility() {
	if (!map || !map.isStyleLoaded()) return;
	if (map.getSource('schools')) {
		map.getSource('schools').setData(getCriticalLocationsGeojson());
	}
	if (map.getSource('locations-non-key')) {
		map.getSource('locations-non-key').setData(getVisibleNonCriticalLocationsGeojson());
	}
}

function setupLocationMarkersVisibility() {
	if (map._locationVisibilityReady) return;
	map._locationVisibilityReady = true;
	updateLocationMarkersVisibility();
	map.on('zoom', updateLocationMarkersVisibility);
}

function refreshLocationSources() {
	if (!map || !map.isStyleLoaded()) return;
	if (map.getSource('schools')) map.getSource('schools').setData(getCriticalLocationsGeojson());
	updateLocationMarkersVisibility();
}

function filterBasemapLabels() {
	map.getStyle().layers.forEach(function(layer) {
		if (layer.type === 'symbol') {
			if (layer.id.indexOf('country-label') !== -1) {
				map.setLayoutProperty(layer.id, 'visibility', 'none');
				return;
			}
			if (layer.id === 'state-label') return;
			map.setLayoutProperty(layer.id, 'visibility', 'none');
			return;
		}
		// Hide modern admin borders so the 1650 political map reads as the background.
		if (layer.id && layer.id.indexOf('admin') === 0) {
			map.setLayoutProperty(layer.id, 'visibility', 'none');
		}
	});
}

function initMap() {
	map = new mapboxgl.Map({
		container: 'map',
		style: basemapStyle.style,
		center: basemapStyle.center,
		zoom: basemapStyle.zoom,
		pitch: basemapStyle.pitch,
		maxZoom: basemapStyle.maxZoom,
		language: basemapStyle.language,
		worldview: basemapStyle.worldview,
	});

	map.addControl(new mapboxgl.NavigationControl(), 'top-right');

	map.on('load', initMapContent);
	map.on('style.load', function() {
		if (!map._deerCauldronInitialized) return;
		initMapContent();
	});
}

var mapContentSetupPending = false;

function initMapContent() {
	if (mapContentSetupPending) return;
	mapContentSetupPending = true;
	filterBasemapLabels();
	buildEventRoutes();
	loadLocationIconImages(function() {
		addMapLayers();
		finishMapLayerSetup();
		mapContentSetupPending = false;
	});
}

function finishMapLayerSetup() {
	refreshLocationSources();
	updateRouteLayers();
	map.once('idle', function() {
		addLocationLabelLayers();
		hideDefaultIslandLabels();
		refreshLocationSources();
	});
	if (!map._deerCauldronInitialized) {
		map._deerCauldronInitialized = true;
		setupLocationTooltips();
		setupLocationMarkersVisibility();
		setupWeiMarkerSync();
		setupTimeline();
		setupDataModal();
		initializeTimeline();
		return;
	}
	updateLocationMarkersVisibility();
}

function ensureGeojsonSource(id, data) {
	if (map.getSource(id)) {
		map.getSource(id).setData(data);
		return;
	}
	map.addSource(id, { type: 'geojson', data: data });
}

function ensureLayer(layer, beforeId) {
	if (map.getLayer(layer.id)) return;
	try {
		if (beforeId) {
			map.addLayer(layer, beforeId);
			return;
		}
		map.addLayer(layer);
	} catch (error) {
		console.error('Failed to add layer:', layer.id, error);
	}
}

function addMapLayers() {
		ensureGeojsonSource('world-1650', worldBackground);
		ensureGeojsonSource('beijing-areas', beijingAreas);
		ensureGeojsonSource('routes-future', getFutureRoutesGeojson());
		ensureGeojsonSource('routes-completed', getCompletedRoutesGeojson());
		ensureGeojsonSource('routes-active', getActiveRouteGeojson());
		ensureGeojsonSource('schools', getCriticalLocationsGeojson());
		ensureGeojsonSource('locations-non-key', getVisibleNonCriticalLocationsGeojson());

		ensureLayer({
			id: 'world-1650-fill',
			type: 'fill',
			source: 'world-1650',
			paint: {
				'fill-color': '#f3e6cf',
				'fill-opacity': 0.55,
			},
		});

		ensureLayer({
			id: 'world-1650-outline',
			type: 'line',
			source: 'world-1650',
			paint: {
				'line-color': '#8b7355',
				'line-opacity': 0.7,
				'line-width': 0.8,
			},
		});

		ensureLayer({
			id: 'beijing-city-fill',
			type: 'fill',
			source: 'beijing-areas',
			filter: ['==', ['get', 'name'], '北京城'],
			paint: {
				'fill-color': '#b8a48a',
				'fill-opacity': 0.35,
			},
		});

		ensureLayer({
			id: 'beijing-city-outline',
			type: 'line',
			source: 'beijing-areas',
			filter: ['==', ['get', 'name'], '北京城'],
			paint: {
				'line-color': '#7a6548',
				'line-opacity': 0.75,
				'line-width': 1.2,
			},
		});

		ensureLayer({
			id: 'palace-fill',
			type: 'fill',
			source: 'beijing-areas',
			filter: ['==', ['get', 'name'], '皇宫'],
			paint: {
				'fill-color': '#c9a227',
				'fill-opacity': 0.45,
			},
		});

		ensureLayer({
			id: 'palace-outline',
			type: 'line',
			source: 'beijing-areas',
			filter: ['==', ['get', 'name'], '皇宫'],
			paint: {
				'line-color': '#8a6b1a',
				'line-opacity': 0.85,
				'line-width': 1.4,
			},
		});

		ensureLayer({
			id: 'world-1650-labels',
			type: 'symbol',
			source: 'world-1650',
			filter: ['!=', ['coalesce', ['get', 'ABBREVN'], ['get', 'NAME'], ''], ''],
			minzoom: 2,
			layout: {
				'text-field': [
					'coalesce',
					['get', 'ABBREVN'],
					['get', 'NAME'],
				],
				'text-size': [
					'interpolate', ['linear'], ['zoom'],
					2, 9,
					5, 11,
					8, 13,
				],
				'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
				'text-max-width': 8,
				'text-padding': 4,
				'text-allow-overlap': false,
				'text-ignore-placement': false,
				'symbol-placement': 'point',
			},
			paint: {
				'text-color': '#6b5740',
				'text-opacity': 0.45,
				'text-halo-color': '#f7efe0',
				'text-halo-width': 1.2,
			},
		});

		ensureLayer({
			id: 'routes-future',
			type: 'line',
			source: 'routes-future',
			layout: {
				'line-cap': 'round',
				'line-join': 'round',
			},
			paint: {
				'line-color': '#a8a29e',
				'line-opacity': 0.35,
				'line-width': 1.5,
			},
		});

		ensureLayer({
			id: 'routes-completed',
			type: 'line',
			source: 'routes-completed',
			layout: {
				'line-cap': 'round',
				'line-join': 'round',
			},
			paint: {
				'line-color': '#b45309',
				'line-opacity': 0.75,
				'line-width': 2.5,
			},
		});

		ensureLayer({
			id: 'routes-active',
			type: 'line',
			source: 'routes-active',
			layout: {
				'line-cap': 'round',
				'line-join': 'round',
			},
			paint: {
				'line-color': '#c2410c',
				'line-opacity': 0.9,
				'line-width': 2.5,
			},
		});

		ensureLayer({
			id: 'locations-non-key',
			type: 'symbol',
			source: 'locations-non-key',
			layout: Object.assign(getLocationIconLayout(0.6), getLocationLabelLayout(12)),
			paint: {
				'icon-opacity': 0.92,
				'text-color': '#92400e',
				'text-halo-color': '#fff',
				'text-halo-width': 2,
				'text-opacity': 0.92,
			},
		});

		ensureLayer({
			id: 'locations-key',
			type: 'symbol',
			source: 'schools',
			layout: Object.assign(getLocationIconLayout(0.69), getLocationLabelLayout(14)),
			paint: {
				'icon-opacity': 1,
				'text-color': '#92400e',
				'text-halo-color': '#fff',
				'text-halo-width': 2,
				'text-opacity': 1,
			},
		});
}

function addLocationLabelLayers() {
		// Island labels need custom left/right placement on top of the default labels.
		ensureLayer({
			id: 'locations-key-island-labels',
			type: 'symbol',
			source: 'schools',
			filter: ['in', ['get', 'name'], ['literal', ISLAND_LOCATION_NAMES]],
			layout: {
				'text-field': ['get', 'name'],
				'text-size': 14,
				'text-offset': getLocationLabelOffsetExpression(),
				'text-anchor': getLocationLabelAnchorExpression(),
				'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
				'text-allow-overlap': true,
				'text-ignore-placement': true,
				'text-optional': true,
			},
			paint: getLocationLabelPaint(1),
		});
}

function hideDefaultIslandLabels() {
	if (!map.getLayer('locations-key')) return;
	map.setPaintProperty('locations-key', 'text-opacity', [
		'case',
		['in', ['get', 'name'], ['literal', ISLAND_LOCATION_NAMES]],
		0,
		1,
	]);
}

function buildLocationTooltipHtml(props) {
	var html = '<div class="event-tooltip__title">' + props.name + '</div>';
	if (props.description) {
		html += '<div>' + props.description + '</div>';
	}
	return html;
}

function setupLocationTooltips() {
	if (map._locationTooltipsReady) return;
	map._locationTooltipsReady = true;
	var popup = new mapboxgl.Popup({
		closeButton: false,
		closeOnClick: false,
		maxWidth: '280px',
		offset: 12,
		className: 'event-tooltip',
	});

	['locations-non-key', 'locations-key', 'locations-key-island-labels'].forEach(function(layerId) {
		map.on('mouseenter', layerId, function() {
			map.getCanvas().style.cursor = 'pointer';
		});

		map.on('mousemove', layerId, function(e) {
			if (!e.features || !e.features.length) return;
			popup
				.setLngLat(e.lngLat)
				.setHTML(buildLocationTooltipHtml(e.features[0].properties))
				.addTo(map);
		});

		map.on('mouseleave', layerId, function() {
			map.getCanvas().style.cursor = '';
			popup.remove();
		});
	});
}

var EVENT_PROPERTY_ORDER = [
	'chapter',
	'name',
	'event',
	'huaziDetail',
	'title',
	'notes',
	'dress code',
	'dress code - end',
	'segID',
	'segIndex',
	'pointID',
];
var LOCATION_PROPERTY_ORDER = [
	'pointID',
	'name',
	'mapName',
	'key',
	'critical',
	'type',
	'labelAnchor',
	'labelOffsetX',
	'labelOffsetY',
	'labelMinZoom',
	'debut',
	'description',
	'notes',
];
var HISTORICAL_PROPERTY_ORDER = [
	'name',
	'time',
	'summary',
	'chapter',
	'tags',
];
var PROPERTY_LABELS = {
	chapter: '章回',
	name: '地点',
	event: '事件',
	huaziDetail: '花字-详细',
	title: '头衔',
	notes: '地点备注',
	'dress code': 'dress code',
	'dress code - end': 'dress code - end',
	segID: 'segID',
	segIndex: 'segIndex',
	pointID: 'pointID',
	mapName: '地图地点',
	key: 'Key',
	critical: 'Critical',
	type: 'type',
	labelAnchor: 'labelAnchor',
	labelOffsetX: 'labelOffsetX',
	labelOffsetY: 'labelOffsetY',
	labelMinZoom: 'labelMinZoom',
	debut: 'debut',
	description: '地点解释',
	longitude: '经度',
	latitude: '纬度',
	id: 'id',
	eventCount: '事件数',
};
var HISTORICAL_PROPERTY_LABELS = {
	name: '名称',
	time: '时间',
	summary: '一句话介绍',
	chapter: '回目',
	tags: 'tags',
};
var BOOLEAN_PROPERTY_KEYS = {
	key: true,
	critical: true,
};
var INTEGER_PROPERTY_KEYS = {
	pointID: true,
	segIndex: true,
	chapter: true,
};

var eventsTableColumns = [];
var locationsTableColumns = [];
var historicalTableColumns = [];

function appendTableCell(row, text, options) {
	options = options || {};
	var td = document.createElement('td');
	td.textContent = text != null ? String(text) : '';
	if (options.className) td.className = options.className;
	if (options.editable) {
		td.contentEditable = 'true';
		td.classList.add('data-table__cell--editable');
	} else {
		td.classList.add('data-table__cell--readonly');
	}
	row.appendChild(td);
	return td;
}

function collectPropertyKeys(features, preferredOrder) {
	var seen = {};
	var keys = [];

	preferredOrder.forEach(function(key) {
		seen[key] = true;
	});

	features.forEach(function(feature) {
		var props = feature.properties || {};
		Object.keys(props).forEach(function(key) {
			if (seen[key]) return;
			seen[key] = true;
			keys.push(key);
		});
	});

	return preferredOrder.filter(function(key) {
		return features.some(function(feature) {
			return feature.properties && Object.prototype.hasOwnProperty.call(feature.properties, key);
		});
	}).concat(keys);
}

function insertColumnsAfter(columns, afterKey, extraColumns) {
	var index = -1;
	for (var i = 0; i < columns.length; i += 1) {
		if (columns[i].kind === 'property' && columns[i].key === afterKey) {
			index = i;
			break;
		}
	}
	if (index === -1) return columns.concat(extraColumns);
	return columns.slice(0, index + 1).concat(extraColumns, columns.slice(index + 1));
}

function buildEventsTableColumns() {
	var columns = collectPropertyKeys(events.features, EVENT_PROPERTY_ORDER).map(function(key) {
		return { kind: 'property', key: key };
	});
	columns = insertColumnsAfter(columns, 'pointID', [
		{ kind: 'longitude' },
		{ kind: 'latitude' },
	]);
	columns.push({ kind: 'id' });
	return columns;
}

function buildLocationsTableColumns() {
	var columns = collectPropertyKeys(locations.features, LOCATION_PROPERTY_ORDER).map(function(key) {
		return { kind: 'property', key: key };
	});
	columns = insertColumnsAfter(columns, 'mapName', [
		{ kind: 'longitude' },
		{ kind: 'latitude' },
	]);
	columns.push({ kind: 'eventCount' });
	return columns;
}

function buildHistoricalTableColumns() {
	return HISTORICAL_PROPERTY_ORDER.map(function(key) {
		return { kind: 'property', key: key };
	});
}

function getColumnLabel(column) {
	if (column.kind === 'property' && HISTORICAL_PROPERTY_LABELS[column.key]) {
		return HISTORICAL_PROPERTY_LABELS[column.key];
	}
	if (column.kind === 'property') {
		return PROPERTY_LABELS[column.key] || column.key;
	}
	return PROPERTY_LABELS[column.kind] || column.kind;
}

function renderTableHead(headId, columns) {
	var head = document.getElementById(headId);
	if (!head) return;
	head.innerHTML = '';
	columns.forEach(function(column) {
		var th = document.createElement('th');
		th.scope = 'col';
		th.textContent = getColumnLabel(column);
		var className = getColumnClassName(column);
		if (className) th.className = className;
		head.appendChild(th);
	});
}

function formatPropertyForTable(key, value) {
	if (BOOLEAN_PROPERTY_KEYS[key]) {
		return value === true ? 'TRUE' : '';
	}
	if (value == null) return '';
	if (typeof value === 'object') return JSON.stringify(value);
	return String(value);
}

function getEventCountByPointId() {
	var countByPointId = {};
	events.features.forEach(function(feature) {
		var pointID = feature.properties.pointID;
		if (pointID == null) return;
		countByPointId[pointID] = (countByPointId[pointID] || 0) + 1;
	});
	return countByPointId;
}

function getColumnCellValue(column, feature, extras) {
	extras = extras || {};
	var coords = feature.geometry && feature.geometry.coordinates ? feature.geometry.coordinates : [];
	var props = feature.properties || {};

	if (column.kind === 'property') {
		return formatPropertyForTable(column.key, props[column.key]);
	}
	if (column.kind === 'longitude') {
		return coords[0] != null ? coords[0] : '';
	}
	if (column.kind === 'latitude') {
		return coords[1] != null ? coords[1] : '';
	}
	if (column.kind === 'id') {
		return feature.id != null ? feature.id : '';
	}
	if (column.kind === 'eventCount') {
		var pointID = props.pointID;
		if (pointID == null) return '';
		return extras.eventCountByPointId[pointID] || 0;
	}
	return '';
}

function isColumnEditable(column) {
	return column.kind === 'property' || column.kind === 'longitude' || column.kind === 'latitude';
}

var WIDE_TABLE_PROPERTY_KEYS = {
	event: true,
	huaziDetail: true,
	summary: true,
};

function getColumnClassName(column) {
	if (column.kind === 'longitude' || column.kind === 'latitude') return 'data-table__coordinates';
	if (column.kind === 'id') return 'data-table__id';
	if (column.kind === 'property' && WIDE_TABLE_PROPERTY_KEYS[column.key]) {
		return 'data-table__wide';
	}
	return '';
}

function buildFeatureTableRow(feature, columns, options) {
	options = options || {};
	var row = document.createElement('tr');
	if (options.datasetKey) {
		row.dataset[options.datasetKey] = feature.id != null ? String(feature.id) : '';
	}

	columns.forEach(function(column) {
		appendTableCell(row, getColumnCellValue(column, feature, options.extras), {
			editable: isColumnEditable(column),
			className: getColumnClassName(column),
		});
	});

	return row;
}

function buildHistoricalTableRow(entry, columns) {
	var row = document.createElement('tr');
	columns.forEach(function(column) {
		var value = entry[column.key];
		if (column.key === 'chapter' && value != null) value = String(value);
		appendTableCell(row, value, {
			editable: true,
			className: getColumnClassName(column),
		});
	});
	return row;
}

function populateEventsTable() {
	var tbody = document.getElementById('events-table__body');
	if (!tbody) return;

	eventsTableColumns = buildEventsTableColumns();
	renderTableHead('events-table__head', eventsTableColumns);
	tbody.innerHTML = '';

	events.features.slice().sort(function(a, b) {
		return eventSortKey(a) - eventSortKey(b);
	}).forEach(function(feature) {
		tbody.appendChild(buildFeatureTableRow(feature, eventsTableColumns, {
			datasetKey: 'eventId',
		}));
	});
}

function populateLocationsTable() {
	var tbody = document.getElementById('locations-table__body');
	if (!tbody) return;

	locationsTableColumns = buildLocationsTableColumns();
	renderTableHead('locations-table__head', locationsTableColumns);
	tbody.innerHTML = '';

	var eventCountByPointId = getEventCountByPointId();
	locations.features.slice().sort(function(a, b) {
		return (a.properties.pointID || 0) - (b.properties.pointID || 0);
	}).forEach(function(feature) {
		tbody.appendChild(buildFeatureTableRow(feature, locationsTableColumns, {
			datasetKey: 'locationId',
			extras: { eventCountByPointId: eventCountByPointId },
		}));
	});
}

function populateHistoricalTable() {
	var tbody = document.getElementById('historical-table__body');
	if (!tbody) return;

	historicalTableColumns = buildHistoricalTableColumns();
	renderTableHead('historical-table__head', historicalTableColumns);
	tbody.innerHTML = '';

	historicalEvents.slice().sort(function(a, b) {
		return (a.chapter || 0) - (b.chapter || 0);
	}).forEach(function(entry) {
		tbody.appendChild(buildHistoricalTableRow(entry, historicalTableColumns));
	});
}

function syncDebuggingTables() {
	populateEventsTable();
	populateLocationsTable();
	populateHistoricalTable();
}

function parseKeyCell(text) {
	var value = String(text || '').trim().toLowerCase();
	return value === 'true' || value === '1' || value === 'yes';
}

function parsePropertyCell(key, text) {
	var value = String(text == null ? '' : text).trim();
	if (BOOLEAN_PROPERTY_KEYS[key]) {
		return parseKeyCell(value);
	}
	if (INTEGER_PROPERTY_KEYS[key]) {
		if (value === '') return null;
		var parsed = parseInt(value, 10);
		return isNaN(parsed) ? value : parsed;
	}
	return value;
}

function findColumnIndex(columns, matcher) {
	for (var i = 0; i < columns.length; i += 1) {
		if (matcher(columns[i])) return i;
	}
	return -1;
}

function readCellText(cells, index) {
	if (index < 0 || !cells[index]) return '';
	return cells[index].textContent.trim();
}

function collectFeaturePropertiesFromRow(cells, columns) {
	var properties = {};

	columns.forEach(function(column, index) {
		if (column.kind !== 'property') return;
		var parsed = parsePropertyCell(column.key, readCellText(cells, index));
		if (BOOLEAN_PROPERTY_KEYS[column.key]) {
			if (parsed) properties[column.key] = true;
			return;
		}
		if (INTEGER_PROPERTY_KEYS[column.key] && parsed == null) return;
		properties[column.key] = parsed;
	});

	return properties;
}

function collectPointCoordinatesFromRow(cells, columns) {
	var lonIndex = findColumnIndex(columns, function(column) { return column.kind === 'longitude'; });
	var latIndex = findColumnIndex(columns, function(column) { return column.kind === 'latitude'; });
	return [
		parseFloat(readCellText(cells, lonIndex)),
		parseFloat(readCellText(cells, latIndex)),
	];
}

function collectEventsGeojsonFromTable() {
	var rows = document.querySelectorAll('#events-table__body tr');
	var columns = eventsTableColumns.length ? eventsTableColumns : buildEventsTableColumns();
	var idIndex = findColumnIndex(columns, function(column) { return column.kind === 'id'; });
	var features = [];

	Array.prototype.forEach.call(rows, function(row) {
		var cells = row.cells;
		var properties = collectFeaturePropertiesFromRow(cells, columns);

		if (properties.segIndex == null && properties.segID) {
			var derivedSegIndex = parseInt(String(properties.segID).replace('seg', ''), 10);
			if (!isNaN(derivedSegIndex)) properties.segIndex = derivedSegIndex;
		}

		var feature = {
			type: 'Feature',
			id: readCellText(cells, idIndex) || row.dataset.eventId || '',
			properties: properties,
			geometry: {
				type: 'Point',
				coordinates: collectPointCoordinatesFromRow(cells, columns),
			},
		};

		features.push(feature);
	});

	return {
		type: 'FeatureCollection',
		features: features,
	};
}

function collectLocationsGeojsonFromTable() {
	var rows = document.querySelectorAll('#locations-table__body tr');
	var columns = locationsTableColumns.length ? locationsTableColumns : buildLocationsTableColumns();
	var features = [];

	Array.prototype.forEach.call(rows, function(row) {
		var cells = row.cells;
		var properties = collectFeaturePropertiesFromRow(cells, columns);

		var feature = {
			type: 'Feature',
			properties: properties,
			geometry: {
				type: 'Point',
				coordinates: collectPointCoordinatesFromRow(cells, columns),
			},
		};

		if (row.dataset.locationId) feature.id = row.dataset.locationId;
		features.push(feature);
	});

	return {
		type: 'FeatureCollection',
		features: features.sort(function(a, b) {
			return (a.properties.pointID || 0) - (b.properties.pointID || 0);
		}),
	};
}

function collectHistoricalEventsFromTable() {
	var rows = document.querySelectorAll('#historical-table__body tr');
	var columns = historicalTableColumns.length ? historicalTableColumns : buildHistoricalTableColumns();
	var entries = [];

	Array.prototype.forEach.call(rows, function(row) {
		var properties = collectFeaturePropertiesFromRow(row.cells, columns);
		var entry = {
			name: properties.name || '',
			time: properties.time || '',
			summary: properties.summary || '',
			chapter: parseInt(properties.chapter, 10) || 0,
			tags: properties.tags || '',
		};
		if (entry.name && entry.chapter > 0) entries.push(entry);
	});

	return entries;
}

function serializeHistoricalEventsTsv(entries) {
	var lines = ['名称\t时间\t一句话介绍\t回目\ttags'];
	entries.forEach(function(entry) {
		lines.push([
			entry.name || '',
			entry.time || '',
			entry.summary || '',
			String(entry.chapter || ''),
			entry.tags || '',
		].join('\t'));
	});
	return lines.join('\n') + '\n';
}

function copyGeojsonToClipboard(data, button) {
	var text = JSON.stringify(data, null, 2) + '\n';
	var label = button ? button.textContent : '';

	function showCopied() {
		if (!button) return;
		button.textContent = '已复制';
		window.setTimeout(function() {
			button.textContent = label;
		}, 1500);
	}

	if (navigator.clipboard && navigator.clipboard.writeText) {
		return navigator.clipboard.writeText(text).then(showCopied).catch(function(error) {
			console.error(error);
		});
	}

	var textarea = document.createElement('textarea');
	textarea.value = text;
	textarea.setAttribute('readonly', '');
	textarea.style.position = 'fixed';
	textarea.style.left = '-9999px';
	document.body.appendChild(textarea);
	textarea.select();
	try {
		document.execCommand('copy');
		showCopied();
	} catch (error) {
		console.error(error);
	}
	document.body.removeChild(textarea);
}

function applyTableEdits() {
	events = collectEventsGeojsonFromTable();
	locations = collectLocationsGeojsonFromTable();
	historicalEvents = collectHistoricalEventsFromTable();
	normalizeLocationProperties();
	normalizeEventsData();
	syncEventsWithLocations();
	buildEventRoutes();

	sortedPanelEvents = events.features.slice().sort(function(a, b) {
		return eventSortKey(a) - eventSortKey(b);
	});

	refreshLocationSources();
	updateActiveLayers();
	refreshTimeline();

	var entry = chapterTimeline[selectedChapterIndex];
	var lastEvent = getLastEventForChapter(entry);
	if (lastEvent) activeEventId = lastEvent.id;
	updateWeiMarkerForChapter(selectedChapterIndex, selectedChapterIndex, { instant: true });
}

function exportEventsGeojson() {
	var button = document.getElementById('events-export-btn');
	copyGeojsonToClipboard(collectEventsGeojsonFromTable(), button);
}

function exportLocationsGeojson() {
	var button = document.getElementById('locations-export-btn');
	copyGeojsonToClipboard(collectLocationsGeojsonFromTable(), button);
}

function exportHistoricalEventsTsv() {
	var button = document.getElementById('historical-export-btn');
	var text = serializeHistoricalEventsTsv(collectHistoricalEventsFromTable());
	var label = button ? button.textContent : '';

	function showCopied() {
		if (!button) return;
		button.textContent = '已复制';
		window.setTimeout(function() {
			button.textContent = label;
		}, 1500);
	}

	if (navigator.clipboard && navigator.clipboard.writeText) {
		navigator.clipboard.writeText(text).then(showCopied).catch(function(error) {
			console.error(error);
		});
		return;
	}

	var textarea = document.createElement('textarea');
	textarea.value = text;
	textarea.setAttribute('readonly', '');
	textarea.style.position = 'fixed';
	textarea.style.left = '-9999px';
	document.body.appendChild(textarea);
	textarea.select();
	try {
		document.execCommand('copy');
		showCopied();
	} catch (error) {
		console.error(error);
	}
	document.body.removeChild(textarea);
}

function isDataModalOpen() {
	var modal = document.getElementById('data-modal');
	return !!(modal && modal.classList.contains('is-open'));
}

function shouldIgnoreDataModalShortcut(event) {
	var target = event.target;
	if (!target) return false;
	var tag = target.tagName;
	if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return true;
	if (target.isContentEditable && !isDataModalOpen()) return true;
	return false;
}

function setDataModalTab(tabName) {
	var tabs = [
		{ name: 'events', tabId: 'data-modal__tab-events', panelId: 'data-modal__panel-events' },
		{ name: 'locations', tabId: 'data-modal__tab-locations', panelId: 'data-modal__panel-locations' },
		{ name: 'historical', tabId: 'data-modal__tab-historical', panelId: 'data-modal__panel-historical' },
	];

	tabs.forEach(function(item) {
		var tab = document.getElementById(item.tabId);
		var panel = document.getElementById(item.panelId);
		if (!tab || !panel) return;

		var isActive = tabName === item.name;
		tab.classList.toggle('is-active', isActive);
		tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
		panel.classList.toggle('is-active', isActive);
		panel.hidden = !isActive;
	});
}

function openDataModal() {
	var modal = document.getElementById('data-modal');
	if (!modal) return;

	syncDebuggingTables();
	setDataModalTab('events');
	modal.classList.add('is-open');
	modal.setAttribute('aria-hidden', 'false');
}

function closeDataModal() {
	var modal = document.getElementById('data-modal');
	if (!modal || !modal.classList.contains('is-open')) return;

	applyTableEdits();
	modal.classList.remove('is-open');
	modal.setAttribute('aria-hidden', 'true');
}

function toggleDataModal() {
	if (isDataModalOpen()) {
		closeDataModal();
	} else {
		openDataModal();
	}
}

function setupDataModal() {
	var closeBtn = document.getElementById('data-modal__close');
	var openBtn = document.getElementById('data-modal__open');
	var eventsTab = document.getElementById('data-modal__tab-events');
	var locationsTab = document.getElementById('data-modal__tab-locations');
	var historicalTab = document.getElementById('data-modal__tab-historical');
	var eventsExportBtn = document.getElementById('events-export-btn');
	var locationsExportBtn = document.getElementById('locations-export-btn');
	var historicalExportBtn = document.getElementById('historical-export-btn');

	if (closeBtn) closeBtn.addEventListener('click', closeDataModal);
	if (openBtn) openBtn.addEventListener('click', openDataModal);
	if (eventsTab) eventsTab.addEventListener('click', function() { setDataModalTab('events'); });
	if (locationsTab) locationsTab.addEventListener('click', function() { setDataModalTab('locations'); });
	if (historicalTab) historicalTab.addEventListener('click', function() { setDataModalTab('historical'); });
	if (eventsExportBtn) eventsExportBtn.addEventListener('click', exportEventsGeojson);
	if (locationsExportBtn) locationsExportBtn.addEventListener('click', exportLocationsGeojson);
	if (historicalExportBtn) historicalExportBtn.addEventListener('click', exportHistoricalEventsTsv);

	document.addEventListener('keydown', function(event) {
		if (event.key === 'Escape' && isDataModalOpen()) {
			event.preventDefault();
			closeDataModal();
			return;
		}

		if (event.key !== 'x' && event.key !== 'X') return;
		if (shouldIgnoreDataModalShortcut(event)) return;

		event.preventDefault();
		toggleDataModal();
	});
}

Promise.all([
	fetch('./events.geojson').then(function(response) {
		if (!response.ok) throw new Error('Failed to load events.geojson');
		return response.json();
	}),
	fetch('./locations.geojson').then(function(response) {
		if (!response.ok) throw new Error('Failed to load locations.geojson');
		return response.json();
	}),
	fetch('./world_1650.geojson').then(function(response) {
		if (!response.ok) throw new Error('Failed to load world_1650.geojson');
		return response.json();
	}),
	fetch('./beijing-areas.geojson').then(function(response) {
		if (!response.ok) throw new Error('Failed to load beijing-areas.geojson');
		return response.json();
	}),
	fetch('./references/historical-events.tsv').then(function(response) {
		if (!response.ok) throw new Error('Failed to load historical-events.tsv');
		return response.text();
	}),
]).then(function(results) {
	events = results[0];
	locations = results[1];
	worldBackground = results[2];
	beijingAreas = results[3];
	historicalEvents = parseHistoricalEventsTsv(results[4]);
	normalizeLocationProperties();
	normalizeEventsData();
	syncEventsWithLocations();
	initMap();
}).catch(function(error) {
	console.error(error);
});
