/* MMM-Teslamate-car-view: updates tesla-car.svg from TeslaMate MQTT values.
 *
 * ES module with a single export, `car`. Everything else is private to its closure,
 * so there are no names at module level and nothing is put on window.
 *
 * Usage:
 *   const { car } = await import(".../public/tesla-car.js");
 *   car.update(svgRoot, "driver_front_door_open", "true");
 *   car.update(svgRoot, "tpms_pressure_fl", "2.9");
 *   car.setOptions(svgRoot, { tires: false, battery: true });
 *   car.setOptions(svgRoot, { texts: { charging: "Charging", fullIn: "full in {time}" } });
 *
 * param = last part of the topic (teslamate/cars/1/<param>), value = message payload.
 * Driver side = left (F = front, R = rear, L = left, R = right).
 *
 * Supported topics:
 *   *_door_open, *_window_open, frunk_open, trunk_open  -> part highlight
 *   tpms_pressure_fl/fr/rl/rr, tpms_soft_warning_*      -> tire pressures
 *   state                                               -> dimmed when asleep/offline
 *   shift_state                                         -> lights (D/N/R on, R = reverse lights)
 *   plugged_in, charging_state                          -> charge port glow
 *   battery_level, charge_limit_soc, est_battery_range_km,
 *   charger_power, time_to_full_charge                  -> battery bar
 *   is_climate_on, is_preconditioning,
 *   inside_temp, outside_temp                           -> cabin glow (heating or cooling), only when parked
 */

