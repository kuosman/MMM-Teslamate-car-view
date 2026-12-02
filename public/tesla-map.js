/* MMM-Teslamate-car-view: small map for the car location from TeslaMate MQTT values.
 * Base map: OpenFreeMap (vector tiles, no API key), rendered with MapLibre GL JS.
 *
 * ES module with a single export, `teslaMap`. Everything else is private to its closure, so there
 * are no names at module level and nothing is put on window. MapLibre is loaded with loadMapLibre(), which keeps
 * the library in this module instead of the usual window.maplibregl global, so another
 * module using a different MapLibre version cannot clash with it.
 *
 * Usage:
 *   const { teslaMap } = await import(".../public/tesla-map.js");
 *   const maplibregl = await teslaMap.loadMapLibre(".../node_modules/maplibre-gl/dist/maplibre-gl.js");
 *   const map = teslaMap.createMap(maplibregl, container, {
 *     hiddenZones: [
 *       { lat: 61.4981, lon: 23.7608, radius: 500, label: "🏡 Home" },  // radius in metres
 *       { lat: 60.4518, lon: 22.2666, radius: "1.5 km" },               // or as a string with a unit
 *     ],
 *   });
 *   map.update("location", '{"latitude":60.17,"longitude":24.94}');
 *
 * Supported topics: location (JSON), heading, shift_state, active_route (JSON).
 * Needs tesla-map.css. MapLibre needs WebGL.
 *
 * Car marker: a ring with a heading arrow while driving (D/N/R) and a dot when parked.
 *
 * Options:
 *   show              false = no map at all
 *   labels            false = no place or street names
 *   hiddenZones       areas where the map is not shown (privacy). label is shown instead, if given.
 *   brightness        map brightness (1 = style as is)
 *   zoomParked        zoom level when parked
 *   zoomDriving       zoom level when driving (D/N/R)
 *   styleUrl          "tesla", "bw", "dark" (OpenFreeMap Dark), a MapLibre style URL or a style object
 *   height            map height in px (null = square from the width)
 *   fade              edge fade into the background, share of the size (0 = sharp edge)
 *   fadeShape         "rounded" (rounded rectangle), "ellipse" or "rect"
 *   cornerRadius      corner radius in px for "rounded"
 *   showMarker        false = hide the car marker (e.g. when the car image is on top of the map)
 *   attributionBelow  true = attribution below the map (small or round maps)
 *   textsEl           element for the private zone label and the navigation line (default: container)
 *   markerColor       colour of the marker ring and dot
 *   arrowColor        colour of the heading arrow
 *   texts             translations, e.g. { arrival: "{pct} % on arrival" }
 */
import { mapStyles } from "./tesla-map-style.js";

