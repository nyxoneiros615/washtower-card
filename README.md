# WashTower Card

An animated Home Assistant dashboard card for the LG WashTower, with a look inspired by [Bubble Card](https://github.com/Clooos/Bubble-Card) by Clooos. It shows what the washer and dryer are doing, and lets you start, pause and choose a cycle as far as LG allows.

![The card moving through filling, washing, rinsing, draining and spinning, with the dryer heating and cooling](https://raw.githubusercontent.com/nyxoneiros615/washtower-card/main/images/demo.gif)

*All images use sample data. Your cycles, settings and buttons depend on your machine.*

## Before you install

**You need all of this:**
- An LG WashTower connected to LG's ThinQ app.
- The official [LG ThinQ](https://www.home-assistant.io/integrations/lg_thinq/) integration, for live status, time left, pause and power.
- The community [SmartThinQ LGE Sensors](https://github.com/ollo69/ha-smartthinq-sensors) integration, for the cycle list, for starting a chosen cycle, and for temperature, spin and dry level.

> [!WARNING]
> **SmartThinQ LGE Sensors uses an unofficial LG service, and LG has started blocking it.** Its authors warn that polling too often can get your account blocked for 24 hours. Keep its default 5 minute interval. If LG blocks it, choosing a cycle stops working. This card can't prevent that.

> [!IMPORTANT]
> **Remote Start has to be turned on at the machine, for each load.** LG turns it off when you power the machine off or open the door, and Home Assistant can't turn it back on. Without it, the card shows status but can't start anything.

## What it can and can't do

| You want to | Does it work? |
|---|---|
| See status, time left and finish time | Yes |
| Start, pause and resume | Yes, with Remote Start on |
| Choose a cycle | Yes, with Remote Start on and before the load starts |
| Power off | Yes, but this also turns Remote Start off |
| Power on | Only if the machine is asleep. If it is fully off, you may have to press its power button |
| Delay the start or finish | Only if LG ThinQ provides a delay control for your machine |
| Turn on Remote Start | No, only at the machine |
| Set drying time, temperature, dry level, spin or water temperature | No. Neither integration offers a control for them |

**Good to know**
- **Some of the animation is estimated.** LG usually doesn't report filling or draining, so the card shows filling at the start of each wash and rinse, and draining at the start of each spin. If the dryer doesn't report its temperature, the heat level is a guess from the cycle name.
- **Settings can disappear mid-load.** SmartThinQ may stop reporting the cycle, temperature and dry level while a load runs. The card remembers what it knew for loads you start from it, in that browser only.
- **The wrong cycle is possible with LG ThinQ's own start.** [Owners report](https://github.com/home-assistant/core/issues/172035) that it can run the default cycle instead of yours. The card starts through SmartThinQ first, and asks for a second tap before using LG ThinQ's start. The delay timer also goes through LG ThinQ, so check the machine's display after setting one.
- **SmartThinQ can be a few minutes behind.** Status, time left, pause, power and delay use LG ThinQ, so they aren't affected. Tapping Cycle makes SmartThinQ check again, which can take about 30 seconds.
- **It needs the internet.** Both integrations go through LG's cloud.
- **It is in English only.** With SmartThinQ set to another language, some statuses may not be recognised.

## Tested on

This is a new card, developed with one machine: an LG **WKEX200HGA**.

- **Confirmed on that machine:** installing through HACS, live status and time left, and opening the cycle list with Remote Start on.
- **Not yet confirmed on a real machine:** starting a cycle picked on the card, the delay timer, waking the machine, resuming a paused load, and what happens when LG blocks a command.

Other models may use different status names. If something looks wrong, [open an issue](https://github.com/nyxoneiros615/washtower-card/issues) with your model number and the state and attributes of the entities involved, from Developer Tools > States. Remove anything private first, such as serial numbers.

## A closer look

Ready to start, choosing a cycle, and the warning before a power-off that would clear Remote Start:

![Three views: both units ready, the washer's cycle list, and the power-off warning](https://raw.githubusercontent.com/nyxoneiros615/washtower-card/main/images/controls.png)

It follows your theme, light or dark:

![The card in a light theme and a dark theme](https://raw.githubusercontent.com/nyxoneiros615/washtower-card/main/images/themes.png)

## Install with HACS

1. Set up both integrations listed above, and check that their entities appear in Home Assistant.
2. In HACS, open the three-dot menu > Custom repositories. Paste `https://github.com/nyxoneiros615/washtower-card`, choose the type **Dashboard**, and add it.
3. Open WashTower Card in HACS, download it, and refresh your browser.
4. Edit your dashboard and add "WashTower Card", or a Manual card with:

```yaml
type: custom:washtower-card
```

5. **Check the entities.** The defaults match one particular setup, so yours are probably named differently. Set them in the card editor or as shown below.

## Set your entities

These are the defaults. Include only the ones you need to change.

```yaml
type: custom:washtower-card
washer:
  # LG ThinQ
  status: sensor.washer_current_status
  remaining: sensor.washer_remaining_time
  total: sensor.washer_total_time
  operation: select.washer_operation
  # SmartThinQ LGE Sensors
  device: sensor.laundry_washer
  course: sensor.laundry_washer_current_course
  run_state: sensor.laundry_washer_run_state
  completed: binary_sensor.laundry_washer_run_completed
dryer:
  # LG ThinQ
  status: sensor.laundry_dryer_current_status
  remaining: sensor.laundry_dryer_remaining_time
  total: sensor.laundry_dryer_total_time
  operation: select.laundry_dryer_operation
  # SmartThinQ LGE Sensors
  device: sensor.laundry_washtower
  course: sensor.laundry_washtower_current_course
  run_state: sensor.laundry_washtower_run_state
  completed: binary_sensor.laundry_washtower_run_completed
```

The cycle list, power switch, delay timer and Remote Start status are found automatically on the same devices.

## Other options

| Option | Default | What it does |
|---|---|---|
| `name` | `WashTower` | Title at the top of the card |
| `show_header` | `true` | Shows or hides the title bar |
| `fill_seconds` | `90` | How long the filling animation lasts |
| `drain_seconds` | `60` | How long the draining animation lasts |
| `start_with` | `smartthinq` | `lg_thinq` always starts through the official integration. It doesn't wait or warn, but may run the default cycle. A cycle picked on the card still goes through SmartThinQ |

Colours follow your theme and these Bubble Card variables: `--bubble-main-background-color`, `--bubble-icon-background-color` and `--bubble-border-radius`. Set `--washtower-water-color` to change the blue.

Tap "Washer" or "Dryer" on the card to see every reading your machine reports.

## If something doesn't work

| What you see | What to do |
|---|---|
| "Remote Start is off" | Close the door and hold the Remote button on the machine for 3 seconds |
| "SmartThinQ still shows the dryer as off" or "Remote Start off" | SmartThinQ is behind, or LG is blocking it. Wait a few minutes and try again. If it continues, check Settings > System > Logs for `smartthinq_sensors`, and use the machine or LG's app meanwhile |
| "SmartThinQ has lost contact with LG" | Check the SmartThinQ integration under Settings > Devices & services. LG's block can last up to 24 hours |
| "LG blocked the cycle choice" | Set the cycle and press Start on the machine. LG's block can last up to 24 hours |
| "LG won't wake it" | Press the power button on the machine |
| "Offline" | Check the entity names in the card, then check that both integrations are working |
| No clock button | LG ThinQ doesn't provide a delay control for that unit |

## How each control is sent

| Control | Sent through |
|---|---|
| Start, resume | SmartThinQ `remote_start`. If that is behind or fails, LG ThinQ after a second tap |
| Pause | LG ThinQ operation select |
| Cycle | SmartThinQ "Course selection" select |
| Delay | LG ThinQ "Delayed start" or "Delayed end" number |
| Power | LG ThinQ operation select, then the SmartThinQ power switch |

## Credits

- **[Bubble Card](https://github.com/Clooos/Bubble-Card) by [Clooos](https://github.com/Clooos)** inspired the look of this card: the rounded pills, round icon buttons and overall layout. This card is written separately and doesn't include Bubble Card's code, but it reads the same theme variables so the two match. If you like this style, go and see the original.
- **[SmartThinQ LGE Sensors](https://github.com/ollo69/ha-smartthinq-sensors) by [ollo69](https://github.com/ollo69)** makes choosing a cycle possible.

This is an independent project. It is not made or endorsed by LG, Home Assistant, or the authors of Bubble Card or SmartThinQ LGE Sensors.
