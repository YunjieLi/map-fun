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
var sortedPanelEvents = [];
var chapterTimeline = [];
var chapterRoutes = [];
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

var locationByPointId = {};
var tripEndpointPointIds = null;
var LOCATION_MARKER_ZOOM_THRESHOLD = 6;
var basemapStyle = {
	style: 'mapbox://styles/mapbox/light-v11',
	center: [112, 38],
	zoom: 3.2,
	pitch: 0,
	maxZoom: 12,
	language: 'zh-Hans',
	worldview: 'CN',
};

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

function buildTravelPath(from, to) {
	var arcCoords = buildLocationArcCoords(from, to);
	if (!arcCoords || arcCoords.length < 2) return [from.slice(), to.slice()];
	return arcCoords;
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
			routeDisplayChapterIndex = selectedChapterIndex;
			clearRouteTravel();
			if (onComplete) onComplete();
		}
	}

	weiMarkerAnimationId = requestAnimationFrame(frame);
}

function updateWeiMarkerForChapter(prevIndex, nextIndex, options) {
	options = options || {};
	cancelWeiMarkerAnimation();

	var nextDressCode = getEventDressCode(getLastEventForChapter(chapterTimeline[nextIndex]));

	function finish() {
		setWeiMarkerDressCode(nextDressCode);
		if (options.onTravelComplete) options.onTravelComplete();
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

	var fromCoords = null;
	if (prevIndex >= 0) {
		fromCoords = getChapterEndCoords(prevIndex);
	}
	if (!fromCoords) {
		fromCoords = toCoords.slice();
	}

	if (fromCoords[0] === toCoords[0] && fromCoords[1] === toCoords[1]) {
		setWeiMarkerDressCode(nextDressCode);
		setWeiMarkerVisible(true);
		setWeiMarkerCoords(toCoords);
		clearPendingRouteTravel();
		finish();
		return;
	}

	var pathCoords = buildTravelPath(fromCoords, toCoords);
	animateWeiMarker(pathCoords, getTravelDuration(pathCoords), finish, {
		toChapterIndex: nextIndex,
		fromPointId: getChapterEndPointId(prevIndex),
		toPointId: getChapterEndPointId(nextIndex),
	});
}

function setupWeiMarkerSync() {
	if (!map || map._weiMarkerSyncReady) return;
	map._weiMarkerSyncReady = true;
	ensureWeiMarkerOverlay();
	map.on('move', syncWeiMarkerPosition);
	map.on('resize', syncWeiMarkerPosition);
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

	var eventsEl = document.getElementById('timeline__events');
	if (eventsEl) {
		Array.prototype.forEach.call(eventsEl.querySelectorAll('.timeline-event'), function(button) {
			var index = Number(button.dataset.chapterIndex);
			if (isNaN(index)) return;
			button.style.left = getTimelinePositionPercent(index) + '%';
		});
	}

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

function buildChapterTooltipHtml(entry) {
	var html = '<strong class="timeline-event__year">' + entry.label + '</strong>';
	entry.features.forEach(function(feature) {
		html += '<div class="timeline-chapter-event">';
		html += '<span class="timeline-event__name">' + feature.properties.name + '</span>';
		html += '<span class="timeline-event__desc">' + feature.properties.event + '</span>';
		html += '</div>';
	});
	return html;
}

function renderTimelineChapters() {
	var eventsEl = document.getElementById('timeline__events');
	if (!eventsEl) return;

	eventsEl.innerHTML = '';
	chapterTimeline.forEach(function(entry) {
		var button = document.createElement('button');
		button.type = 'button';
		button.className = 'timeline-event';
		button.dataset.chapterIndex = String(entry.index);
		button.style.left = getTimelinePositionPercent(entry.index) + '%';
		button.setAttribute('aria-label', entry.label);

		var mark = document.createElement('span');
		mark.className = 'timeline-event__mark';
		mark.setAttribute('aria-hidden', 'true');
		button.appendChild(mark);

		var tooltip = document.createElement('span');
		tooltip.className = 'timeline-event__tooltip';
		tooltip.setAttribute('role', 'tooltip');
		tooltip.innerHTML = buildChapterTooltipHtml(entry);
		button.appendChild(tooltip);

		button.addEventListener('click', function() {
			pauseTimelineAnimation();
			setSelectedChapterIndex(entry.index, { force: true });
		});

		eventsEl.appendChild(button);
	});
}

function updateTimelineUi() {
	var label = document.getElementById('timeline__label');
	if (label && chapterTimeline[selectedChapterIndex]) {
		label.textContent = chapterTimeline[selectedChapterIndex].label;
	}

	var eventsEl = document.getElementById('timeline__events');
	if (eventsEl) {
		Array.prototype.forEach.call(eventsEl.querySelectorAll('.timeline-event'), function(button) {
			var index = Number(button.dataset.chapterIndex);
			button.classList.toggle('is-current', index === selectedChapterIndex);
		});
	}

	updateTimelineTickStates();
	updateTimelineControls();
	updateTimelineProgress();
}

function getChapterTravel(prevIndex, nextIndex) {
	if (!shouldShowWeiMarkerAtIndex(nextIndex)) return null;

	var fromCoords = prevIndex >= 0 ? getChapterEndCoords(prevIndex) : null;
	var toCoords = getChapterEndCoords(nextIndex);
	if (!fromCoords || !toCoords || coordsEqual(fromCoords, toCoords)) return null;

	return {
		fromCoords: fromCoords,
		toCoords: toCoords,
		pathCoords: buildTravelPath(fromCoords, toCoords),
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

function flyToTravelPath(fromCoords, toCoords, options, callback) {
	options = options || {};
	if (!map) {
		if (callback) callback();
		return;
	}

	cancelTravelCameraMove();

	var pathCoords = buildTravelPath(fromCoords, toCoords);
	var line = turf.lineString(pathCoords.length >= 2 ? pathCoords : [fromCoords, toCoords]);
	var bbox = turf.bbox(line);
	var distance = turf.length(line, { units: 'kilometers' });
	var duration = options.instant ? 0 : (options.duration || 1200);
	var padding = distance < 15
		? { top: 80, bottom: 160, left: 80, right: 80 }
		: { top: 60, bottom: 140, left: 60, right: 60 };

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
		});
		return;
	}

	map.flyTo({
		center: feature.geometry.coordinates,
		zoom: Math.max(map.getZoom(), 5.5),
		duration: options.force ? 1200 : 900,
		essential: true,
	});
}

function setSelectedChapterIndex(index, options) {
	options = options || {};
	if (!chapterTimeline.length) return;

	var nextIndex = Math.min(Math.max(index, 0), chapterTimeline.length - 1);
	var prevIndex = selectedChapterIndex;
	if (nextIndex === selectedChapterIndex && !options.force) return;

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
	if (lastEvent) {
		activeEventId = lastEvent.id;
	}

	function startWeiMarker() {
		updateWeiMarkerForChapter(prevIndex, nextIndex, {
			instant: options.instant,
			onTravelComplete: options.onTravelComplete,
		});
	}

	if (travel) {
		flyToTravelPath(travel.fromCoords, travel.toCoords, options, startWeiMarker);
	} else {
		if (lastEvent) setActiveEvent(lastEvent.id, options);
		startWeiMarker();
	}

	updateRouteLayers();
	updateTimelineUi();
}

function stepTimelineChapter(delta) {
	pauseTimelineAnimation();
	setSelectedChapterIndex(selectedChapterIndex + delta);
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
	renderTimelineChapters();
	updateTimelinePositions();
	buildChapterRoutes();
	updateRouteLayers();
	updateTimelineUi();
}

function setupTimeline() {
	var slider = document.getElementById('timeline__range');
	var prevBtn = document.getElementById('timeline__prev');
	var nextBtn = document.getElementById('timeline__next');
	var playBtn = document.getElementById('timeline__play');

	refreshTimeline();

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
		setupTimeline._resizeTimer = window.setTimeout(updateTimelinePositions, 100);
	});

	document.addEventListener('keydown', function(event) {
		if (isDataModalOpen()) return;
		if (event.target && /input|textarea|select/i.test(event.target.tagName)) return;
		if (event.target && event.target.isContentEditable) return;

		if (event.key === 'ArrowRight' || event.key === ' ') {
			event.preventDefault();
			stepTimelineChapter(1);
		} else if (event.key === 'ArrowLeft') {
			event.preventDefault();
			stepTimelineChapter(-1);
		}
	});
}

