# House font

One font for all text on our videos: `ZT Nature` (Mohitaksh, 23 Dec 2026). No other font, whatever the source uses. `scripts/subs.py` sets any other name back to `ZT Nature Bold`.

Installed on the VPS in `/usr/share/fonts/truetype/zt/`. Use these names in `font` / `--font`:

- Subtitles and any longer text: `ZT Nature` Bold (`--font "ZT Nature" --bold 1`; in overlays `"font": "ZT Nature Bold"`).
- Big headings, workout text (exercise names, reps, big numbers) and single bold words (labels like PHONE, BILLS, IN-LAWS over a cartoon): `"font": "ZT Nature Black"` or `"ZT Nature ExtraBold"`.
- Lighter text when the source's is light: `ZT Nature Medium` or `ZT Nature SemiBold`.

Writing your own `.ass` file instead of using `subs.py`: call the weights `ZTNature-Medium`, `ZTNature-SemiBold`, `ZTNature-Bold`, `ZTNature-ExtraBold` or `ZTNature-Black`, with bold off. The names with spaces only work through `subs.py`; elsewhere they come out in DejaVu Sans.

Match the source with size, weight, case, colour and spacing, not with another font.

Borders: none on heavy weights or workout text; 2-3 px (max 5) only when the source's text has one.
