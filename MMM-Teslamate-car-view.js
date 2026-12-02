/* global Module, Log */
/* MagicMirror² module: MMM-Teslamate-car-view
 * Tesla Model Y top view with live TeslaMate MQTT data, plus an optional dark location map.
 *
 * The module defines no globals of its own (Module.register is the MagicMirror API).
 * The helper code in public/ consists of ES modules that are loaded with import(), and
 * MapLibre is loaded into a local variable instead of window.maplibregl.
 *
 * License: MIT
 */
Module.register("MMM-Teslamate-car-view", {
  defaults: {
    // MQTT (TeslaMate broker)
    mqttUrl: "mqtt://localhost:1883",
    mqttUsername: "",
    mqttPassword: "",
    topicPrefix: "teslamate",
    carId: 1,

    // Car image
    carHeight: 560, // px, width follows the image aspect ratio
    showTires: true,
    showBattery: true,
    showClimate: true, // cabin glow while heating or cooling
    showClimateTemp: false, // inside temperature in the cabin while the climate is on

    // Map layout
    showMap: true,
    mapLayout: "minimap", // "minimap" | "strip" | "background" | "side"
    mapPosition: null, // minimap/side: "left" | "right", strip: "below" | "above"
    mapSize: 220, // minimap: diameter px
    mapStripHeight: 130, // strip: height px
    mapStripWidth: null, // strip: width px, null = car width
    mapBackgroundWidth: 2.0, // background: width as a multiple of the car width
    mapWidth: 250, // side: width px
    mapHeight: null, // side and background: height px, null = carHeight

    // Map look (null = layout default, see layoutDefaults below)
    mapFade: null, // edge fade into the background, 0 = sharp edge
    mapFadeShape: null, // "rounded" | "ellipse" | "rect"
    mapCornerRadius: null, // px, for "rounded"
    mapZoomParked: null,
    mapZoomDriving: null,
    mapLabels: null,
    mapBrightness: null,
    mapShowMarker: null,
    mapStyle: "tesla", // "tesla" | "bw" | "dark" | MapLibre style URL
    markerColor: "#00b4d8",
    arrowColor: "#ffffff",
    hiddenZones: [], // [{ lat, lon, radius: 500 | "1.5 km", label: "🏡 Home" }]
  },

  // Map defaults per layout. Any map option left as null in config.js uses these.
  layoutDefaults: {
    // Small round map next to the car
    minimap: {
      position: "right", fade: 0.08, fadeShape: "ellipse", cornerRadius: 0,
      labels: false, brightness: 1, zoomParked: 15, zoomDriving: 12.5, showMarker: true,
    },
    // Low strip below (or above) the car
    strip: {
      position: "below", fade: 0.12, fadeShape: "rounded", cornerRadius: 14,
      labels: false, brightness: 1, zoomParked: 15, zoomDriving: 13, showMarker: true,
    },
    // Dimmed map behind the car, the car image is the marker
    background: {
      position: "center", fade: 0.18, fadeShape: "rounded", cornerRadius: 40,
      labels: false, brightness: 0.45, zoomParked: 15, zoomDriving: 14, showMarker: false,
    },
    // Map as tall as the car, next to it
    side: {
      position: "right", fade: 0.06, fadeShape: "rounded", cornerRadius: 16,
      labels: true, brightness: 1, zoomParked: 15, zoomDriving: 13, showMarker: true,
    },
  },

  // No getScripts(): the helpers are ES modules loaded in loadLibraries()
  getStyles() {
    const styles = ["MMM-Teslamate-car-view.css"];
    if (this.config.showMap) {
      styles.push(this.file("node_modules/maplibre-gl/dist/maplibre-gl.css"), this.file("public/tesla-map.css"));
    }
    return styles;
  },

  getTranslations() {
    return {
      en: "translations/en.json",
      fi: "translations/fi.json",
    };
  },

  start() {
    this.values = {};
    this.lib = null;
    this.svg = null;
    this.teslaMap = null;
    this.mapPending = false;
    this.wrapper = null;
    this.domReady = false;
    this.connected = null;
    this.prefix = `${this.config.topicPrefix}/cars/${this.config.carId}/`;

    const layout = this.layoutDefaults[this.config.mapLayout] ? this.config.mapLayout : "minimap";
    if (layout !== this.config.mapLayout) {
      Log.warn(`[MMM-Teslamate-car-view] Unknown mapLayout "${this.config.mapLayout}", using "minimap"`);
    }
    this.layout = layout;
    // Resolved map options: config value if set, otherwise the layout default
    const base = this.layoutDefaults[layout];
    const pick = (value, fallback) => (value === null || value === undefined ? fallback : value);
    this.mapOpts = {
      position: pick(this.config.mapPosition, base.position),
      fade: pick(this.config.mapFade, base.fade),
      fadeShape: pick(this.config.mapFadeShape, base.fadeShape),
      cornerRadius: pick(this.config.mapCornerRadius, base.cornerRadius),
      labels: pick(this.config.mapLabels, base.labels),
      brightness: pick(this.config.mapBrightness, base.brightness),
      zoomParked: pick(this.config.mapZoomParked, base.zoomParked),
      zoomDriving: pick(this.config.mapZoomDriving, base.zoomDriving),
      showMarker: pick(this.config.mapShowMarker, base.showMarker),
    };

    this.libraries = this.loadLibraries();

    this.sendSocketNotification("TMC_CONFIG", {
      identifier: this.identifier,
      config: {
        mqttUrl: this.config.mqttUrl,
        mqttUsername: this.config.mqttUsername,
        mqttPassword: this.config.mqttPassword,
        topicPrefix: this.config.topicPrefix,
        carId: this.config.carId,
      },
    });
  },

  // Absolute URL for a module file. import() resolves relative URLs against this script,
  // not the page, so the path from this.file() has to be made absolute first.
  url(path) {
    return new URL(this.file(path), document.baseURI).href;
  },

  async loadLibraries() {
    const { car } = await import(this.url("public/tesla-car.js"));
    let map = null;
    let maplibregl = null;
    if (this.config.showMap) {
      ({ teslaMap: map } = await import(this.url("public/tesla-map.js")));
      maplibregl = await map.loadMapLibre(this.url("node_modules/maplibre-gl/dist/maplibre-gl.js"));
    }
    this.lib = { car, map, maplibregl };
    return this.lib;
  },

  // The DOM is built once. Later updates change the SVG and map directly,
  // so updateDom() is never called (it would reset the SVG state).
  getDom() {
    if (this.wrapper) return this.wrapper;
    const showMap = this.config.showMap;

    // Wrapper: car + map in "main" (never wraps), connection status below it
    const wrapper = document.createElement("div");
    wrapper.className = "tmc";
    const main = document.createElement("div");
    main.className = showMap
      ? `tmc-main tmc-layout-${this.layout} tmc-pos-${this.mapOpts.position}`
      : "tmc-main tmc-no-map";
    wrapper.appendChild(main);

    const car = document.createElement("div");
    car.className = "tmc-car";
    car.style.height = `${this.config.carHeight}px`;
    this.carEl = car;

    if (!showMap) {
      main.appendChild(car);
    } else if (this.layout === "background") {
      // Map behind the car: both inside a positioned stage
      const stage = document.createElement("div");
      stage.className = "tmc-stage";
      stage.style.height = `${this.config.mapHeight || this.config.carHeight}px`;
      const map = document.createElement("div");
      map.className = "tmc-map";
      stage.append(map, car);
      main.appendChild(stage);
      this.stageEl = stage;
    } else {
      // Map in its own column with the zone label, navigation line and attribution below it
      const column = document.createElement("div");
      column.className = "tmc-map-column";
      const map = document.createElement("div");
      map.className = "tmc-map";
      column.appendChild(map);
      main.append(car, column);
    }

    // Texts below the car and map (zone label, navigation), used by all layouts except "side"
    if (showMap && this.layout !== "side") {
      const texts = document.createElement("div");
      texts.className = "tmc-texts";
      if (this.layout === "minimap") main.querySelector(".tmc-map-column").appendChild(texts);
      else main.appendChild(texts);
    }

    const status = document.createElement("div");
    status.className = "tmc-status dimmed small";
    status.textContent = this.translate("WAITING");
    wrapper.appendChild(status);

    this.wrapper = wrapper;
    this.loadSvg(car);
    return wrapper;
  },

  async loadSvg(container) {
    try {
      const [{ car }, response] = await Promise.all([this.libraries, fetch(this.url("public/tesla-car.svg"))]);
      container.innerHTML = await response.text();
      const svg = container.querySelector("svg");
      svg.setAttribute("aria-label", this.translate("CAR_ALT"));
      const title = svg.querySelector("title");
      if (title) title.textContent = this.translate("CAR_ALT");

      car.setOptions(svg, {
        tires: this.config.showTires,
        battery: this.config.showBattery,
        climate: this.config.showClimate,
        climateTemp: this.config.showClimateTemp,
        texts: { charging: this.translate("CHARGING"), fullIn: this.translate("FULL_IN") },
      });
      this.svg = svg;
      Object.entries(this.values).forEach(([param, value]) => car.update(svg, param, value));
      this.createMap();
    } catch (err) {
      Log.error(`[MMM-Teslamate-car-view] Could not load the car image: ${err}`);
    }
  },

  notificationReceived(notification) {
    if (notification !== "DOM_OBJECTS_CREATED") return;
    this.domReady = true;
    this.createMap();
  },

  // MapLibre needs its container in the document with a size, and some layouts size the map
  // from the car width, so the map is created once both the DOM and the SVG are ready.
  async createMap() {
    if (!this.config.showMap || this.teslaMap || this.mapPending || !this.domReady || !this.svg) return;
    const el = this.wrapper.querySelector(".tmc-map");
    if (!el) return;
    this.mapPending = true;

    let lib;
    try {
      lib = await this.libraries;
    } catch (err) {
      Log.error(`[MMM-Teslamate-car-view] Could not load the map: ${err}`);
      return;
    }

    const carWidth = this.carEl.getBoundingClientRect().width;
    const o = this.mapOpts;
    let width;
    let height;
    switch (this.layout) {
      case "minimap":
        width = height = this.config.mapSize;
        break;
      case "strip":
        width = this.config.mapStripWidth || carWidth;
        height = this.config.mapStripHeight;
        break;
      case "background":
        width = Math.round(carWidth * this.config.mapBackgroundWidth);
        height = this.config.mapHeight || this.config.carHeight;
        this.stageEl.style.width = `${width}px`;
        break;
      default: // side
        width = this.config.mapWidth;
        height = this.config.mapHeight || this.config.carHeight;
    }
    el.style.width = `${width}px`;

    this.teslaMap = lib.map.createMap(lib.maplibregl, el, {
      height,
      fade: o.fade,
      fadeShape: o.fadeShape,
      cornerRadius: o.cornerRadius,
      zoomParked: o.zoomParked,
      zoomDriving: o.zoomDriving,
      labels: o.labels,
      brightness: o.brightness,
      showMarker: o.showMarker,
      attributionBelow: this.layout !== "side",
      textsEl: this.wrapper.querySelector(".tmc-texts"),
      styleUrl: this.config.mapStyle,
      markerColor: this.config.markerColor,
      arrowColor: this.config.arrowColor,
      hiddenZones: this.config.hiddenZones,
      texts: { arrival: this.translate("ARRIVAL") },
    });
    this.mapPending = false;
    Object.entries(this.values).forEach(([param, value]) => this.teslaMap.update(param, value));
  },

  socketNotificationReceived(notification, payload) {
    switch (notification) {
      case "TMC_SNAPSHOT":
        if (payload.identifier !== this.identifier) return;
        Object.entries(payload.values).forEach(([param, value]) => this.applyValue(param, value));
        break;
      case "TMC_VALUE":
        if (payload.prefix !== this.prefix) return;
        this.applyValue(payload.param, payload.value);
        break;
      case "TMC_STATUS":
        this.connected = payload.connected;
        this.updateStatus();
        break;
    }
  },

  // Values are stored first, so anything that arrives before the libraries are loaded
  // is replayed once the car image and the map exist.
  applyValue(param, value) {
    this.values[param] = value;
    if (this.svg && this.lib) this.lib.car.update(this.svg, param, value);
    if (this.teslaMap) this.teslaMap.update(param, value);
    this.updateStatus();
  },

  updateStatus() {
    const status = this.wrapper && this.wrapper.querySelector(".tmc-status");
    if (!status) return;
    let text = "";
    if (this.connected === false) text = this.translate("NO_CONNECTION");
    else if (Object.keys(this.values).length === 0) text = this.translate("WAITING");
    status.textContent = text;
    status.hidden = !text;
  },
});