function initializeTimeline() {
	if (!chapterTimeline.length) return;
	setSelectedChapterIndex(0, { force: true, instant: true });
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

function buildChapterRoutes() {
	locationArcCache = {};
	chapterRoutes = [];

	for (var i = 1; i < chapterTimeline.length; i += 1) {
		var fromCoords = getChapterEndCoords(i - 1);
		var toCoords = getChapterEndCoords(i);
		if (!fromCoords || !toCoords || coordsEqual(fromCoords, toCoords)) continue;

		var pathCoords = buildTravelPath(fromCoords, toCoords);
		if (!pathCoords || pathCoords.length < 2) continue;

		chapterRoutes.push({
			toChapterIndex: i,
			coordinates: pathCoords,
		});
	}
}

function emptyFeatureCollection() {
	return { type: 'FeatureCollection', features: [] };
}

function getCompletedChapterCutoff() {
	if (routeTravelState.active && routeTravelState.toChapterIndex != null) {
		return routeTravelState.toChapterIndex - 1;
	}
	return routeDisplayChapterIndex;
}

function getFutureChapterStart() {
	if (routeTravelState.active && routeTravelState.toChapterIndex != null) {
		if (routeTravelState.progress <= 0) {
			return routeTravelState.toChapterIndex;
		}
		return routeTravelState.toChapterIndex + 1;
	}
	return routeDisplayChapterIndex + 1;
}

function getCompletedRoutesGeojson() {
	var cutoff = getCompletedChapterCutoff();
	return {
		type: 'FeatureCollection',
		features: chapterRoutes
			.filter(function(route) {
				return route.toChapterIndex <= cutoff;
			})
			.map(function(route) {
				return {
					type: 'Feature',
					geometry: {
						type: 'LineString',
						coordinates: route.coordinates,
					},
					properties: {
						toChapterIndex: route.toChapterIndex,
					},
				};
			}),
	};
}

function getFutureRoutesGeojson() {
	var start = getFutureChapterStart();
	return {
		type: 'FeatureCollection',
		features: chapterRoutes
			.filter(function(route) {
				return route.toChapterIndex >= start;
			})
			.map(function(route) {
				return {
					type: 'Feature',
					geometry: {
						type: 'LineString',
						coordinates: route.coordinates,
					},
					properties: {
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

function isLocationMarkerVisible(featureOrPointId) {
	var feature = typeof featureOrPointId === 'object'
		? featureOrPointId
		: getLocationByPointId(featureOrPointId);
	if (!feature) return false;

	if (isCriticalLocation(feature)) return true;
	if (map && map.getZoom() > LOCATION_MARKER_ZOOM_THRESHOLD) return true;

	var pointID = feature.properties && feature.properties.pointID;
	if (tripEndpointPointIds && pointID != null && tripEndpointPointIds.has(pointID)) {
		return true;
	}
	return false;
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
		'神龙岛', ['literal', [-0.2, 0]],
		'通吃岛', ['literal', [0.2, 0]],
		['literal', [0, 0.35]],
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
		'icon-anchor': 'bottom',
		'icon-allow-overlap': true,
		'icon-ignore-placement': true,
	};
}

function getLocationLabelLayout(textSize) {
	return {
		'text-field': ['get', 'name'],
		'text-size': textSize,
		'text-offset': [0, 0.35],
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
			['all', ['==', ['get', 'name'], '通吃岛'], ['<', ['zoom'], 7]],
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
		features: locations.features.filter(isCriticalLocation),
	};
}

function updateActiveLayers() {
	if (!map || !map.isStyleLoaded()) return;
	updateRouteLayers();
}

function getVisibleNonCriticalLocationsGeojson() {
	return {
		type: 'FeatureCollection',
		features: locations.features.filter(function(feature) {
			if (isCriticalLocation(feature)) return false;
			return isLocationMarkerVisible(feature);
		}),
	};
}

function updateLocationMarkersVisibility() {
	if (!map || !map.isStyleLoaded()) return;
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
	buildChapterRoutes();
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
			filter: ['in', ['get', 'name'], ['literal', ['神龙岛', '通吃岛']]],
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
		['in', ['get', 'name'], ['literal', ['神龙岛', '通吃岛']]],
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
	'title',
	'notes',
	'dress code',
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
var PROPERTY_LABELS = {
	chapter: '章回',
	name: '地点',
	event: '事件',
	title: '头衔',
	notes: '地点备注',
	'dress code': 'dress code',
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
var BOOLEAN_PROPERTY_KEYS = {
	key: true,
	critical: true,
};
var INTEGER_PROPERTY_KEYS = {
	pointID: true,
	segIndex: true,
};

var eventsTableColumns = [];
var locationsTableColumns = [];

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

function getColumnLabel(column) {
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

function getColumnClassName(column) {
	if (column.kind === 'longitude' || column.kind === 'latitude') return 'data-table__coordinates';
	if (column.kind === 'id') return 'data-table__id';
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

function syncDebuggingTables() {
	populateEventsTable();
	populateLocationsTable();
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
	normalizeLocationProperties();
	syncEventsWithLocations();
	buildChapterRoutes();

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
	var eventsExportBtn = document.getElementById('events-export-btn');
	var locationsExportBtn = document.getElementById('locations-export-btn');

	if (closeBtn) closeBtn.addEventListener('click', closeDataModal);
	if (openBtn) openBtn.addEventListener('click', openDataModal);
	if (eventsTab) eventsTab.addEventListener('click', function() { setDataModalTab('events'); });
	if (locationsTab) locationsTab.addEventListener('click', function() { setDataModalTab('locations'); });
	if (eventsExportBtn) eventsExportBtn.addEventListener('click', exportEventsGeojson);
	if (locationsExportBtn) locationsExportBtn.addEventListener('click', exportLocationsGeojson);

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
]).then(function(results) {
	events = results[0];
	locations = results[1];
	worldBackground = results[2];
	normalizeLocationProperties();
	syncEventsWithLocations();
	initMap();
}).catch(function(error) {
	console.error(error);
});
