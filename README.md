# WashTower Card

An animated Home Assistant dashboard card for the LG WashTower, in the style of Bubble Card. It works with the LG ThinQ and SmartThinQ LGE Sensors integrations.

## Install with HACS
1. In HACS, open the three-dot menu > Custom repositories.
2. Paste this repository's URL, choose the type **Dashboard**, and add it.
3. Open WashTower Card in HACS and download it, then refresh your browser.
4. Edit your dashboard and add "WashTower Card", or a Manual card with:

```yaml
type: custom:washtower-card
```

If your entity names differ from the defaults, set them in the card editor.

## Options
```yaml
type: custom:washtower-card
name: WashTower
show_header: true
fill_seconds: 90    # how long the filling animation opens each wash or rinse
drain_seconds: 60   # how long the draining animation opens each spin
washer:             # any entity can be overridden, for washer or dryer
  status: sensor.washer_current_status
dryer:
  device: sensor.laundry_washtower
```

Colours follow your theme and Bubble Card variables (`--bubble-main-background-color`, `--bubble-icon-background-color`, `--bubble-border-radius`). Set `--washtower-water-color` to change the blue.

## What each control uses
| Control | Sent through |
|---|---|
| Start, resume | SmartThinQ `remote_start`, which keeps your cycle. If that fails, LG ThinQ after a second tap, which may run the default cycle |
| Pause | LG ThinQ operation select |
| Cycle list | SmartThinQ "Course selection" select, found automatically on the same device |
| Power | LG ThinQ operation select first, then the SmartThinQ power switch |

Starting and choosing a cycle need Remote Start switched on at the machine.

| Cycle list | SmartThinQ "Course selection" select, found automatically on the same device |
| Power | LG ThinQ operation select, or the SmartThinQ power switch or `wake_up` action |

Starting and choosing a cycle need Remote Start switched on at the machine.