export const teslaMap = (() => {
  const DARK_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
  // Gears that show the heading arrow and use the driving zoom
  const MOVING_GEARS = ["D", "N", "R"];

  const libraryCache = new Map();

  // Loads the MapLibre UMD bundle without creating window.maplibregl: the bundle is run with a
  // local `module` object, so its UMD wrapper takes the CommonJS branch (module.exports = ...).
  function loadMapLibre(url) {
    const absolute = new URL(url, document.baseURI).href;
    if (!libraryCache.has(absolute)) {
      libraryCache.set(absolute, fetch(absolute)
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status} for ${absolute}`);
          return response.text();
        })
        .then((source) => {
          const module = { exports: {} };
          // eslint-disable-next-line no-new-func
          new Function("module", "exports", `${source}\n//# sourceURL=${absolute}`)(module, module.exports);
          return module.exports;
        }));
    }
    return libraryCache.get(absolute);
  }

  function createMap(maplibregl, container, options = {}) {
    const opts = {
      show: true,
      labels: true,
      brightness: 1,
      hiddenZones: [],
      zoomParked: 15,
      zoomDriving: 13,
      styleUrl: "tesla",
      height: null,
      fade: 0.06,
      fadeShape: "rounded",
      cornerRadius: 16,
      showMarker: true,
      attributionBelow: false,
      textsEl: null,
      markerColor: "#00b4d8",
      arrowColor: "#ffffff",
      ...options,
      texts: { arrival: "{pct} % on arrival", ...(options.texts || {}) },
    };

    container.classList.add("tesla-map");
    function applyMarkerColors() {
      container.style.setProperty("--tm-marker", opts.markerColor);
      container.style.setProperty("--tm-arrow", opts.arrowColor);
      container.classList.toggle("tm-no-marker", !opts.showMarker);
    }
    applyMarkerColors();

    function resolveStyle(style) {
      if (style === "tesla" || style === "bw") return mapStyles[style];
      if (style === "dark") return DARK_STYLE_URL;
      return style;
    }

    const mapEl = document.createElement("div");
    mapEl.className = "tm-map";
    const hiddenEl = document.createElement("div");
    hiddenEl.className = "tm-hidden-label";
    hiddenEl.hidden = true;
    const infoEl = document.createElement("div");
    infoEl.className = "tm-info";
    container.append(mapEl);
    (opts.textsEl || container).append(hiddenEl, infoEl);

    function applyLayout() {
      if (opts.height) {
        mapEl.style.height = `${opts.height}px`;
        mapEl.style.aspectRatio = "auto";
      } else {
        mapEl.style.height = "";
        mapEl.style.aspectRatio = "";
      }
      container.classList.toggle("tm-fade", opts.fade > 0);
    }
    applyLayout();

    // Fade mask for the map canvas. It is computed in pixels so the soft edge has the same
    // width on every side, also when the map is not square.
    function fadeMask(w, h) {
      const f = Math.max(0, Math.min(opts.fade, 0.5)) * Math.min(w, h); // fade width in px
      if (opts.fadeShape === "ellipse") {
        const solid = Math.max(0, 100 - opts.fade * 200);
        return { image: `radial-gradient(closest-side, #000 ${solid}%, transparent 100%)` };
      }
      if (opts.fadeShape === "rect") {
        const lin = (dir) => `linear-gradient(${dir}, transparent, #000 ${f}px, #000 calc(100% - ${f}px), transparent)`;
        return { image: `${lin("to right")}, ${lin("to bottom")}`, composite: true };
      }
      // Rounded rectangle with a blurred edge
      const inset = f / 2;
      const r = Math.max(0, Math.min(opts.cornerRadius, Math.min(w, h) / 2 - inset));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
        `<filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f / 3}"/></filter>` +
        `<rect x="${inset}" y="${inset}" width="${w - 2 * inset}" height="${h - 2 * inset}" rx="${r}" fill="#fff" filter="url(#b)"/></svg>`;
      return { image: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` };
    }

    function applyFade() {
      const canvas = map.getCanvas();
      const st = canvas.style;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!(opts.fade > 0) || !w || !h) {
        st.maskImage = st.webkitMaskImage = "";
        st.maskComposite = st.webkitMaskComposite = "";
        return;
      }
      const mask = fadeMask(w, h);
      st.maskImage = st.webkitMaskImage = mask.image;
      st.maskSize = st.webkitMaskSize = "100% 100%";
      st.maskRepeat = st.webkitMaskRepeat = "no-repeat";
      st.maskComposite = mask.composite ? "intersect" : "";
      st.webkitMaskComposite = mask.composite ? "source-in" : "";
    }

    // The mirror is not used with a mouse, so the map is not interactive
    const map = new maplibregl.Map({
      container: mapEl,
      style: resolveStyle(opts.styleUrl),
      center: [26.0, 64.5], // initial view until the first location arrives ([lon, lat])
      zoom: 4,
      interactive: false,
      attributionControl: { compact: false }, // one line, it cannot be clicked on a mirror
    });

    // Attribution below the map: move MapLibre's control container out of the map element
    if (opts.attributionBelow) {
      const holder = document.createElement("div");
      holder.className = "tm-attrib-below";
      mapEl.after(holder);
      const controls = mapEl.querySelector(".maplibregl-control-container");
      if (controls) holder.appendChild(controls);
    }

    // Label layers (symbol layers) on/off
    function applyLabels() {
      if (!map.isStyleLoaded()) return;
      for (const layer of map.getStyle().layers) {
        if (layer.type === "symbol") {
          map.setLayoutProperty(layer.id, "visibility", opts.labels ? "visible" : "none");
        }
      }
    }
    map.on("load", applyLabels);
    map.on("load", applyFade);
    map.on("resize", applyFade);
    applyFade();

    function applyBrightness() {
      map.getCanvas().style.filter = opts.brightness === 1 ? "" : `brightness(${opts.brightness})`;
    }
    applyBrightness();

    function makeEl(className, html) {
      const el = document.createElement("div");
      el.className = className;
      el.innerHTML = html;
      return el;
    }

    const state = { heading: 0, position: null, route: null, moving: false };
    let carMarker = null;
    let destMarker = null;

    function parseJson(value) {
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    }

    // Returns [lat, lon] or null
    function toLatLng(loc) {
      if (!loc) return null;
      const lat = Number(loc.latitude);
      const lng = Number(loc.longitude);
      return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
    }
    const toLngLat = ([lat, lng]) => [lng, lat];

    function updateMarkerMode() {
      carMarker?.getElement().classList.toggle("tm-moving", state.moving);
    }

    function currentZoom() {
      return state.moving ? opts.zoomDriving : opts.zoomParked;
    }

    // Moves the map to the car. Centre and zoom are always given together: a new animation
    // cancels the previous one, so a zoom-only animation would leave the map off-centre.
    function followCar(duration) {
      if (!state.position) return;
      const view = { center: toLngLat(state.position), zoom: currentZoom() };
      if (duration > 0) map.easeTo({ ...view, duration });
      else map.jumpTo(view);
    }

    // Radius in metres: 500, "500 m", "1.5 km", "1,5km"
    function radiusMeters(radius) {
      if (typeof radius === "number") return radius;
      const m = /^\s*([\d.,]+)\s*(km|m)?\s*$/i.exec(String(radius ?? ""));
      if (!m) return NaN;
      const value = parseFloat(m[1].replace(",", "."));
      return (m[2] || "m").toLowerCase() === "km" ? value * 1000 : value;
    }

    // Distance in metres (haversine)
    function distanceMeters([lat1, lng1], [lat2, lng2]) {
      const R = 6371000;
      const toRad = (d) => (d * Math.PI) / 180;
      const dLat = toRad(lat2 - lat1);
      const dLng = toRad(lng2 - lng1);
      const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
      return 2 * R * Math.asin(Math.sqrt(a));
    }

    function zoneAt(position) {
      if (!position) return null;
      return (opts.hiddenZones || []).find((z) => {
        const r = radiusMeters(z.radius);
        const lat = Number(z.lat);
        const lon = Number(z.lon);
        return Number.isFinite(r) && Number.isFinite(lat) && Number.isFinite(lon) &&
          distanceMeters(position, [lat, lon]) <= r;
      }) || null;
    }

    function routeActive() {
      const r = state.route;
      return !!(r && !r.error && r.destination);
    }

    function updateLocation(latLng) {
      if (!latLng) return;
      state.position = latLng;
      if (!carMarker) {
        carMarker = new maplibregl.Marker({
          element: makeEl("tm-car-icon",
            '<svg class="tm-car" viewBox="-18 -18 36 36" aria-hidden="true">' +
            '<circle class="tm-ring" r="15"/><circle class="tm-dot" r="5"/>' +
            '<path class="tm-arrow" d="M0,-9 L6.5,7 L0,3.5 L-6.5,7 Z"/></svg>'),
          rotationAlignment: "map",
          rotation: state.heading,
        }).setLngLat(toLngLat(latLng)).addTo(map);
        updateMarkerMode();
        followCar(0);
      } else {
        carMarker.setLngLat(toLngLat(latLng));
        // Short animation so it finishes before the next location arrives
        followCar(300);
      }
    }

    function updateRouteMarker() {
      const dest = routeActive() ? toLatLng(state.route.location) : null;
      if (dest) {
        if (!destMarker) {
          destMarker = new maplibregl.Marker({ element: makeEl("tm-dest-icon", '<div class="tm-dest"></div>') })
            .setLngLat(toLngLat(dest)).addTo(map);
        } else {
          destMarker.setLngLat(toLngLat(dest));
        }
      } else if (destMarker) {
        destMarker.remove();
        destMarker = null;
      }
    }

    // When the map becomes visible again it needs its size recalculated
    function refreshSize() {
      map.resize();
      followCar(0);
    }

    function render() {
      const wasVisible = opts.show && !container.classList.contains("tm-in-zone") &&
        !container.classList.contains("tm-disabled");
      container.classList.toggle("tm-disabled", !opts.show);

      const zone = zoneAt(state.position);
      container.classList.toggle("tm-in-zone", !!zone);
      hiddenEl.textContent = zone?.label || "";
      hiddenEl.hidden = !(opts.show && zone && zone.label);

      if (opts.show && !zone && !wasVisible) refreshSize();

      let text = "";
      if (routeActive()) {
        const r = state.route;
        const parts = [`→ ${r.destination}`];
        if (Number.isFinite(r.minutes_to_arrival)) parts.push(`${Math.round(r.minutes_to_arrival)} min`);
        if (Number.isFinite(r.miles_to_arrival)) parts.push(`${(r.miles_to_arrival * 1.609344).toFixed(1)} km`);
        if (Number.isFinite(r.energy_at_arrival)) parts.push(opts.texts.arrival.replace("{pct}", Math.round(r.energy_at_arrival)));
        text = parts.join(" · ");
      }
      infoEl.textContent = text;
    }

    function update(param, value) {
      const v = value == null ? "" : String(value).trim();
      switch (param) {
        case "location":
          updateLocation(toLatLng(parseJson(v)));
          break;
        case "heading": {
          const h = Number(v);
          if (v !== "" && Number.isFinite(h)) {
            state.heading = h;
            carMarker?.setRotation(h);
          }
          break;
        }
        case "shift_state": {
          const moving = MOVING_GEARS.includes(v.toUpperCase());
          const changed = moving !== state.moving;
          state.moving = moving;
          updateMarkerMode();
          // Zoom changes smoothly when the car starts driving or is parked
          if (changed && carMarker) followCar(800);
          break;
        }
        case "active_route":
          state.route = parseJson(v);
          updateRouteMarker();
          break;
        default:
          return;
      }
      render();
    }

    function setOptions(newOptions = {}) {
      Object.assign(opts, newOptions, newOptions.texts ? { texts: { ...opts.texts, ...newOptions.texts } } : {});
      if (newOptions.labels !== undefined) applyLabels();
      if (newOptions.brightness !== undefined) applyBrightness();
      if (newOptions.height !== undefined || newOptions.fade !== undefined || newOptions.fadeShape !== undefined ||
          newOptions.cornerRadius !== undefined) {
        applyLayout();
        map.resize();
        applyFade();
      }
      if ((newOptions.zoomParked !== undefined || newOptions.zoomDriving !== undefined) && carMarker) {
        followCar(0);
      }
      if (newOptions.markerColor !== undefined || newOptions.arrowColor !== undefined ||
          newOptions.showMarker !== undefined) applyMarkerColors();
      if (newOptions.styleUrl !== undefined) {
        map.setStyle(resolveStyle(opts.styleUrl));
        map.once("styledata", applyLabels);
      }
      render();
    }

    // Frees the WebGL context, e.g. when the module is rebuilt
    function destroy() {
      map.remove();
    }

    render();
    return { update, setOptions, destroy, map };
  }

  return { loadMapLibre, createMap };
})();
