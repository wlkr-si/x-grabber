---
version: alpha
name: X Grabber
description: Photo controls that fit alongside X’s post actions.
colors:
  xg-grey: "rgb(113, 118, 123)"
  xg-strong: "rgb(29, 155, 240)"
typography:
  xg-font:
    fontFamily: "-apple-system, system-ui, sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 16px
spacing:
  gap: 8px
---

## Overview

X Grabber puts one-click gallery actions on the post they affect. The controls follow X’s visual language and leave the photos unobstructed.

## Colors

Read the resting color from X’s action icons and the hover and focus color from the post text. Use the fallback colors only when the page provides none. Keep the focus ring blue across light, dim and dark themes.

## Typography

Match the font of X’s action labels. Use tabular digits so progress counts stay aligned.

## Layout

Show the controls only on posts with two or more photos of their own. Leave X’s action bar untouched on every other post.

Keep Save, ZIP and Copy together, in that order. Measure the space between visible actions. When the row lacks room for the minimum gap, move the whole group to its own line below X’s controls and align it to the end.

## Components

- Show a line icon and a text label for each action at rest. Keep labels visible in narrow windows.
- Reserve enough space for progress and result states. ZIP and Copy can replace the icon and label with a single status word.
- Include the author and photo count in the tooltip and accessible name. Keep clicks and keystrokes inside the control.
- Show **Saved** when Chrome confirms every file. Show **Started** when Chrome receives the ZIP. Report partial results with a count.
- Keep the extension icon legible at toolbar size with a dark stack and a download arrow on gold.

## Do's and Don'ts

- Keep the layout clear without added helper text.
- Avoid ticket-style notches and dashed perforation dividers.
