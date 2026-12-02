/* MagicMirror² module: MMM-Teslamate-car-view
 * Node helper: connects to the TeslaMate MQTT broker and forwards car topics to the browser.
 * MQTT credentials stay on the server side.
 */
const NodeHelper = require("node_helper");
const mqtt = require("mqtt");

module.exports = NodeHelper.create({
  start() {
    // One MQTT client per broker URL + credentials, shared by all module instances
    this.clients = {};
    // Latest value per topic, so a browser reload gets the current state immediately
    this.cache = {};
  },

  stop() {
    Object.values(this.clients).forEach((c) => c.client.end(true));
  },

  socketNotificationReceived(notification, payload) {
    if (notification !== "TMC_CONFIG") return;

    const { identifier, config } = payload;
    const url = config.mqttUrl;
    // Environment variables override config.js, so the password does not have to be in config.js
    const username = process.env.TESLAMATE_MQTT_USERNAME || config.mqttUsername || undefined;
    const password = process.env.TESLAMATE_MQTT_PASSWORD || config.mqttPassword || undefined;
    const prefix = `${config.topicPrefix}/cars/${config.carId}/`;
    const key = `${url}|${username || ""}`;

    let entry = this.clients[key];
    if (!entry) {
      entry = this.connect(key, url, username, password);
      this.clients[key] = entry;
    }

    if (!entry.prefixes.has(prefix)) {
      entry.prefixes.add(prefix);
      if (entry.client.connected) entry.client.subscribe(`${prefix}#`);
    }

    // Send the current snapshot and connection status to the (re)loaded browser
    const snapshot = {};
    Object.entries(this.cache).forEach(([topic, value]) => {
      if (topic.startsWith(prefix)) snapshot[topic.slice(prefix.length)] = value;
    });
    this.sendSocketNotification("TMC_SNAPSHOT", { identifier, values: snapshot });
    this.sendSocketNotification("TMC_STATUS", { connected: entry.client.connected });
  },

  connect(key, url, username, password) {
    const client = mqtt.connect(url, {
      username,
      password,
      reconnectPeriod: 5000,
      connectTimeout: 10000,
    });
    const entry = { client, prefixes: new Set() };

    client.on("connect", () => {
      console.log(`[MMM-Teslamate-car-view] MQTT connected: ${url}`);
      entry.prefixes.forEach((prefix) => client.subscribe(`${prefix}#`, (err) => {
        if (err) console.error(`[MMM-Teslamate-car-view] Subscribe failed for ${prefix}#:`, err.message);
      }));
      this.sendSocketNotification("TMC_STATUS", { connected: true });
    });

    client.on("close", () => this.sendSocketNotification("TMC_STATUS", { connected: false }));

    client.on("error", (err) => {
      console.error(`[MMM-Teslamate-car-view] MQTT error (${url}):`, err.message);
    });

    client.on("message", (topic, message) => {
      const value = message.toString();
      this.cache[topic] = value;
      for (const prefix of entry.prefixes) {
        if (topic.startsWith(prefix)) {
          this.sendSocketNotification("TMC_VALUE", { prefix, param: topic.slice(prefix.length), value });
        }
      }
    });

    return entry;
  },
});
