/**
 * washtower-card: a Bubble Card styled Lovelace card for the LG WashTower.
 *
 * Reads and controls the machine through two integrations at once:
 *   LG ThinQ (lg_thinq)                      status, time left, start / stop / power
 *   SmartThinQ LGE Sensors (smartthinq_sensors)  cycle, cycle choice, temperatures, wake up
 *
 * Minimal use:   type: custom:washtower-card
 */
const VERSION = "1.2.0";

const DEFAULTS = {
  name: "WashTower",
  show_header: true,
  fill_seconds: 90,
  drain_seconds: 60,
  start_with: "smartthinq", // or "lg_thinq"
  washer: {
    status: "sensor.washer_current_status",
    remaining: "sensor.washer_remaining_time",
    total: "sensor.washer_total_time",
    operation: "select.washer_operation",
    device: "sensor.laundry_washer",
    course: "sensor.laundry_washer_current_course",
    run_state: "sensor.laundry_washer_run_state",
    completed: "binary_sensor.laundry_washer_run_completed",
  },
  dryer: {
    status: "sensor.laundry_dryer_current_status",
    remaining: "sensor.laundry_dryer_remaining_time",
    total: "sensor.laundry_dryer_total_time",
    operation: "select.laundry_dryer_operation",
    device: "sensor.laundry_washtower",
    course: "sensor.laundry_washtower_current_course",
    run_state: "sensor.laundry_washtower_run_state",
    completed: "binary_sensor.laundry_washtower_run_completed",
  },
};
const SIDES = ["dryer", "washer"];
const TITLE = { washer: "Washer", dryer: "Dryer" };
const CURRENT_COURSE = "Current course"; // SmartThinQ's "leave the dial alone" option
const RUNNING = ["detect", "fill", "wash", "rinse", "drain", "spin", "dry", "cool", "care"];

/* ---------- reading state ---------- */

const missing = (s) => !s || s.state === "unavailable" || s.state === "unknown";
const clean = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isBlank = (v) => ["", "none", "unknown", "unavailable", "n a", "off", "not selected"].includes(clean(v));

/** Turn any LG status, from either integration, into one animation phase. */
function phaseOf(raw, side) {
  const s = clean(raw).replace(/^state /, "");
  if (["", "off", "power off", "sleep", "none", "unknown", "unavailable"].includes(s)) return "off";
  if (/error|fail|as pop up/.test(s)) return "error";
  if (/pause|rinse hold/.test(s)) return "paused";
  if (/cool/.test(s)) return "cool";
  if (/\b(end|done|completed?|finished)\b/.test(s)) return "done";
  if (/reserv|delay|frozen prevent initial/.test(s)) return "delay";
  if (/add drain|fill|water supply/.test(s)) return "fill"; // Home Assistant labels add_drain "Filling"
  if (/drain/.test(s)) return "drain";
  if (/spin/.test(s)) return "spin";
  if (/rins|soften/.test(s)) return "rinse";
  if (/detect|sensing|load|dispens|turbidity|detergent/.test(s)) return "detect";
  if (/wrinkle|refresh|steam|stay|crease/.test(s)) return "care";
  if (/wash|soak|cleaning|dry|heat|running|run$|working|steriliz|temperature/.test(s))
    return side === "dryer" ? "dry" : "wash";
  return "standby";
}

/** Minutes from a timestamp, a plain number (with unit) or h:mm:ss. */
function minutes(value, unit) {
  if (value === undefined || value === null) return null;
  const v = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(v)) {
    const n = Number(v);
    return unit === "h" ? n * 60 : unit === "s" ? n / 60 : n;
  }
  const clock = v.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : Math.max(0, (t - Date.now()) / 60000);
  }
  return null;
}

