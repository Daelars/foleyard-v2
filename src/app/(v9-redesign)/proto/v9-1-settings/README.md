# v9.1 · settings, v8 in dotlight

`/p/foleyard/v9-1-settings` — v8's settings dialog, ported to dotlight.

## What this is

`../../v8-redesign/settings.tsx` and `v8-settings.css` are the design, held under
measurement: the 768px frame with a 720px cap and a 14px radius, the head (name,
version, live status pill, close), the inset tab strip, the 18px tab title and
its line, the 28px block heads with their state at the right, the 44px hairline
rows, one card per extension with the 46px sub-indent, the choice cards, the
About identity card. Copy, order, defaults and behaviour are v8's.

## Allowed, forbidden, and what was chosen

"Port exactly, change only materials" is undecidable where v8's look *is* a
material. The split:

**Allowed (material only)**

| Thing | v8 | here |
| --- | --- | --- |
| Colours | `--fy-*` | `--dl-*` inside the frame. Three exceptions, all named: the contrast floor `#83838b` on `.v8d-set`, a `white` in one `color-mix`, and — outside the frame — the scrim (`#000 62%`) and the tooltip shadow (`rgb(0 0 0 / .6)`) in `v8d.css` |
| Glyphs | lucide | dotlight `Icon`, plus five inline 13–15px strokes it lacks (tag, pencil, monitor, sliders, keycap) |
| Controls | hand-rolled | `Switch`, `Button`, `TextField`, `SegmentedControl`, `Kbd`, `DotSlider` |
| Accent tinting (block glyphs, About tile) | app accent | `--dl-fill` / `--dl-text-4` — dotlight has no accent |
| Status pill | bespoke 30px | rebuilt on tokens: a dull dot that lights only while scanning |
| The Switch | flat pill | the kit's glowing capsule — the one material that outshouts v8; it stays because the kit is the material |

**Forbidden (these are the design, not the material)**

- **State colour.** Red for an error or a destructive answer (raw `--dl-red`,
  5:1), green for verified — including granted permissions, which are green mono
  text without v8's filled pills — yellow for what needs attention.
- **The 18px tab title**, outside the kit's scale, because 15 made it tie with
  the dialog's own title.
- **Affordances.** The shortcut is a keycap (a 40×20 `Kbd` inside a bare 64px button,
  mono, ringed while capturing); the selected choice card is a lighter ring; the
  trash reddens under the pointer; the validation line is red or green.
- **Mono for data**: version line, paths, counts, permission identifiers, range
  marks.

## Rounds 1 and 2

Three reviewers (GLM 5.3, DeepSeek V4 Pro in round 1; GLM 5.3 and DeepSeek V4.1
Flash twice in round 2) scored this 6.5–8.5 across the two rounds. Round 1 found:
horizontal body scroll (from `data-tip` pseudo-elements widening scroll width), a
red focus halo, the 15px title, a keycap reduced to text, a grey validation line,
a non-red destructive card, a hand-rolled select, a dead stylesheet, and a README
claiming parity it lacked.

Round 2 verified those and found what the fixes broke — all now fixed:

- The kit's `SegmentedControl` has no `disabled`, so select settings stayed live
  on a disabled extension. Now wrapped `inert` **and** guarded in `onChange`;
  measured: switch Make Pack off, the control reports `inert`, a click leaves its
  value at "Folder".
- The keycap painted twice (soft button + `Kbd`): the button is bare, the key is
  the `Kbd`, mono, and capturing fills the button and rings it in `--dl-focus`.
- Two reds for one state: the danger card is raw `--dl-red` now, matching the
  validation line.
- Denied permission chips drew a solid edge under a dashed one. Both states now\n  carry one real 1px border — transparent for granted, dashed yellow for denied —\n  so a denied chip is not 1px wider than a granted one.
- The tab focus ring was clipped 1px by the strip's padding.
- `overflow-x: hidden` on the body was removed: it hid the evidence rather than
  preventing anything, and the cause (`data-tip`) is gone.
- The faint floor is declared twice on purpose — `:root` in `v8d.css` for the\n  rest of the route, `.v8d-set` for the dialog — and both say so.\n- With the dialog's raised faint tier, disabled buttons read as merely quiet;
  they now step back on opacity.
- Tooltips: the dialog's own controls use `title` (as v8 does). The shared
  `ConfirmInline` and the rest of the route still use `data-tip` — this dialog is
  therefore the one place with OS tooltips.

## Measured (1440×900)

| Tab | Frame | Horizontal overflow | Vertical overflow (v8) |
| --- | --- | --- | --- |
| Library | 768×720 | 0 | 50 (41) |
| Collections & Tags | 768×720 | 0 | 826 (scrolls) |
| Extensions | 768×720 | 0 | 1638 (1664) |
| Appearance | 768×378 | 0 | 0 (frame 373 tall) |
| Customisation | 768×717 | 0 | 0 (13) |
| About | 768×449 | 0 | 0 (frame 444 tall) |

Frame and overflow are separate columns on purpose: v8's Appearance and About
shrink to content, so their numbers are frame heights, not overflow.

The three long tabs scroll in v8 too — the extensions wall is v8's own design,
not a regression.

## Routes

`?settings=library|metadata|extensions|appearance|customisation|about`.
