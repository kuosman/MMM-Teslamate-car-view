/* MMM-Teslamate-car-view: MapLibre map styles. Data: OpenFreeMap (OpenMapTiles schema), no API key.
 *
 *   mapStyles.tesla  close to the Tesla in-car dark map (graphite background, dark blue water,
 *                    grey roads). The colours are an estimate, not official Tesla values.
 *   mapStyles.bw     black background, grey roads.
 *
 * ES module with a single export, `mapStyles`. Everything else is private to its closure.
 */
export const mapStyles = (() => {
  const SOURCES = {
    openmaptiles: {
      type: "vector",
      url: "https://tiles.openfreemap.org/planet",
      attribution:
        '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> ' +
        '<a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> ' +
        'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
    },
  };
  const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

  // Road widths by zoom level (shared by all styles)
  const ROAD_WIDTH = {
    major: ["interpolate", ["linear"], ["zoom"], 5, 0.7, 8, 1.2, 10, 2, 12, 3.5, 14, 5.5, 16, 8, 18, 11],
    secondary: ["interpolate", ["linear"], ["zoom"], 9, 0.5, 11, 1, 13, 2, 15, 3.2, 17, 5],
    minor: ["interpolate", ["linear"], ["zoom"], 11, 0.3, 13, 0.7, 15, 1.3, 17, 2.2, 19, 3],
  };

  // Builds a style from a colour palette
  function buildStyle(c) {
    const roads = [
      ["roads-minor", ["minor", "residential", "living_street", "unclassified", "service"], c.roadMinor, ROAD_WIDTH.minor],
      ["roads-secondary", ["secondary", "tertiary"], c.roadSecondary, ROAD_WIDTH.secondary],
      ["roads-major", ["motorway", "trunk", "primary"], c.roadMajor, ROAD_WIDTH.major],
    ];
    const label = (id, sourceLayer, size, extraLayout = {}) => ({
      id, type: "symbol", source: "openmaptiles", "source-layer": sourceLayer,
      layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": size, ...extraLayout },
      paint: { "text-color": c.label, "text-halo-color": c.labelHalo, "text-halo-width": 2 },
    });

    return {
      version: 8,
      glyphs: GLYPHS,
      sources: SOURCES,
      layers: [
        { id: "background", type: "background", paint: { "background-color": c.background } },
        // Parks and forests
        {
          id: "green", type: "fill", source: "openmaptiles", "source-layer": "landcover",
          filter: ["in", "class", "grass", "wood", "farmland"],
          paint: { "fill-color": c.green },
        },
        {
          id: "park", type: "fill", source: "openmaptiles", "source-layer": "park",
          paint: { "fill-color": c.green },
        },
        {
          id: "water", type: "fill", source: "openmaptiles", "source-layer": "water",
          paint: { "fill-color": c.water },
        },
        {
          id: "buildings", type: "fill", source: "openmaptiles", "source-layer": "building",
          minzoom: 13,
          paint: { "fill-color": c.building, "fill-outline-color": c.buildingOutline },
        },
        ...roads.map(([id, classes, color, width]) => ({
          id, type: "line", source: "openmaptiles", "source-layer": "transportation",
          filter: ["in", "class", ...classes],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": color, "line-width": width },
        })),
        label("places", "place", ["interpolate", ["linear"], ["zoom"], 5, 10, 9, 12, 12, 14, 15, 16, 18, 19]),
        label("road-labels", "transportation_name", ["interpolate", ["linear"], ["zoom"], 10, 8, 12, 9, 14, 11, 16, 13, 18, 15],
          { "symbol-placement": "line" }),
      ],
    };
  }

  const tesla = buildStyle({
    background: "#1d2024",
    green: "#1d2622",
    water: "#121c27",
    building: "#24282d",
    buildingOutline: "#2b3036",
    roadMinor: "#33373c",
    roadSecondary: "#454a50",
    roadMajor: "#5d636a",
    label: "#8b9198",
    labelHalo: "#1d2024",
  });

  const bw = buildStyle({
    background: "#000000",
    green: "#000000",
    water: "#000000",
    building: "#1c1c1c",
    buildingOutline: "#262626",
    roadMinor: "#4a4a4a",
    roadSecondary: "#7a7a7a",
    roadMajor: "#9a9a9a",
    label: "#8a8a8a",
    labelHalo: "#000000",
  });


  return { tesla, bw };
})();
