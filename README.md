# WashTower Card

An animated Home Assistant dashboard card for the LG WashTower, with a look inspired by [Bubble Card](https://github.com/Clooos/Bubble-Card) by Clooos. It shows what the washer and dryer are doing, and lets you start, pause, delay and power them as far as LG allows. It uses only Home Assistant's official LG ThinQ integration.

![The card moving through filling, washing, rinsing, draining and spinning, with the dryer drying and cooling](https://raw.githubusercontent.com/nyxoneiros615/washtower-card/main/images/demo.gif)

*All images use sample data. Your readings and buttons depend on your machine.*

## Before you install

**You need:**
- An LG WashTower connected to LG's ThinQ app.
- The official [LG ThinQ](https://www.home-assistant.io/integrations/lg_thinq/) integration, set up in Home Assistant.

> [!IMPORTANT]
> **Remote Start has to be turned on at the machine, for each load.** LG turns it off when you power the machine off or open the door, and Home Assistant can't turn it back on. Without it, the card shows status but can't start anything.

> [!WARNING]
> **Start may run the default cycle instead of the one on the dial.** [Owners report this](https://github.com/home-assistant/core/issues/172035) with LG ThinQ's start command, on washers and dryers. The card asks for a second tap before it starts or resumes a load. Try it with a small load first. If your machine keeps your cycle, you can turn the question off with `confirm_start: false`.

## What it can and can't do

| You want to | Does it work? |
|---|---|
| See status, time left and finish time | Yes |
| See when the last load finished, energy use and cycles run | Yes, if LG ThinQ reports them for your machine |
| Start and resume | Yes, with Remote Start on, but see the warning above |
| Pause | Yes |
| Power off | Yes, but this also turns Remote Start off |
| Power on | The card sends the command, but LG may refuse it. Then use the machine's power button |
| Delay the start or finish | Only if LG ThinQ provides a delay control. The tested machine has one for the washer and none for the dryer |
| Choose or see the cycle | No. Set it on the machine or in LG's app |
| See or set temperature, spin speed or dry level | No. LG ThinQ doesn't provide them |
| Turn on Remote Start | No, only at the machine |

**Good to know**
- **Some of the animation is estimated.** LG often doesn't report filling or draining, so the card shows filling at the start of each wash and rinse, and draining at the start of each spin.
- **The dryer's heat waves only mean that it is drying.** They don't show the temperature.
- **It needs the internet.** LG ThinQ goes through LG's cloud.
- **The card's own text is in English only.**

## Tested on

This is a new card, developed with one machine: an LG **WKEX200HGA**.

- **Confirmed on that machine:** installing through HACS, live status and time left. The entities and status names the card expects match that machine.
- **Not yet confirmed on a real machine:** starting and resuming, whether Start keeps the dial's cycle, the delay timer, and power on. These have only been tested with sample data.

Other models may use different status names. If something looks wrong, [open an issue](https://github.com/nyxoneiros615/washtower-card/issues) with your model number and the state and attributes of the entities involved, from Developer Tools > States. Remove anything private first, such as serial numbers.

## A closer look

Ready to start, the details you get by tapping "Washer" or "Dryer", and the warning before a power-off that would clear Remote Start:

![Three views: both units ready, the washer's details, and the power-off warning](https://raw.githubusercontent.com/nyxoneiros615/washtower-card/main/images/controls.png)

It follows your theme, light or dark:

![The card in a light theme and a dark theme](https://raw.githubusercontent.com/nyxoneiros615/washtower-card/main/images/themes.png)

## Install with HACS

1. Set up the LG ThinQ integration, and check that its entities appear in Home Assistant.
2. In HACS, open the three-dot menu > Custom repositories. Paste `https://github.com/nyxoneiros615/washtower-card`, choose the type **Dashboard**, and add it.
3. Open WashTower Card in HACS, download it, and refresh your browser.
4. Edit your dashboard and add "WashTower Card", or a Manual card with:

```yaml
type: custom:washtower-card
```

5. **Check the entities.** The defaults match one particular setup, so yours may be named differently. Set them in the card editor or as shown below.

## Update

1. In HACS, open WashTower Card and download the new version. If it isn't offered yet, choose **Update information** from the three-dot menu.
2. **Do a hard refresh**, because browsers often keep the old card: Ctrl+Shift+R, or Cmd+Shift+R on a Mac. In the phone app, reset the frontend cache in the app's settings.

**Coming from version 1?** Version 2 no longer uses SmartThinQ LGE Sensors, so choosing a cycle and the temperature, spin and dry level readings are gone. Your existing card keeps working. The old settings `device`, `course`, `run_state`, `completed` and `start_with` are ignored, and you can delete them.

## Set your entities

These are the defaults. Include only the ones you need to change.

```yaml
type: custom:washtower-card
washer:
  status: sensor.washer_current_status
  remaining: sensor.washer_remaining_time
  total: sensor.washer_total_time
  operation: select.washer_operation
dryer:
  status: sensor.laundry_dryer_current_status
  remaining: sensor.laundry_dryer_remaining_time
  total: sensor.laundry_dryer_total_time
  operation: select.laundry_dryer_operation
```

Remote Start, the delay timer, energy use, cycles run, notices and errors are found automatically on the same device as `status`.

## Other options

| Option | Default | What it does |
|---|---|---|
| `name` | `WashTower` | Title at the top of the card |
| `show_header` | `true` | Shows or hides the title bar |
| `show_stats` | `true` | Shows up to three readings for each unit, such as the last load, energy use and cycles run |
| `fill_seconds` | `90` | How long the filling animation lasts |
| `drain_seconds` | `60` | How long the draining animation lasts |
| `confirm_start` | `true` | Asks for a second tap before Start and Resume, because LG may run its default cycle |

Colours follow your theme and these Bubble Card variables: `--bubble-main-background-color`, `--bubble-icon-background-color` and `--bubble-border-radius`. Set `--washtower-water-color` to change the blue.

## If something doesn't work

| What you see | What to do |
|---|---|
| "Remote Start is off" | Close the door and hold the Remote button on the machine for 3 seconds |
| "LG may run its default cycle, not yours" | Tap again to go ahead, or press Start on the machine to be sure of your cycle |
| "LG won't turn it on" | Press the power button on the machine |
| "Offline" | Check the entity names in the card, then check the LG ThinQ integration under Settings > Devices & services |
| Any message that mentions SmartThinQ | Your browser still has version 1. Do a hard refresh |
| No clock button | It only shows before a load starts, and only if LG ThinQ has a delay control for that unit |

## Credits

- **[Bubble Card](https://github.com/Clooos/Bubble-Card) by [Clooos](https://github.com/Clooos)** inspired the look of this card: the rounded pills, round icon buttons and overall layout. This card is written separately and doesn't include Bubble Card's code, but it reads the same theme variables so the two match. If you like this style, go and see the original.

This is an independent project. It is not made or endorsed by LG, Home Assistant, or the author of Bubble Card.
