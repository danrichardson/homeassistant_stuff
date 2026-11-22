// Stable Home Assistant resource entry for HA Power Measure.
// Register THIS file once as a dashboard resource (type: module). Later releases
// only replace ha-power-measure.js next to it. The timestamp defeats HA's 31-day
// /local cache for the bundle (one ~64 kB LAN fetch per page load).
import(`/local/ha-power-measure/ha-power-measure.js?t=${Date.now()}`).catch((err) => {
  console.error("ha-power-measure: could not load the card bundle", err);
});
