# House fonts

Installed on the VPS in `/usr/share/fonts/truetype/zt/` (use these family names in `font` / `--font`):

| Name | Look |
|---|---|
| `ZT Nature` (Medium, SemiBold, Bold, ExtraBold, Black) | clean sans, default for subtitles |
| `Franie Black` | heavy geometric sans, titles that must hit |
| `Dx Monstral` | bold display sans |
| `Monigue` | tall condensed bold, numbers and short titles |
| `Superbusy Activity` | playful, always in caps (needs about 1.3x the size of the others) |
| `ZT Formom` | elegant serif: only when the source's titles are an elegant serif |

Approved (14 Dec 2026):
- `Dx Monstral`: big headings and all workout text (exercise names, reps, big numbers).
- `Franie Black`: single bold words (labels like PHONE, BILLS, IN-LAWS over a cartoon).
- `ZT Nature` Bold: subtitles and any longer text (`--font "ZT Nature" --bold 1`; in overlays `"font": "ZT Nature Bold"`).
- `Superbusy Activity` (caps) and `Monigue` are allowed when the source's style calls for them; `ZT Formom` only for an elegant serif source.

Borders: none on heavy fonts or workout text; 2-3 px (max 5) only when the source's text has one.