export const car = (() => {
  // Topic -> element id of the openable part in tesla-car.svg
  const PARAM_TO_ID = {
    frunk_open: "frunk",
    trunk_open: "trunk",
    driver_front_door_open: "doorFL",
    driver_rear_door_open: "doorRL",
    passenger_front_door_open: "doorFR",
    passenger_rear_door_open: "doorRR",
    driver_front_window_open: "windowFL",
    driver_rear_window_open: "windowRL",
    passenger_front_window_open: "windowFR",
    passenger_rear_window_open: "windowRR",
  };

  // States in which the car is shown dimmed
  const SLEEP_STATES = ["asleep", "offline", "suspended"];
  // Gears with the lights on. An empty shift_state means the car is switched off.
  const DRIVE_GEARS = ["D", "N", "R"];

  // TeslaMate does not publish whether the car heats or cools, or the set temperature,
  // so the direction is estimated: a cold cabin is heated and a hot cabin cooled, and in
  // between the outside temperature decides.
  // The glow is shown only when the car is parked, i.e. heating or cooling was switched on
  // remotely; while driving the climate is always on and the glow would only add noise.
  const CLIMATE_PARAMS = ["is_climate_on", "is_preconditioning", "inside_temp", "outside_temp", "shift_state", "state"];
  const CABIN_COLD = 20; // °C, inside below this -> heating
  const CABIN_HOT = 23; // °C, inside above this -> cooling
  const OUTSIDE_COLD = 15; // °C, outside below this -> heating

  // Battery bar thresholds (%) and bar geometry in SVG viewBox coordinates
  const BATTERY_LOW = 20;
  const BATTERY_CRITICAL = 10;
  const BAR_X = 350;
  const BAR_WIDTH = 300;
  const BATTERY_PARAMS = [
    "battery_level", "charge_limit_soc", "est_battery_range_km",
    "charger_power", "time_to_full_charge", "charging_state",
  ];

  // Translatable texts (English by default). {time} is replaced with the time to full.
  const DEFAULT_TEXTS = { charging: "Charging", fullIn: "full in {time}" };

  // Per-SVG data is kept in a WeakMap instead of properties on the element
  const store = new WeakMap();
  function data(svgRoot) {
    let d = store.get(svgRoot);
    if (!d) {
      // Latest values are kept because some views depend on several topics
      // (e.g. pressure + warning, plugged_in + charging_state)
      d = { state: {}, texts: { ...DEFAULT_TEXTS } };
      store.set(svgRoot, d);
    }
    return d;
  }

  function isTrue(value) {
    return value === true || String(value).trim().toLowerCase() === "true";
  }

  function updateTire(svgRoot, wheel, state) {
    const el = svgRoot.querySelector(`#tire_${wheel}`);
    if (!el) return;
    const pressure = parseFloat(state[`tpms_pressure_${wheel}`]);
    el.textContent = Number.isFinite(pressure) ? pressure.toFixed(1) : "";
    el.classList.toggle("warn", isTrue(state[`tpms_soft_warning_${wheel}`]));
  }

  function updateLights(svgRoot, shift) {
    const driving = DRIVE_GEARS.includes(shift);
    svgRoot.querySelector("#front_lights")?.classList.toggle("off", !driving);
    svgRoot.querySelector("#rear_lights")?.classList.toggle("off", !driving);
    svgRoot.querySelector("#reverse_lights")?.classList.toggle("off", shift !== "R");
  }

  function updateCharging(svgRoot, state) {
    const el = svgRoot.querySelector("#charge_glow");
    if (!el) return;
    const charging = String(state.charging_state || "").toLowerCase() === "charging";
    const plugged = isTrue(state.plugged_in);
    el.classList.toggle("charging", charging);
    el.classList.toggle("plugged", plugged && !charging);
  }

  function climateMode(state) {
    if (!isTrue(state.is_climate_on) && !isTrue(state.is_preconditioning)) return null;
    const driving = DRIVE_GEARS.includes(String(state.shift_state || "").toUpperCase()) ||
      String(state.state || "").toLowerCase() === "driving";
    if (driving) return null;
    const inside = parseFloat(state.inside_temp);
    const outside = parseFloat(state.outside_temp);
    if (Number.isFinite(inside) && inside < CABIN_COLD) return "heat";
    if (Number.isFinite(inside) && inside > CABIN_HOT) return "cool";
    if (Number.isFinite(outside)) return outside < OUTSIDE_COLD ? "heat" : "cool";
    return "heat";
  }

  function updateClimate(svgRoot, state) {
    const el = svgRoot.querySelector("#climate");
    if (!el) return;
    const mode = climateMode(state);
    el.classList.toggle("heat", mode === "heat");
    el.classList.toggle("cool", mode === "cool");
    const inside = parseFloat(state.inside_temp);
    const label = svgRoot.querySelector("#climate_temp");
    if (label) label.textContent = Number.isFinite(inside) ? `${Math.round(inside)} °C` : "";
  }

  function formatHours(hours) {
    const total = Math.round(hours * 60);
    const h = Math.floor(total / 60);
    const m = total % 60;
    return h > 0 ? `${h} h ${m} min` : `${m} min`;
  }

  function updateBattery(svgRoot) {
    const group = svgRoot.querySelector("#tc-battery");
    if (!group) return;
    const { state, texts } = data(svgRoot);

    const level = parseFloat(state.battery_level);
    const known = Number.isFinite(level);
    const pct = known ? Math.min(Math.max(level, 0), 100) : 0;
    const width = (BAR_WIDTH * pct) / 100;
    const charging = String(state.charging_state || "").toLowerCase() === "charging";

    svgRoot.querySelector("#batt_fill").setAttribute("width", width);
    svgRoot.querySelector("#batt_clip").setAttribute("width", width);
    svgRoot.querySelector("#batt_level").textContent = known ? `${Math.round(pct)} %` : "";

    const range = parseFloat(state.est_battery_range_km);
    svgRoot.querySelector("#batt_range").textContent =
      Number.isFinite(range) ? `${Math.round(range)} km` : "";

    const limit = parseFloat(state.charge_limit_soc);
    const limitEl = svgRoot.querySelector("#batt_limit");
    if (Number.isFinite(limit)) {
      const x = BAR_X + (BAR_WIDTH * Math.min(Math.max(limit, 0), 100)) / 100;
      limitEl.setAttribute("x1", x);
      limitEl.setAttribute("x2", x);
      limitEl.setAttribute("visibility", "visible");
    } else {
      limitEl.setAttribute("visibility", "hidden");
    }

    // The charging line is shown only while charging
    let chargeText = "";
    if (charging) {
      const parts = [texts.charging];
      const power = parseFloat(state.charger_power);
      if (Number.isFinite(power) && power > 0) {
        parts.push(`${power >= 10 ? Math.round(power) : power.toFixed(1)} kW`);
      }
      const hours = parseFloat(state.time_to_full_charge);
      if (Number.isFinite(hours) && hours > 0) parts.push(texts.fullIn.replace("{time}", formatHours(hours)));
      chargeText = parts.join(" · ");
    }
    svgRoot.querySelector("#batt_charge").textContent = chargeText;

    group.classList.toggle("charging", charging);
    group.classList.toggle("critical", known && !charging && pct <= BATTERY_CRITICAL);
    group.classList.toggle("low", known && !charging && pct > BATTERY_CRITICAL && pct <= BATTERY_LOW);
  }

  // Tire pressures, battery bar and climate glow on/off, and translated texts.
  // Hiding the battery bar shortens the viewBox so no empty space is left below the car.
  function setOptions(svgRoot, { tires, battery, climate, climateTemp, texts } = {}) {
    if (!svgRoot) return;
    if (texts) {
      Object.assign(data(svgRoot).texts, texts);
      updateBattery(svgRoot);
    }
    if (tires !== undefined) svgRoot.classList.toggle("hide-tires", !tires);
    if (climate !== undefined) svgRoot.classList.toggle("hide-climate", !climate);
    if (climateTemp !== undefined) svgRoot.classList.toggle("hide-climate-temp", !climateTemp);
    if (battery !== undefined) {
      svgRoot.classList.toggle("hide-battery", !battery);
      const vb = svgRoot.getAttribute(battery ? "data-viewbox-full" : "data-viewbox-compact");
      if (vb) svgRoot.setAttribute("viewBox", vb);
    }
  }

  function update(svgRoot, param, value) {
    if (!svgRoot) return;

    const v = value == null ? "" : String(value).trim();
    const { state } = data(svgRoot);
    state[param] = v;

    const id = PARAM_TO_ID[param];
    if (id) {
      svgRoot.querySelector(`#${id}`)?.classList.toggle("open", isTrue(v));
      return;
    }

    const tire = /^tpms_(?:pressure|soft_warning)_(fl|fr|rl|rr)$/.exec(param);
    if (tire) {
      updateTire(svgRoot, tire[1], state);
      return;
    }

    if (BATTERY_PARAMS.includes(param)) updateBattery(svgRoot);
    if (CLIMATE_PARAMS.includes(param)) updateClimate(svgRoot, state);

    switch (param) {
      case "state":
        svgRoot.classList.toggle("asleep", SLEEP_STATES.includes(v.toLowerCase()));
        break;
      case "shift_state":
        updateLights(svgRoot, v.toUpperCase());
        break;
      case "plugged_in":
      case "charging_state":
        updateCharging(svgRoot, state);
        break;
    }
  }

  return { update, setOptions, PARAM_TO_ID };
})();
