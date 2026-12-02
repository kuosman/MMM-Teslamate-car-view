# MMM-Teslamate-car-view

A [MagicMirror²](https://magicmirror.builders/) module that shows a Tesla Model Y (Juniper) from above, updated live from [TeslaMate](https://docs.teslamate.org/) over MQTT. Open doors and windows, lights, tire pressures, battery, charging and climate are shown on the car, and an optional dark map shows where the car is.

The module follows the MagicMirror `language` setting: Finnish (`fi`), otherwise English.

![Driving with the default round minimap and active navigation](screenshot.png)
![Charging at home, map hidden inside a private zone (Finnish)](screenshot-charging.png)

## Features

- **Doors, windows, frunk and trunk:** open parts are highlighted in red.
- **Lights:** headlights and tail lights with light beams in D, N and R, reverse lights in R, off when parked.
- **Tire pressures** (bar) next to each wheel, orange with a glow on a TeslaMate soft warning.
- **Battery bar:** level, estimated range and charge limit. Orange below 20 %, red below 10 %.
- **Charging:** green bar with a moving highlight, charger power, time to full and a glow at the charge port.
- **Climate:** when parked with the climate or preconditioning on, the cabin glows orange (heating) or blue (cooling). Optionally with the inside temperature.
- **Sleep:** the car dims when it is asleep or offline.
- **Map:** dark vector map in the style of the Tesla in-car map ([OpenFreeMap](https://openfreemap.org/), no API key), with a heading arrow, destination and ETA. Four [layouts](#map-layouts), zoom that follows the gear, and [private zones](#private-zones) where the map is hidden.

## Installation

```bash
cd ~/MagicMirror/modules
git clone https://github.com/kuosman/MMM-Teslamate-car-view.git
cd MMM-Teslamate-car-view
npm install --omit=dev
```

Then add the module to `config/config.js` (see [Configuration](#configuration)) and restart MagicMirror.

Requirements: MagicMirror² with Node.js 20 or newer, TeslaMate with MQTT enabled, and network access from the mirror to the MQTT broker. The map needs WebGL and internet access for the map tiles.

## Update

```bash
cd ~/MagicMirror/modules/MMM-Teslamate-car-view
git pull
npm install --omit=dev
```

## Configuration

Minimal:

```javascript
{
  module: "MMM-Teslamate-car-view",
  position: "top_left",
  config: {
    mqttUrl: "mqtt://192.168.1.10:1883"
  }
},
```

Example with the most common options:

```javascript
{
  module: "MMM-Teslamate-car-view",
  position: "top_left",
  config: {
    mqttUrl: "mqtt://192.168.1.10:1883",
    carId: 1,
    carHeight: 560,
    mapLayout: "minimap",
    mapSize: 220,
    hiddenZones: [
      { lat: 61.4981, lon: 23.7608, radius: 500, label: "🏡 Home" },
      { lat: 62.8924, lon: 27.6770, radius: "1.5 km" }
    ]
  }
},
```

### Options

| Option | Default | Description |
| --- | --- | --- |
| `mqttUrl` | `"mqtt://localhost:1883"` | TeslaMate MQTT broker. `mqtts://` and `ws://` also work. |
| `mqttUsername` | `""` | MQTT username. Prefer the environment variable, see [Security](#security). |
| `mqttPassword` | `""` | MQTT password. Prefer the environment variable, see [Security](#security). |
| `topicPrefix` | `"teslamate"` | TeslaMate topic prefix (`MQTT_NAMESPACE` in TeslaMate). |
| `carId` | `1` | TeslaMate car id, as in `teslamate/cars/<carId>/...`. |
| `carHeight` | `560` | Car image height in pixels. The width follows the aspect ratio. |
| `showTires` | `true` | Tire pressures next to the wheels. |
| `showBattery` | `true` | Battery bar under the car. |
| `showClimate` | `true` | Cabin glow while heating or cooling a parked car. |
| `showClimateTemp` | `false` | Inside temperature in the cabin while the climate is on. |
| `showMap` | `true` | Show the map. When `false`, MapLibre is not loaded. |
| `mapLayout` | `"minimap"` | `"minimap"`, `"strip"`, `"background"` or `"side"`, see [Map layouts](#map-layouts). |
| `mapPosition` | layout default | `minimap`, `side`: `"right"` or `"left"`. `strip`: `"below"` or `"above"`. |
| `mapSize` | `220` | `minimap`: diameter in pixels. |
| `mapStripHeight` | `130` | `strip`: height in pixels. |
| `mapStripWidth` | `null` | `strip`: width in pixels, `null` = car width. |
| `mapBackgroundWidth` | `2.0` | `background`: width as a multiple of the car width. |
| `mapWidth` | `250` | `side`: width in pixels. |
| `mapHeight` | `null` | `side`, `background`: height in pixels, `null` = `carHeight`. |
| `mapStyle` | `"tesla"` | `"tesla"` (Tesla-like dark), `"bw"` (black, grey roads), `"dark"` (OpenFreeMap Dark) or a MapLibre style URL. |
| `markerColor` | `"#00b4d8"` | Car marker ring and parked dot. |
| `arrowColor` | `"#ffffff"` | Heading arrow while driving. |
| `hiddenZones` | `[]` | Areas where the map is hidden, see [Private zones](#private-zones). |

These map options default to `null`, which uses the value of the chosen layout. Set them to override it.

| Option | Description |
| --- | --- |
| `mapFade` | Edge fade into the background (0–0.5). `0` = sharp edge. |
| `mapFadeShape` | `"rounded"`, `"ellipse"` or `"rect"`. |
| `mapCornerRadius` | Corner radius in pixels for `"rounded"`. |
| `mapZoomParked` | Zoom when parked (gear P or empty). |
| `mapZoomDriving` | Zoom in D, N or R. |
| `mapLabels` | Place and street names on the map. |
| `mapBrightness` | Brightness multiplier. Lower it to make the map less prominent. |
| `mapShowMarker` | Car marker on the map. |

### Map layouts

![The four map layouts side by side](screenshot-layouts.png)

| Layout | Description | Defaults |
| --- | --- | --- |
| `minimap` | Round map next to the car, the car stays the main element. | ellipse fade 0.08, no labels, zoom 15 / 12.5 |
| `strip` | Low strip below (or above) the car, as wide as the car. | rounded fade 0.12, radius 14, no labels, zoom 15 / 13 |
| `background` | Dimmed map behind the car. The car image is the marker. | rounded fade 0.18, radius 40, brightness 0.45, no labels, zoom 15 / 14 |
| `side` | Map as tall as the car, next to it. | rounded fade 0.06, radius 16, labels, zoom 15 / 13 |

Zoom is given as parked / driving.

### Private zones

Each zone is `{ lat, lon, radius, label }`:

- `lat`, `lon`: centre in decimal degrees.
- `radius`: metres (`500`) or a string with a unit (`"500 m"`, `"1.5 km"`).
- `label` (optional): text shown instead of the map, e.g. `"🏡 Home"`.

The map is hidden while the car is inside any zone. The navigation line (destination, time, distance) is still shown.

## MQTT topics

Topics are read from `<topicPrefix>/cars/<carId>/`, see the [TeslaMate MQTT documentation](https://docs.teslamate.org/docs/integrations/mqtt/).

| Topic | Used for |
| --- | --- |
| `frunk_open`, `trunk_open`, `*_door_open`, `*_window_open` | Highlights |
| `shift_state` | Lights, map marker and zoom |
| `state` | Dimming when `asleep`, `offline` or `suspended` |
| `tpms_pressure_*`, `tpms_soft_warning_*` | Tire pressures |
| `battery_level`, `charge_limit_soc`, `est_battery_range_km` | Battery bar |
| `plugged_in`, `charging_state`, `charger_power`, `time_to_full_charge` | Charging |
| `is_climate_on`, `is_preconditioning`, `inside_temp`, `outside_temp` | Climate glow |
| `location`, `heading`, `active_route` | Map |

Notes:

- The driver side is the left side of the image (left-hand drive).
- TeslaMate does not publish whether the car heats or cools, so it is estimated: inside below 20 °C = heating, above 23 °C = cooling, in between outside below 15 °C = heating.
- TeslaMate does not publish the light state either, so the lights follow `shift_state`.
- Values are retained by the broker and cached by the node helper, so the car is up to date right after a start or a browser reload.

## Demo

`demo/index.html` runs the module in a browser without MagicMirror or TeslaMate, with controls for the config options and simulated MQTT values. It needs a local web server, because browsers block the module's `import()` on `file://` URLs:

```bash
cd MMM-Teslamate-car-view
npm install
python -m http.server 8000
```

Then open <http://localhost:8000/demo/>. Stop the server with `Ctrl+C`.

## Security

- MagicMirror sends the module config to the browser, so anything in `config.js` is visible to anyone who can open the MagicMirror page. Give the MQTT credentials to the MagicMirror process as environment variables instead; they override `mqttUsername` and `mqttPassword`:

  ```bash
  export TESLAMATE_MQTT_USERNAME=mirror
  export TESLAMATE_MQTT_PASSWORD=your-password
  ```

  With pm2, add them to the `env` section of the ecosystem file.
- Use a read-only MQTT user if your broker supports ACLs.
- The map shows the car's location. Use `hiddenZones` or `showMap: false` for places you don't want to show.
- Map tiles are loaded from `tiles.openfreemap.org`, so that service sees which map area is requested.

## Troubleshooting

- **"No connection to TeslaMate MQTT":** check `mqttUrl`, the credentials and that the broker port is reachable. The MagicMirror log shows the error on `[MMM-Teslamate-car-view]` lines.
- **"Waiting for TeslaMate data…":** the broker is reachable but no data arrives. Check `topicPrefix` and `carId`, e.g. with `mosquitto_sub -h <broker> -t 'teslamate/cars/#' -v`.
- **Empty map:** the browser needs WebGL and internet access. On older Raspberry Pi models use `showMap: false`.

## Credits

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, tiles and style by [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/), label font Noto Sans.
- [MapLibre GL JS](https://maplibre.org/) and [MQTT.js](https://github.com/mqttjs/MQTT.js).

## License

MIT © Marko Kuosmanen, see [LICENSE](LICENSE).