function humanMinutes(m) {
  const n = Math.max(1, Math.round(m));
  const h = Math.floor(n / 60);
  const r = n % 60;
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${n} min`;
}

/** Extra readings from the SmartThinQ main sensor, for the details sheet. */
const DETAILS = [
  ["water_temp", "Water temperature"], ["spin_speed", "Spin speed"], ["rinse_mode", "Rinse"],
  ["temp_control", "Drying temperature"], ["dry_level", "Dry level"], ["door_open", "Door open"], ["door_lock", "Door locked"],
  ["child_lock", "Child lock"], ["steam", "Steam"], ["turbo_wash", "TurboWash"], ["pre_wash", "Pre-wash"], ["anti_crease", "Wrinkle care"],
  ["crease_care", "Wrinkle care"], ["damp_dry_beep", "Damp dry beep"], ["detergent_low", "Detergent low"], ["softener_low", "Softener low"],
  ["tubclean_count", "Cycles since tub clean"],
];

/** Heat 1 to 5, from the dryer's temperature setting, else from the cycle name. */
function heatLevel(temp, course) {
  const t = clean(temp);
  if (/ultra low|extra low|very low|air|no heat/.test(t)) return 1;
  if (/(mid|medium) low/.test(t)) return 2;
  if (/(mid|medium) high/.test(t)) return 4;
  if (/\blow\b/.test(t)) return 1; // LG's five settings run Low, Medium Low, Medium, Medium High, High
  if (/\bmid|medium|normal/.test(t)) return 3;
  if (/high|hot/.test(t)) return 5;
  const c = clean(course);
  if (/air/.test(c)) return 1;
  if (/delicate|wool|gentle|lingerie/.test(c)) return 2;
  if (/towel|heavy|sanitary|jean|antibac|bedding/.test(c)) return 5;
  return 3;
}

/** LG throttles the unofficial API that SmartThinQ uses, and answers with this text when it does. */
const isBlocked = (err) => /official api|native api|smartsolution/i.test(err?.message ?? "");

/* ---------- drawing ---------- */

const ICON = {
  power: '<path d="M12 3v8"/><path d="M6.6 6.6a7.6 7.6 0 1 0 10.8 0"/>',
  play: '<path d="M8 5.2v13.6l11-6.8z"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
  clock: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.5V12l3 2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  tower: '<rect x="5" y="2" width="14" height="20" rx="2.5"/><path d="M5 12h14"/><circle cx="12" cy="7" r="2.6"/><circle cx="12" cy="17" r="2.6"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

const CX = 90;
const CY = { dryer: 94, washer: 294 };
const GLASS = 48;
const TEE = "M-12-8-5-11Q0-7 5-11L12-8 9-1 6-2V11H-6V-2L-9-1Z";
const SOCK = "M-4-10H4V0L10 5Q12 11 6 11H2L-4 4Z";

const wave = (y, amp) => {
  let d = `M-60 ${y}`;
  for (let x = -60; x < 240; x += 48) d += `q12 ${-amp} 24 0t24 0`;
  return d;
};
const polar = (cy, r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [(CX + r * Math.cos(a)).toFixed(1), (cy + r * Math.sin(a)).toFixed(1)];
};
const arc = (cy, r, from, to) => {
  const [x1, y1] = polar(cy, r, from);
  const [x2, y2] = polar(cy, r, to);
  return `M${x1} ${y1}A${r} ${r} 0 0 1 ${x2} ${y2}`;
};

function drum(cy) {
  const lifters = [30, 150, 270]
    .map((a) => {
      const [x1, y1] = polar(cy, 44, a - 9);
      const [x2, y2] = polar(cy, 33, a);
      const [x3, y3] = polar(cy, 44, a + 9);
      return `<path d="M${x1} ${y1}L${x2} ${y2}L${x3} ${y3}"/>`;
    })
    .join("");
  return `<g class="drum"><circle cx="${CX}" cy="${cy}" r="44" class="holes"/>${lifters}</g>`;
}
const clothes = (cy) => `
  <g class="clothes">
    <path transform="translate(${CX - 15} ${cy + 17}) rotate(-24)" d="${TEE}"/>
    <path transform="translate(${CX + 17} ${cy + 15}) rotate(35)" d="${SOCK}"/>
  </g>`;
const door = (cy) => `
  <circle class="line" cx="${CX}" cy="${cy}" r="64"/>
  <circle class="line thin" cx="${CX}" cy="${cy}" r="56"/>
  <circle class="glow" cx="${CX}" cy="${cy}" r="52"/>
  <circle class="line" cx="${CX}" cy="${cy}" r="${GLASS}"/>
  <path class="line thin" d="${arc(cy, 60, -14, 14)}"/>
  <path class="shine" d="${arc(cy, 40, 200, 245)}"/>`;
const glyphs = (cy) => `
  <g class="glyph g-done"><path d="M${CX - 17} ${cy + 1}l12 12 23-25"/></g>
  <g class="glyph g-paused"><path d="M${CX - 8} ${cy - 14}v28M${CX + 8} ${cy - 14}v28"/></g>
  <g class="glyph g-delay"><circle cx="${CX}" cy="${cy}" r="19"/><path d="M${CX} ${cy - 11}v11l8 5"/></g>
  <g class="glyph g-error"><path d="M${CX} ${cy - 17}v20M${CX} ${cy + 13}v1"/></g>`;

function washerArt() {
  const cy = CY.washer;
  const streams = [-10, 0, 10]
    .map((dx, i) => `<path style="animation-delay:-${i * 0.23}s" d="M${CX + dx} ${cy - 47}V${cy + 46}"/>`)
    .join("");
  const bubbles = [[-26, 4, 0], [-9, 2.6, 0.9], [7, 3.6, 1.7], [22, 2.4, 0.5], [31, 3.2, 2.2]]
    .map(([dx, r, d]) => `<circle style="animation-delay:-${d}s" cx="${CX + dx}" cy="${cy + 36}" r="${r}"/>`)
    .join("");
  const shower = [-24, -8, 8, 24]
    .map((dx, i) => `<path style="animation-delay:-${i * 0.31}s" d="M${CX + dx} ${cy - 40}v7"/>`)
    .join("");
  const fling = [20, 80, 140, 200, 260, 320]
    .map((a, i) => {
      const [x1, y1] = polar(cy, 34, a);
      const [x2, y2] = polar(cy, 40, a);
      return `<path style="animation-delay:-${i * 0.12}s" d="M${x1} ${y1}L${x2} ${y2}"/>`;
    })
    .join("");
  return `
  <g class="unit washer" data-side="washer" data-phase="off">
    <g clip-path="url(#wt-washer)">
      ${drum(cy)}
      <g class="speed"><path class="s1" d="${arc(cy, 36, 0, 95)}${arc(cy, 36, 180, 275)}"/><path class="s2" d="${arc(cy, 26, 40, 150)}${arc(cy, 26, 220, 330)}"/><path class="s3" d="${arc(cy, 16, 90, 220)}"/></g>
      <g class="fling">${fling}</g>
      <g class="bob">${clothes(cy)}</g>
      <g class="stream">${streams}</g>
      <g class="shower">${shower}</g>
      <g class="level">
        <path class="water back" d="${wave(cy - GLASS, 7)}V${cy + 160}H-60Z"/>
        <path class="water front" d="${wave(cy - GLASS + 3, 5)}V${cy + 160}H-60Z"/>
      </g>
      <g class="bubbles">${bubbles}</g>
      <g class="swirl"><path d="M${CX - 15} ${cy + 33}q15 8 30 0M${CX - 8} ${cy + 39}q8 5 16 0"/></g>
    </g>
    ${door(cy)}${glyphs(cy)}
    <g class="outflow"><path d="M${CX - 5} 362l5 4 5-4"/><path d="M${CX - 5} 374l5 4 5-4"/><path d="M${CX - 5} 385l5 4 5-4"/></g>
  </g>`;
}

function dryerArt() {
  const cy = CY.dryer;
  const waves = [0, -16, 16, -32, 32]
    .map((dx, i) => {
      const h = Math.abs(dx) > 20 ? 26 : 38;
      const q = h / 4;
      return `<path class="h${i + 1}" style="animation-delay:-${i * 0.37}s" d="M${CX + dx} ${cy + h}q-7 ${-q} 0 ${-2 * q}t0 ${-2 * q}t0 ${-2 * q}t0 ${-2 * q}"/>`;
    })
    .join("");
  const dots = [0, 1, 2, 3, 4]
    .map((i) => `<circle class="d${i + 1}" cx="${CX - 20 + i * 10}" cy="171" r="2.6"/>`)
    .join("");
  return `
  <g class="unit dryer" data-side="dryer" data-phase="off" data-heat="0">
    <g clip-path="url(#wt-dryer)">
      ${drum(cy)}
      <g class="heat">${waves}</g>
      <g class="bob">${clothes(cy)}</g>
    </g>
    ${door(cy)}${glyphs(cy)}
    <g class="dots">${dots}</g>
  </g>`;
}

const towerArt = () => `
<svg class="tower" viewBox="0 0 180 394" role="img" aria-label="LG WashTower">
  <defs>
    <clipPath id="wt-dryer"><circle cx="${CX}" cy="${CY.dryer}" r="${GLASS}"/></clipPath>
    <clipPath id="wt-washer"><circle cx="${CX}" cy="${CY.washer}" r="${GLASS}"/></clipPath>
  </defs>
  <rect class="line" x="8" y="5" width="164" height="372" rx="15"/>
  <path class="line thin" d="M8 183H172M8 211H172"/>
  <path class="line" d="M26 377v7M154 377v7"/>
  <rect class="line thin" x="20" y="190" width="38" height="14" rx="4"/>
  <circle class="line thin" cx="${CX}" cy="197" r="8.5"/><path class="line thin" d="M${CX} 192v3"/>
  <rect class="line thin" x="122" y="190" width="38" height="14" rx="4"/>
  <circle class="led led-dryer" cx="134" cy="197" r="2.6"/><circle class="led led-washer" cx="148" cy="197" r="2.6"/>
  ${dryerArt()}${washerArt()}
</svg>`;

/* ---------- styles ---------- */

const CSS = `
:host{display:block;
  --wt-water:var(--washtower-water-color,#2f9bff);
  --wt-r:var(--bubble-border-radius,28px);
  --wt-bg:var(--bubble-main-background-color,var(--background-color-2,var(--secondary-background-color,#eef0f3)));
  --wt-pill:var(--bubble-icon-background-color,var(--ha-card-background,var(--card-background-color,#fff)));
  --wt-text:var(--primary-text-color,#1b1c1f);
  --wt-dim:var(--secondary-text-color,#60646c)}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
ha-card{display:block;background:none;border:0;box-shadow:none;color:var(--wt-text);container-type:inline-size;font-family:var(--primary-font-family,inherit)}
button{font:inherit;color:inherit;border:0;background:none;margin:0;padding:0;cursor:pointer;text-align:start}
button:focus-visible{outline:2px solid var(--wt-water);outline-offset:2px}
.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex:none}
.ellip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.head{display:flex;align-items:center;gap:12px;height:50px;padding:0 18px 0 6px;margin-bottom:8px;background:var(--wt-bg);border-radius:var(--wt-r)}
.head[hidden]{display:none}
.head .badge{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:var(--wt-pill);flex:none}
.head div{min-width:0}
.head b{display:block;font-size:13px;font-weight:600;line-height:1.3}
.head span{display:block;font-size:12px;line-height:1.35;color:var(--wt-dim)}
.body{position:relative;display:grid;grid-template-columns:minmax(104px,40%) minmax(0,1fr);gap:12px;padding:12px;background:var(--wt-bg);border-radius:var(--wt-r)}
.tower{display:block;width:100%;height:100%;max-height:352px;align-self:center;overflow:visible}
.panels{display:grid;grid-template-rows:1fr 1fr;gap:12px}
.panel{display:flex;flex-direction:column;justify-content:space-between;gap:7px;min-width:0}
.top{display:flex;gap:8px;align-items:flex-start}
.info{flex:1;min-width:0;border-radius:10px}
.info .t{display:block;font-size:12px;color:var(--wt-dim);line-height:1.35}
.info .s{display:block;font-size:18px;font-weight:600;line-height:1.25}
.info .d{display:block;font-size:12px;color:var(--wt-dim);line-height:1.35;min-height:1.35em}
.info .d.hint{color:var(--wt-text);white-space:normal}
.info:has(.hint) .s{display:none}
.ic{display:flex}
.round{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:var(--wt-pill);flex:none;transition:background .3s,color .3s}
.round.on{background:var(--tone);color:#fff}
.pill{position:relative;display:flex;align-items:center;gap:8px;width:100%;height:42px;padding:0 14px;border-radius:21px;background:var(--wt-pill);overflow:hidden;font-size:13px;font-weight:600}
.pill>*{position:relative}
.row{display:flex;gap:8px}
.row .pill{flex:1;min-width:0}
.delay{width:42px;height:42px}
.delay.set{background:var(--tone);color:#fff}
.delay[hidden]{display:none}
.pill .grow{flex:1;min-width:0}
.pill .time{font-weight:500;white-space:nowrap}
.pill .fill{position:absolute;inset:0 auto 0 0;width:0;background:color-mix(in srgb,var(--tone) 38%,transparent);transition:width .8s ease}
.pill.go{background:color-mix(in srgb,var(--tone) 38%,var(--wt-pill))}
[aria-disabled=true]{opacity:.5}
.busy .act{animation:pulse 1.1s ease-in-out infinite}
.panel.washer{--tone:var(--wt-water)}
.panel.dryer{--tone:var(--heat,#f58a2c)}
.sheet{position:absolute;inset:8px;display:flex;flex-direction:column;background:var(--wt-pill);border-radius:calc(var(--wt-r) - 6px);padding:8px;z-index:2;box-shadow:0 6px 24px rgba(0,0,0,.18)}
.sheet[hidden]{display:none}
.sheet header{display:flex;align-items:center;justify-content:space-between;padding:0 0 6px 12px;font-size:15px;font-weight:600}
.sheet .round{background:var(--wt-bg)}
.list{overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:6px;align-content:start;flex:1;min-height:0;scrollbar-width:thin}
.list button{min-height:42px;padding:6px 14px;border-radius:21px;background:var(--wt-bg);font-size:13px;font-weight:500;line-height:1.2}
.sheet .note{margin:0;padding:0 12px 8px;font-size:12px;line-height:1.4;color:var(--wt-dim)}
.sheet .note:empty{display:none}
.list dl{grid-column:1/-1;margin:0;padding:0 12px;font-size:13px}
.list dl div{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent)}
.list dt{color:var(--wt-dim)}.list dd{margin:0;font-weight:600;text-align:end}
.list .wide{grid-column:1/-1;text-align:center}
.list button[aria-pressed=true]{background:var(--wt-water);color:#fff;font-weight:600}
@container (max-width:330px){.body{grid-template-columns:96px minmax(0,1fr);gap:10px;padding:10px}.pill{padding:0 11px}.info .s{font-size:16px}}
@container (min-width:520px){.body{grid-template-columns:200px minmax(0,1fr);gap:20px;padding:16px}.tower{max-height:372px}}

/* line art */
.line,.drum,.clothes,.glyph,.shine,.speed,.fling,.stream,.shower,.bubbles,.swirl,.outflow,.heat{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.line.thin{stroke-width:1.3;opacity:.55}
.shine{stroke-width:1.6;opacity:.35}
.drum{stroke-width:1.4;opacity:.45}
.holes{stroke-dasharray:.1 8.54;stroke-width:2.4}
.clothes{stroke-width:1.7}
.clothes path{fill:var(--wt-bg)}
.glyph{stroke-width:4.5;opacity:0;transition:opacity .5s}
.glow{fill:none;stroke-width:7;stroke:transparent;transition:stroke .8s}
.led{fill:currentColor;opacity:.25;transition:opacity .4s}
.dots circle{fill:currentColor;opacity:.18;transition:fill .5s,opacity .5s}
.speed,.fling,.stream,.shower,.bubbles,.swirl,.outflow,.heat,.clothes{opacity:0;transition:opacity .8s}
.washer .clothes,.dryer .clothes{opacity:0}
.stream,.shower,.fling,.swirl,.outflow{stroke:var(--wt-water)}
.water{fill:var(--wt-water);stroke:var(--wt-water);stroke-width:1.8}
.water.back{fill-opacity:.16;stroke-opacity:.45}
.water.front{fill-opacity:.24}
.level{transform:translateY(112px)}
.drum,.clothes,.speed path{transform-origin:90px var(--cy)}
.washer{--cy:294px}.dryer{--cy:94px}

.unit[data-phase=off] .drum{opacity:.22}
.unit[data-phase=done] .g-done,.unit[data-phase=paused] .g-paused,.unit[data-phase=delay] .g-delay,.unit[data-phase=error] .g-error{opacity:1}
.unit[data-phase=done] .g-done{stroke:var(--success-color,#2e9e5b)}
.unit[data-phase=error] .g-error{stroke:var(--error-color,#d93a3a)}
.unit[data-phase=error] .glow{stroke:color-mix(in srgb,var(--error-color,#d93a3a) 45%,transparent)}
.unit[data-phase=paused] .clothes{opacity:.3}

.unit:is([data-phase=detect],[data-phase=fill],[data-phase=wash],[data-phase=rinse],[data-phase=drain],[data-phase=dry],[data-phase=cool],[data-phase=care]) .clothes{opacity:1}
.unit:is([data-phase=wash],[data-phase=rinse]) .drum{animation:rock 7s ease-in-out infinite}
.unit:is([data-phase=wash],[data-phase=rinse]) .clothes{animation:rock 7s ease-in-out infinite -.35s}
.unit:is([data-phase=wash],[data-phase=rinse],[data-phase=fill]) .bob{animation:bob 2.6s ease-in-out infinite}
.unit:is([data-phase=fill],[data-phase=wash],[data-phase=rinse],[data-phase=drain]) .water.front{animation:drift 2.4s linear infinite}
.unit:is([data-phase=fill],[data-phase=wash],[data-phase=rinse],[data-phase=drain]) .water.back{animation:drift 3.7s linear infinite reverse}
.unit[data-phase=fill] .stream{opacity:1}
.stream path{stroke-dasharray:12 9}
.unit[data-phase=fill] .stream path{animation:pour .55s linear infinite}
.unit[data-phase=wash] .bubbles{opacity:.9}
.bubbles{stroke:var(--wt-water);stroke-width:1.5}
.unit[data-phase=wash] .bubbles circle{animation:rise 2.8s ease-in infinite}
.unit[data-phase=rinse] .shower{opacity:1}
.unit[data-phase=rinse] .shower path{animation:drop 1.2s linear infinite}
.unit[data-phase=drain] :is(.swirl,.outflow){opacity:1}
.unit[data-phase=drain] .swirl{animation:sway .9s ease-in-out infinite}
.unit[data-phase=drain] .outflow path{animation:flow 1.2s linear infinite}
.outflow path:nth-child(2){animation-delay:.2s!important}.outflow path:nth-child(3){animation-delay:.4s!important}
.unit[data-phase=drain] .drum{animation:turn 9s linear infinite}
.unit[data-phase=spin] .drum{animation:turn .7s linear infinite}
.unit[data-phase=spin] :is(.speed,.fling){opacity:1}
.speed{stroke:var(--wt-water)}
.unit[data-phase=spin] .s1{animation:turn .8s linear infinite}
.unit[data-phase=spin] .s2{animation:turn .6s linear infinite}
.unit[data-phase=spin] .s3{animation:turn .45s linear infinite}
.unit[data-phase=spin] .fling path{animation:blink .72s linear infinite}
.unit[data-phase=spin]{animation:shake .16s linear infinite}
.unit:is([data-phase=detect],[data-phase=care]) :is(.drum,.clothes){animation:turn 6s linear infinite}
.unit:is([data-phase=dry],[data-phase=cool]) :is(.drum,.clothes){animation:turn 3.4s linear infinite}

.unit:is([data-phase=dry],[data-phase=cool]) .heat{opacity:1}
.heat{stroke:var(--heat,#f58a2c);stroke-width:2.2}
.heat path{stroke-dasharray:22 14;display:none}
.unit:is([data-phase=dry],[data-phase=cool]) .heat path{animation:lift 1.6s linear infinite}
.unit[data-phase=cool] .heat path{animation-duration:2.6s}
.unit:is([data-phase=dry],[data-phase=cool]) .glow{stroke:color-mix(in srgb,var(--heat,#f58a2c) var(--glow,35%),transparent);animation:breathe 2.8s ease-in-out infinite}
[data-heat="1"] .h1,[data-heat="2"] :is(.h2,.h3),[data-heat="3"] :is(.h1,.h2,.h3),[data-heat="4"] :is(.h2,.h3,.h4,.h5),[data-heat="5"] .heat path{display:inline}
[data-heat="1"] .d1,[data-heat="2"] :is(.d1,.d2),[data-heat="3"] :is(.d1,.d2,.d3),[data-heat="4"] :is(.d1,.d2,.d3,.d4),[data-heat="5"] .dots circle{fill:var(--heat);opacity:1}

@keyframes turn{to{transform:rotate(360deg)}}
@keyframes rock{0%,100%{transform:rotate(-70deg)}45%,50%{transform:rotate(150deg)}}
@keyframes bob{50%{transform:translateY(-5px)}}
@keyframes drift{to{transform:translateX(-48px)}}
@keyframes pour{to{stroke-dashoffset:-21}}
@keyframes rise{0%{transform:translateY(0);opacity:0}20%{opacity:1}85%{opacity:.8}100%{transform:translateY(-40px);opacity:0}}
@keyframes drop{0%{transform:translateY(-8px);opacity:0}20%{opacity:1}100%{transform:translateY(48px);opacity:0}}
@keyframes sway{50%{transform:translateX(4px)}}
@keyframes flow{0%,100%{opacity:.1}40%{opacity:1}}
@keyframes blink{0%{opacity:0}40%{opacity:1}100%{opacity:0}}
@keyframes shake{25%{transform:translate(.7px,-.4px)}75%{transform:translate(-.7px,.4px)}}
@keyframes lift{to{stroke-dashoffset:-36}}
@keyframes breathe{50%{stroke-opacity:.45}}
@keyframes pulse{50%{opacity:.45}}
@media (prefers-reduced-motion:reduce){*,*::before{animation:none!important;transition:none!important}}
`;

const HEAT = ["", "#f2b632", "#f59f2e", "#f5832a", "#ee6029", "#e33f2c"];
const COOL = "#3fa9d6";

/* ---------- card ---------- */

class WashTowerCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._picked = {};
    this._busy = {};
    this._hint = {};
    this._confirm = {};
    this._confirmStart = {};
    this._syncing = {};
    this._syncGap = 28000; // SmartThinQ answers from its own cache for 25 seconds after any LG request
    this._syncAt = 0;
    this._syncDone = {};
    this._levels = {};
  }

  static getStubConfig() {
    return { name: DEFAULTS.name };
  }

  static getConfigForm() {
    const ent = (name, domain) => ({ name, selector: { entity: { domain } } });
    const side = (name, title) => ({
      type: "expandable",
      name,
      title,
      schema: [
        ent("status", "sensor"), ent("remaining", "sensor"), ent("total", "sensor"), ent("operation", "select"),
        ent("device", "sensor"), ent("course", "sensor"), ent("run_state", "sensor"), ent("completed", "binary_sensor"),
      ],
    });
    const labels = {
      name: "Name",
      show_header: "Show header",
      fill_seconds: "Fill animation (seconds)",
      drain_seconds: "Drain animation (seconds)",
      start_with: "Start and resume through",
      status: "Status (LG ThinQ)",
      remaining: "Remaining time (LG ThinQ)",
      total: "Total time (LG ThinQ)",
      operation: "Operation (LG ThinQ)",
      device: "Main sensor (SmartThinQ)",
      course: "Current course (SmartThinQ)",
      run_state: "Run state (SmartThinQ)",
      completed: "Run completed (SmartThinQ)",
    };
    return {
      schema: [
        { name: "name", selector: { text: {} } },
        { name: "show_header", selector: { boolean: {} } },
        { name: "fill_seconds", selector: { number: { min: 0, max: 600, mode: "box" } } },
        { name: "drain_seconds", selector: { number: { min: 0, max: 600, mode: "box" } } },
        { name: "start_with", selector: { select: { mode: "dropdown", options: [
          { value: "smartthinq", label: "SmartThinQ first (keeps your cycle)" },
          { value: "lg_thinq", label: "LG ThinQ (faster, may run the default cycle)" },
        ] } } },
        side("washer", "Washer entities"),
        side("dryer", "Dryer entities"),
      ],
      computeLabel: (s) => labels[s.name] ?? s.title ?? s.name,
    };
  }

  getCardSize() {
    return 8;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  setConfig(config) {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    this._config = {
      ...DEFAULTS,
      ...config,
      washer: { ...DEFAULTS.washer, ...config.washer },
      dryer: { ...DEFAULTS.dryer, ...config.dryer },
    };
    this._build();
    this._render();
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    if (!this._config) return;
    if (old && old.entities === hass.entities && this._watched?.every((id) => old.states[id] === hass.states[id])) return;
    this._render();
  }

  connectedCallback() {
    this._tick = setInterval(() => this._render(), 10000);
    this._render();
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    clearTimeout(this._phaseTimer);
  }

  /* ----- entities ----- */

  _state(id) {
    if (!id) return undefined;
    this._seen?.add(id);
    return this._hass?.states[id];
  }

  /** Find a companion entity on the same device, so extras work without being configured. */
  _sibling(side, anchorId, domain, test) {
    const reg = this._hass?.entities;
    const device = reg?.[anchorId]?.device_id;
    if (!device) return undefined;
    const c = this._config;
    const key = anchorId === c[side].operation || anchorId === c[side].status ? "status" : "device";
    const shared = reg[c.washer[key]]?.device_id === reg[c.dryer[key]]?.device_id;
    return Object.keys(reg).find(
      (id) =>
        reg[id].device_id === device &&
        id.startsWith(`${domain}.`) &&
        test(id, reg[id]) &&
        (!shared || id.includes(side))
    );
  }

  _model(side) {
    const c = this._config[side];
    const status = this._state(c.status);
    const runState = this._state(c.run_state);
    const device = this._state(c.device);
    const attrs = {};
    for (const [k, v] of Object.entries(device?.attributes ?? {})) attrs[clean(k).replace(/ /g, "_")] = v;

    // LG ThinQ is pushed, so it leads. SmartThinQ fills the gaps and sharpens a plain "Running".
    const smartRaw = !missing(runState) ? runState.state : attrs.run_state;
    const smartPhase = phaseOf(smartRaw, side);
    let phase = missing(status) ? smartPhase : phaseOf(status.state, side);
    let source = missing(status) ? runState : status;
    let label = missing(status) ? smartRaw : this._hass.formatEntityState?.(status) ?? status.state;
    if (clean(status?.state) === "running" && RUNNING.includes(smartPhase)) {
      phase = smartPhase;
      source = runState ?? status;
      label = smartRaw;
    }
    const offline = missing(status) && missing(runState) && missing(device);
    const machineOff = phase === "off";
    const finished = this._state(c.completed)?.state === "on" && ["off", "standby"].includes(phase);
    if (finished) phase = "done";

    const running = RUNNING.includes(phase);
    const timed = running || phase === "paused";
    const remainE = this._state(c.remaining);
    const totalE = this._state(c.total);
    let left = null;
    let total = null;
    if (timed) {
      if (!missing(remainE)) left = minutes(remainE.state, remainE.attributes.unit_of_measurement);
      if (left === null) left = minutes(attrs.remain_time);
      if (!missing(totalE)) total = minutes(totalE.state, totalE.attributes.unit_of_measurement);
      if (!total) total = minutes(attrs.initial_time);
    }
    const progress = left !== null && total ? Math.min(1, Math.max(0, 1 - left / total)) : 0;

    // While a load runs, SmartThinQ can report "Not Selected". Use what this card sent when it started the load.
    const sent = this._recall(side, timed);
    if (sent) for (const k of ["temp_control", "dry_level", "water_temp", "spin_speed"]) if (isBlank(attrs[k]) && sent[k]) attrs[k] = sent[k];

    const courseE = this._state(c.course);
    const selectId = this._sibling(side, c.device, "select", (id) => id.endsWith("_course_selection"));
    const select = this._state(selectId);
    const course = [courseE?.state, attrs.current_course, sent?.course].find((v) => !isBlank(v)) ?? "";
    const options = (select?.attributes.options ?? c.courses ?? []).filter((o) => o !== CURRENT_COURSE);
    let picked = this._picked[side];
    if (select && !missing(select)) picked = select.state === CURRENT_COURSE ? undefined : select.state;
    if (running || machineOff) picked = undefined;

    // Remote Start has to be armed on the machine itself. null means LG does not say.
    // LG ThinQ is pushed, so when it answers, a late SmartThinQ reading doesn't count.
    const lgRemote = this._state(this._sibling(side, c.status, "binary_sensor", (id, e) => /^remote_control_enabled/.test(e.translation_key ?? "")));
    const smartRemote = this._state(this._sibling(side, c.device, "binary_sensor", (id) => id.endsWith("_remote_start")));
    const armedByLg = !missing(lgRemote);
    const remote = armedByLg ? [lgRemote.state] : [smartRemote?.state, attrs.remote_start].map(clean);
    const armed = remote.includes("on") ? true : remote.includes("off") ? false : null;

    const opE = this._state(c.operation);
    const ops = {};
    if (opE && opE.state !== "unavailable")
      for (const o of opE.attributes.options ?? []) ops[clean(o).replace(/ /g, "_")] = o;

    const switchId = this._sibling(side, c.device, "switch", (id) => id.endsWith("_power"));
    const pauseId = this._sibling(side, c.device, "button", (id) => id.endsWith("_pause"));

    // SmartThinQ polls every few minutes, so it can lag behind the machine and LG ThinQ.
    // Its cycle select only opens before a start, so a pause is judged by its own run state.
    const smartReady = phase === "paused"
      ? smartPhase === "paused" && clean(attrs.remote_start) !== "off"
      : selectId ? !missing(select) : !missing(device) && clean(attrs.remote_start) === "on";

    const timer = (kind) => this._state(this._sibling(side, c.status, "number", (id, e) => new RegExp(`^relative_hour_to_${kind}`).test(e.translation_key ?? "")));
    const starts = timer("start");
    const stops = timer("stop");
    const delayE = [starts, stops].find((e) => e && e.state !== "unavailable");
    const delay = delayE && { entity: delayE, ends: delayE === stops, hours: Number(delayE.state) || 0 };
    const cycles = this._state(this._sibling(side, c.status, "sensor", (id, e) => /^cycle_count/.test(e.translation_key ?? "")));

    const base = { side, c, smartReady, smartRaw, armedByLg, delay, cycles, attrs, phase, label, offline, machineOff, running, left, total, progress, course, options,
      select, selectId, picked, armed, ops, opE, device, since: source ? Date.parse(source.last_changed) : NaN,
      power: this._state(switchId), switchId, pauseBtn: this._state(pauseId), pauseId };
    return { ...base, ...this._visual(base) };
  }

  _memoryKey(side) {
    return `washtower-card:${this._config[side].device}`;
  }

  _remember(side, data) {
    try {
      localStorage.setItem(this._memoryKey(side), JSON.stringify({ ...data, at: Date.now() }));
    } catch { /* storage can be blocked, and the card works without it */ }
  }

  /** What was sent for the load that is running now, if this browser started it. */
  _recall(side, active) {
    try {
      const data = JSON.parse(localStorage.getItem(this._memoryKey(side)));
      if (!data) return null;
      const age = Date.now() - data.at;
      if (active && age < 8 * 3600e3) return data;
      if (age > 180e3) localStorage.removeItem(this._memoryKey(side)); // leave time for LG to report the start
    } catch { /* same as above */ }
    return null;
  }

  /** LG reports "Washing" and "Spinning" but not the fill or drain itself, so those open each stage. */
  _visual(m) {
    if (m.side === "dryer") {
      const heat = m.phase === "dry" ? heatLevel(m.attrs.temp_control, m.course) : m.phase === "cool" ? 2 : 0;
      return { look: m.phase, heat };
    }
    const { fill_seconds: fillS, drain_seconds: drainS } = this._config;
    const age = Number.isNaN(m.since) ? Infinity : Math.max(0, (Date.now() - m.since) / 1000);
    const full = m.phase === "rinse" ? 45 : 58;
    if (["wash", "rinse", "fill"].includes(m.phase)) {
      const resumed = this._resumed === m.since; // back from a pause: the tub is already full
      if (m.phase === "fill" || (age < fillS && !resumed))
        return { look: "fill", from: Math.min(1, fillS ? age / fillS : 1) * full, to: full, secs: Math.max(1, fillS - age) };
      return { look: m.phase, to: full, secs: 2 };
    }
    if (m.phase === "drain") return { look: "drain", from: Math.max(6, (1 - Math.min(1, age / (drainS || 1))) * 45), to: 6, secs: Math.max(1, drainS - age) };
    if (m.phase === "spin" && age < drainS && this._resumed !== m.since) return { look: "drain", from: (1 - age / drainS) * 45, to: 0, secs: Math.max(1, drainS - age) };
    if (m.phase === "paused") return { look: "paused" }; // water stays where it was
    return { look: m.phase, to: 0, secs: 3 };
  }

  /* ----- actions ----- */

  _say(side, text, ms = 6000) {
    delete this._confirmStart[side]; // a second tap only counts while its own warning is showing
    clearTimeout(this._hint[side]?.timer);
    this._hint[side] = { text, timer: setTimeout(() => { delete this._hint[side]; this._render(); }, ms) };
    this._render();
  }

  /** Send one command. Resolves to undefined when it worked, otherwise to the error. */
  async _send(domain, service, data) {
    const attempt = () => this._hass.callService(domain, service, data, undefined, false);
    try {
      await attempt();
      return undefined;
    } catch (err) {
      if (!isBlocked(err)) return err ?? new Error("Unknown error");
    }
    // SmartThinQ takes a new client ID after a refusal, so one retry often works. More would risk a 24 hour block.
    await new Promise((done) => setTimeout(done, 2500));
    try {
      await attempt();
      return undefined;
    } catch (err) {
      return err ?? new Error("Unknown error");
    }
  }

  /** Try commands in order until one works. `failed` replaces the raw error when LG blocks the last one. */
  async _call(side, commands, failed) {
    const before = this._model(side);
    clearTimeout(this._busy[side]?.timer);
    this._busy[side] = {
      key: `${before.phase}|${before.since}`,
      timer: setTimeout(() => { delete this._busy[side]; this._render(); }, 25000),
    };
    this._render();
    let error;
    for (const command of commands) {
      error = await this._send(...command);
      if (!error) return true;
    }
    clearTimeout(this._busy[side]?.timer);
    delete this._busy[side];
    this._say(side, isBlocked(error) || !error?.message ? failed ?? "LG refused that command. Use the machine." : error.message, 9000);
    return false;
  }

  _operation(m, option) {
    return ["select", "select_option", { entity_id: m.c.operation, option }];
  }

  _operate(m, option) {
    return this._call(m.side, [this._operation(m, option)]);
  }

  /**
   * Ask SmartThinQ for a fresh reading. One LG request covers both units, and a request made within
   * 25 seconds of the last one silently returns old data, so a second one follows once that has passed.
   */
  async _sync(side, quiet = false) {
    const say = (text) => quiet || this._say(side, text, 90000);
    const ready = () => this._model(side).smartReady;
    const first = this._model(side);
    if (first.smartReady || missing(first.device) || Date.now() - (this._syncDone[side] ?? 0) < 60000) return first;
    const ids = SIDES.map((x) => this._config[x].device).filter((id) => !missing(this._hass.states[id]));
    const until = async (time) => {
      while (Date.now() < time && !ready() && this.isConnected) await new Promise((done) => setTimeout(done, 400));
    };
    this._syncing[side] = true;
    say("Checking with SmartThinQ…");
    for (let i = 0; i < 2 && !ready() && this.isConnected; i++) {
      if (Date.now() - this._syncAt < this._syncGap) {
        say("Still checking. This can take 30 seconds…");
        await until(this._syncAt + this._syncGap);
        if (ready() || !this.isConnected) break;
      }
      this._syncAt = Date.now();
      if (await this._send("homeassistant", "update_entity", { entity_id: ids })) break;
      await until(Date.now() + 6000);
    }
    this._syncing[side] = false;
    if (!quiet) {
      clearTimeout(this._hint[side]?.timer);
      delete this._hint[side];
    }
    if (!ready()) this._syncDone[side] = Date.now();
    this._render();
    return this._model(side);
  }

  /** Say what SmartThinQ itself sees, because that is what decides whether a cycle can be sent. */
  _behind(m) {
    if (missing(m.device)) return "SmartThinQ has lost contact with LG. LG may be blocking it.";
    if (clean(m.device.state) === "off") return `SmartThinQ still shows the ${m.side} as off. LG may be slow or blocking it.`;
    if (clean(m.attrs.remote_start) !== "on") return `SmartThinQ still shows Remote Start off on the ${m.side}. Try again in a few minutes.`;
    return `SmartThinQ sees the ${m.side} as "${String(m.smartRaw ?? "unknown").replace(/_/g, " ")}", so it won't take a cycle yet.`;
  }

  _armHint(m) {
    return `Remote Start is off. Close the door and hold its button on the ${m.side} for 3 seconds.`;
  }

  _onPower(side) {
    if (this._busy[side]) return undefined;
    const m = this._model(side);
    const name = side;
    if (m.offline) return this._say(side, `The ${name} is offline.`);
    if (m.machineOff) {
      const press = `LG won't wake it. Press power on the ${name}.`;
      const wake = m.ops.wake_up ?? m.ops.power_on;
      const commands = wake ? [this._operation(m, wake)] : []; // official integration first
      if (m.power?.state === "off") commands.push(["switch", "turn_on", { entity_id: m.switchId }]);
      else if (!m.switchId && !missing(m.device)) commands.push(["smartthinq_sensors", "wake_up", { entity_id: m.c.device }]);
      return commands.length ? this._call(side, commands, press) : this._say(side, press);
    }
    // Powering off also clears Remote Start, which can only be set again at the machine.
    const active = m.running || m.phase === "paused";
    if ((active || m.armed) && !(this._confirm[side] > Date.now())) {
      this._confirm[side] = Date.now() + 7000;
      return this._say(side, active ? "Mid-cycle. Tap again to power off." : "This turns Remote Start off too. Tap again to power off.", 7000);
    }
    delete this._confirm[side];
    if (m.ops.power_off) return this._operate(m, m.ops.power_off);
    if (m.power?.state === "on") return this._call(side, [["switch", "turn_off", { entity_id: m.switchId }]]);
    return this._say(side, `LG does not offer power off for this ${name}.`);
  }

  async _onAction(side) {
    const confirmed = this._confirmStart[side] > Date.now();
    if (this._busy[side] || (this._syncing[side] && !confirmed)) return undefined;
    let m = this._model(side);
    if (m.offline) return this._say(side, `The ${side} is offline.`);
    if (m.machineOff) return this._say(side, `Turn the ${side} on and set Remote Start first.`);
    if (m.phase === "error") return this._say(side, `Clear the error on the ${side} first.`);
    if (m.running) {
      const stop = m.ops.stop ?? m.ops.pause;
      if (stop) return this._operate(m, stop);
      if (m.pauseBtn && m.pauseBtn.state !== "unavailable") return this._call(side, [["button", "press", { entity_id: m.pauseId }]]);
      return this._say(side, m.armed === false ? this._armHint(m) : `LG does not offer pause for this ${side}.`);
    }

    // LG ThinQ's start, and resume, can swap the cycle for the default one (home-assistant/core#172035).
    // SmartThinQ sends the cycle along, so it goes first, and LG ThinQ needs a second tap.
    const official = m.ops.start && !m.picked;
    if (official && (confirmed || this._config.start_with === "lg_thinq")) {
      delete this._confirmStart[side];
      return m.armed === false && m.armedByLg ? this._say(side, this._armHint(m)) : this._operate(m, m.ops.start);
    }
    if (official && !m.smartReady) return this._startWithout(m);
    m = await this._sync(side);
    if (m.running || m.machineOff || !this.isConnected) return undefined; // changed while syncing
    if (m.armed === false) return this._say(side, this._armHint(m));
    const picked = m.picked;
    if (m.smartReady || (picked && !missing(m.device))) {
      const data = { entity_id: m.c.device };
      if (picked) data.course = picked;
      const failed = picked ? `LG blocked the cycle choice. Set it and start on the ${side}.` : undefined;
      const { temp_control, dry_level, water_temp, spin_speed } = m.attrs;
      const known = Object.fromEntries(Object.entries({ temp_control, dry_level, water_temp, spin_speed }).filter(([, v]) => !isBlank(v)));
      const sent = await this._call(side, [["smartthinq_sensors", "remote_start", data]], failed);
      // A newly picked cycle brings its own settings, so only its name is certain.
      if (sent && m.phase !== "paused") this._remember(side, picked ? { course: picked } : { course: m.course, ...known });
      if (sent || picked) {
        delete this._picked[side];
        // Drop the choice after a failure, so the card never shows a cycle that will not run.
        if (!sent && !missing(m.select))
          await this._send("select", "select_option", { entity_id: m.selectId, option: CURRENT_COURSE });
        return undefined;
      }
    }
    if (!m.ops.start) return this._say(side, `LG won't start it from here. Press Start on the ${side}.`);
    return this._warnStart(m, "", 9000);
  }

  _warnStart(m, lead, ms) {
    const verb = m.phase === "paused" ? "Resume" : "Start";
    this._say(m.side, `${lead}${verb} may run the default cycle. Tap ${verb} again to go ahead.`, ms);
    this._confirmStart[m.side] = Date.now() + ms;
  }

  /** SmartThinQ is behind. Offer LG ThinQ right away, and catch up in the background. */
  async _startWithout(m) {
    const { side } = m;
    if (m.armed === false && (m.armedByLg || (await this._sync(side)).armed === false)) return this._say(side, this._armHint(m));
    this._warnStart(m, "SmartThinQ is behind, so ", 36000);
    const now = await this._sync(side, true);
    if (now.smartReady && this._confirmStart[side] && !this._busy[side])
      this._say(side, `SmartThinQ is ready. Tap ${now.phase === "paused" ? "Resume" : "Start"} to use your cycle.`, 9000);
    return undefined;
  }

  async _onCycle(side) {
    if (this._syncing[side]) return undefined;
    let m = this._model(side);
    if (m.running) return this._say(side, "The cycle can't change while it is running.");
    if (m.phase === "paused") return this._say(side, "The cycle can't change once it has started.");
    if (m.machineOff) return this._say(side, `Turn the ${side} on and set Remote Start first.`);
    if (!m.options.length) return this._say(side, "No cycle list from SmartThinQ yet.");
    m = await this._sync(side);
    if (m.running || m.machineOff || !this.isConnected) return undefined; // changed while syncing
    if (m.select && !m.smartReady)
      return this._say(side, m.armed === false ? this._armHint(m) : this._behind(m), 9000);
    if (m.armed === false) return this._say(side, this._armHint(m));
    return this._openSheet(m);
  }

  _showSheet(title, note, nodes, opener) {
    const { sheet, list, sheetTitle, note: noteEl } = this._el;
    sheetTitle.textContent = title;
    noteEl.textContent = note;
    list.replaceChildren(...nodes);
    list.scrollTop = 0;
    sheet.setAttribute("aria-label", title);
    sheet.hidden = false;
    this._opener = opener;
    sheet.querySelector("[data-close]").focus();
  }

  _closeSheet() {
    this._el.sheet.hidden = true;
    this._opener?.focus();
  }

  _option(text, pressed, run) {
    const b = document.createElement("button");
    b.textContent = text;
    if (pressed !== undefined) b.setAttribute("aria-pressed", String(pressed));
    b.addEventListener("click", run);
    return b;
  }

  _openSheet(m) {
    const current = clean(m.picked ?? m.course);
    const nodes = m.options.map((o) => this._option(o.replace(/_/g, " "), clean(o) === current, () => this._pick(m.side, o)));
    this._showSheet(`${TITLE[m.side]} cycle`, "", nodes, this._el[m.side].cycle);
  }

  _onDelay(side) {
    const m = this._model(side);
    if (!m.delay) return undefined;
    if (m.running || m.phase === "paused") return this._say(side, "A delay can only be set before the cycle starts.");
    if (m.machineOff) return this._say(side, `Turn the ${side} on and set Remote Start first.`);
    if (m.armed === false) return this._say(side, this._armHint(m));
    const { entity, ends, hours } = m.delay;
    const max = Math.min(24, Number(entity.attributes.max) || 19);
    const nodes = Array.from({ length: max }, (_, i) => i + 1).map((h) =>
      this._option(`${h} ${h === 1 ? "hour" : "hours"}`, h === hours, () => this._setDelay(side, h)));
    if (hours) nodes.unshift(this._option("No delay", false, () => this._setDelay(side, 0)));
    return this._showSheet(`${TITLE[side]}: ${ends ? "finish in" : "start in"}`,
      "LG ThinQ sets this timer and may use the default cycle. Check the machine's display after setting it.", nodes, this._el[side].delay);
  }

  async _setDelay(side, value) {
    this._closeSheet();
    const m = this._model(side);
    if (!m.delay) return;
    const id = m.delay.entity.entity_id;
    const sent = await this._call(side, [["number", "set_value", { entity_id: id, value }]]);
    clearTimeout(this._busy[side]?.timer); // a timer does not change the status, so nothing else would clear this
    delete this._busy[side];
    if (sent) this._say(side, value ? `Delay sent: ${value} h. Check the display.` : "Delay cleared.", 6000);
  }

  _onInfo(side) {
    const m = this._model(side);
    const onOff = (v) => ({ on: "Yes", off: "No" })[clean(v)] ?? String(v).replace(/_/g, " ");
    const seen = new Set();
    const rows = [["Status", this._label(m)], ["Cycle", (m.picked ?? m.course).replace(/_/g, " ")]];
    if (m.left) rows.push(["Time left", humanMinutes(m.left)], ["Finishes at", this._finish(m)]);
    if (m.total) rows.push(["Total time", humanMinutes(m.total)]);
    if (m.armed !== null && !m.offline) rows.push(["Remote Start", m.armed ? "On" : "Off"]);
    if (m.phase === "error" && !isBlank(m.attrs.error_message)) rows.push(["Error", m.attrs.error_message]);
    for (const [key, name] of DETAILS) {
      const v = m.attrs[key];
      const empty = v === undefined || v === null || (clean(v) !== "off" && isBlank(v));
      if (empty || seen.has(name)) continue;
      seen.add(name);
      rows.push([name, onOff(v)]);
    }
    if (m.device) {
      const off = clean(m.device.state) === "off";
      const seen = missing(m.device) ? "Unavailable" : off ? "Off" : `${isBlank(m.smartRaw) ? "On" : onOff(m.smartRaw)}, Remote Start ${clean(m.attrs.remote_start) === "on" ? "on" : "off"}`;
      rows.push(["SmartThinQ sees", seen]);
      const at = Date.parse(m.device.last_updated);
      if (!Number.isNaN(at)) rows.push(["SmartThinQ last changed", this._clock(at)]);
    }
    if (!missing(m.cycles)) rows.push(["Cycles run", m.cycles.state]);
    const dl = document.createElement("dl");
    for (const [name, value] of rows.filter(([, v]) => v)) {
      const row = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = name;
      dd.textContent = value;
      row.append(dt, dd);
      dl.append(row);
    }
    const more = this._option("Open history", undefined, () => { this._closeSheet(); this._moreInfo(side); });
    more.className = "wide";
    this._showSheet(TITLE[side], "", [dl, more], this._el[side].info);
  }

  _finish(m) {
    return this._clock(Date.now() + m.left * 60000);
  }

  _clock(time) {
    const { language, time_format: format } = this._hass.locale ?? {};
    const options = { hour: "numeric", minute: "2-digit" };
    if (format === "12" || format === "24") options.hour12 = format === "12";
    try {
      return new Date(time).toLocaleTimeString(language, options);
    } catch {
      return new Date(time).toLocaleTimeString([], options);
    }
  }

  async _pick(side, option) {
    this._closeSheet();
    const m = this._model(side);
    if (m.select && !missing(m.select)) {
      const error = await this._send("select", "select_option", { entity_id: m.selectId, option });
      if (error) {
        this._say(side, error.message || "LG did not accept that cycle.", 9000);
        return;
      }
    } else {
      this._picked[side] = option;
    }
    this._say(side, "Cycle set. Press Start to run it.", 4000);
  }

  _moreInfo(side) {
    const c = this._config[side];
    const entityId = missing(this._hass?.states[c.status]) ? c.device : c.status;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  /* ----- drawing ----- */

  _build() {
    const panel = (side) => `
      <section class="panel ${side}" data-panel="${side}">
        <div class="top">
          <button class="info" data-do="info"><span class="t">${TITLE[side]}</span><span class="s ellip"></span><span class="d ellip" role="status"></span></button>
          <button class="round power" data-do="power">${icon("power")}</button>
        </div>
        <div class="row"><button class="pill cycle" data-do="cycle"><span class="grow ellip"></span>${icon("chevron")}</button><button class="round delay" data-do="delay" hidden>${icon("clock")}</button></div>
        <button class="pill act" data-do="action"><span class="fill"></span><span class="ic"></span><span class="grow"></span><span class="time"></span></button>
      </section>`;
    this.shadowRoot.innerHTML = `<style>${CSS}</style>
      <ha-card>
        <div class="head"><span class="badge">${icon("tower")}</span><div><b class="ellip"></b><span class="ellip sum"></span></div></div>
        <div class="body">${towerArt()}<div class="panels">${SIDES.map(panel).join("")}</div>
          <div class="sheet" role="dialog" hidden><header><span></span><button class="round" data-close aria-label="Close">${icon("close")}</button></header><p class="note"></p><div class="list"></div></div>
        </div>
      </ha-card>`;
    const $ = (s, root = this.shadowRoot) => root.querySelector(s);
    this._el = { head: $(".head"), title: $(".head b"), sum: $(".sum"), sheet: $(".sheet"), sheetTitle: $(".sheet header span"), note: $(".note"), list: $(".list"), level: $(".level") };
    this._levels = {};
    for (const side of SIDES) {
      const p = $(`[data-panel=${side}]`);
      this._el[side] = { p, s: $(".s", p), d: $(".d", p), info: $(".info", p), delay: $(".delay", p), power: $(".power", p), cycle: $(".cycle", p), course: $(".cycle .grow", p),
        act: $(".act", p), fill: $(".fill", p), ic: $(".ic", p), verb: $(".act .grow", p), time: $(".time", p), art: $(`.unit.${side}`), led: $(`.led-${side}`) };
      const run = { info: () => this._onInfo(side), delay: () => this._onDelay(side), power: () => this._onPower(side), cycle: () => this._onCycle(side), action: () => this._onAction(side) };
      p.addEventListener("click", (e) => {
        const b = e.target.closest("[data-do]");
        if (b && this._hass) run[b.dataset.do]();
      });
    }
    const close = () => this._closeSheet();
    $("[data-close]").addEventListener("click", close);
    this._el.sheet.addEventListener("keydown", (e) => e.key === "Escape" && close());
  }

  _render() {
    if (!this._hass || !this._el || !this.isConnected) return;
    this._seen = new Set();
    const models = SIDES.map((side) => this._model(side));
    this._watched = [...this._seen];
    this._seen = null;
    const washer = models.find((m) => m.side === "washer");
    if (this._wasPaused && washer.phase !== "paused") {
      this._wasPaused = false;
      this._resumed = washer.since;
      Object.assign(washer, { from: undefined }, this._visual(washer));
    }
    models.forEach((m) => this._paint(m));

    const { head, title, sum } = this._el;
    head.hidden = this._config.show_header === false;
    title.textContent = this._config.name;
    const live = models.filter((m) => !["off", "standby"].includes(m.phase));
    sum.textContent = live.length
      ? live.map((m) => `${TITLE[m.side]} ${this._label(m).toLowerCase()}${m.left ? `, ${humanMinutes(m.left)}` : ""}`).join(" · ")
      : models.every((m) => m.offline) ? "Offline" : models.some((m) => m.phase === "standby") ? "Ready" : "Off";

    clearTimeout(this._phaseTimer);
    const next = models.filter((m) => ["fill", "drain"].includes(m.look) && m.look !== m.phase).map((m) => m.secs);
    if (next.length) this._phaseTimer = setTimeout(() => this._render(), Math.min(...next) * 1000 + 100);
  }

  _label(m) {
    if (m.offline) return "Offline";
    if (m.phase === "done") return "Done";
    if (m.phase === "off") return /sleep/.test(clean(m.label)) ? "Asleep" : "Off";
    const text = String(m.label ?? "").replace(/_/g, " ").trim();
    return text ? text[0].toUpperCase() + text.slice(1) : "Ready";
  }

  _details(m) {
    if (m.offline) return "Not responding";
    if (m.machineOff && m.phase !== "done") return "";
    if (m.armed !== null && ["standby", "done"].includes(m.phase) && !m.machineOff) return `Remote Start is ${m.armed ? "on" : "off"}`;
    const a = m.attrs;
    const parts = m.side === "washer"
      ? [!isBlank(a.water_temp) && a.water_temp, !isBlank(a.spin_speed) && `${a.spin_speed} spin`]
      : [!isBlank(a.temp_control) && `${a.temp_control} heat`, !isBlank(a.dry_level) && `${a.dry_level} dry`];
    if (m.left && m.running) parts.unshift(`Ends ${this._finish(m)}`);
    if (clean(a.door_open) === "on") parts.unshift("Door open");
    return parts.filter(Boolean).join(", ");
  }

  _paint(m) {
    const el = this._el[m.side];
    const busy = this._busy[m.side];
    if (busy && busy.key !== `${m.phase}|${m.since}`) {
      clearTimeout(busy.timer);
      delete this._busy[m.side];
      clearTimeout(this._hint[m.side]?.timer); // the command landed, so old advice no longer applies
      delete this._hint[m.side];
    }
    const hint = this._hint[m.side]?.text;
    const on = !m.machineOff && !m.offline;
    const canStart = on && m.armed !== false && m.phase !== "error";

    el.p.classList.toggle("busy", Boolean(this._busy[m.side] || this._syncing[m.side]));
    el.s.textContent = this._label(m);
    el.d.textContent = hint ?? this._details(m);
    el.d.classList.toggle("hint", Boolean(hint));
    el.d.classList.toggle("ellip", !hint);
    el.power.classList.toggle("on", on);
    el.power.setAttribute("aria-label", `Turn ${m.side} ${on ? "off" : "on"}`);

    el.course.textContent = (m.picked ?? m.course).replace(/_/g, " ") || "Cycle";
    el.cycle.setAttribute("aria-label", `${TITLE[m.side]} cycle: ${m.picked ?? (m.course || "not set")}`);
    el.cycle.setAttribute("aria-disabled", String(!(canStart && !m.running && m.phase !== "paused" && m.options.length > 0)));

    el.delay.hidden = !m.delay;
    if (m.delay) {
      el.delay.classList.toggle("set", m.delay.hours > 0 && on);
      el.delay.setAttribute("aria-label", `${TITLE[m.side]} delay${m.delay.hours ? `: ${m.delay.hours} hours` : ""}`);
      el.delay.setAttribute("aria-disabled", String(!canStart || m.running || m.phase === "paused"));
    }

    const verb = m.running ? "Pause" : m.phase === "paused" ? "Resume" : "Start";
    if (el.verb.textContent !== verb) {
      el.verb.textContent = verb;
      el.ic.innerHTML = icon(m.running ? "pause" : "play");
    }
    el.act.setAttribute("aria-disabled", String(m.running ? false : !canStart));
    el.act.classList.toggle("go", canStart && !m.running && m.phase !== "paused");
    el.time.textContent = m.left ? humanMinutes(m.left) : "";
    el.fill.style.width = `${(m.progress * 100).toFixed(1)}%`;

    el.art.dataset.phase = m.look;
    el.led.style.opacity = on ? 1 : "";
    if (m.side === "dryer") {
      el.art.dataset.heat = m.phase === "dry" || m.phase === "cool" ? m.heat : 0;
      const tone = m.phase === "cool" ? COOL : HEAT[m.heat] || HEAT[3];
      el.art.style.setProperty("--heat", tone);
      el.art.style.setProperty("--glow", `${15 + m.heat * 9}%`);
      el.p.style.setProperty("--heat", tone);
    } else {
      this._water(m);
    }
  }

  /** Move the water once per stage. The CSS transition then carries it for the time that is left. */
  _water(m) {
    if (m.to === undefined) {
      const y = getComputedStyle(this._el.level).transform;
      this._el.level.style.transition = "none";
      this._el.level.style.transform = y;
      this._levels.key = "paused";
      this._wasPaused = true;
      return;
    }
    const key = `${m.look}|${m.to}|${m.since}`;
    if (this._levels.key === key) return;
    this._levels.key = key;
    const at = (pct) => `translateY(${pct <= 0 ? 112 : (96 * (100 - pct)) / 100}px)`;
    const s = this._el.level.style;
    if (m.from !== undefined) {
      s.transition = "none";
      s.transform = at(m.from);
      this._el.level.getBoundingClientRect(); // apply the start point before animating
    }
    s.transition = `transform ${m.secs}s linear`;
    s.transform = at(m.to);
  }
}

if (!customElements.get("washtower-card")) {
  customElements.define("washtower-card", WashTowerCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "washtower-card",
    name: "WashTower Card",
    description: "Animated LG WashTower with controls, in Bubble Card style",
    preview: true,
  });
  console.info(`washtower-card ${VERSION}`);
}
