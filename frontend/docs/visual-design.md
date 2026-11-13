# StudyCircle shape guidelines

The interface mixes rectangular structure with modestly rounded interactive surfaces.
Corner shape identifies a component's role; it does not imply that a rounder shape is more usable.

## Shared tokens

Tokens live in `src/index.css` and work in both light and dark appearance.

| Role | Value | Use |
| --- | --- | --- |
| `--radius-none` | 0px | Hero and introduction banners, attached booking drawer, list rows, view switches |
| `--radius-detail` | 2px | Small status labels, counts, and supporting tags |
| `--radius-control` | 4px | Buttons, course shortcuts, inputs, selects, removable selections |
| `--radius-card` | 8px | Tutor/course/session cards, form containers, notices, compact school results |
| `--radius-overlay` | 12px | Filter panel, main search boxes, floating menus and search suggestions; exposed top corners of the mobile filter sheet |
| `--radius-circle` | 50% | People avatars, approval marks, status dots, and progress/status symbols |

## Placement decisions

- Square hero and application banners provide strong rectangular anchors.
- The filter sidebar and mobile filter button use 12px corners, matching the main tutor and course search boxes. These are deliberate softer exceptions to the rectangular page structure.
- Tutor, course, and session cards have 8px corners so independent records remain recognizable as cards.
- Controls use compact 4px corners; course filters remain buttons with pressed states, not navigation tabs.
- Booking topics, time choices, and nested tutor details use straight dividers instead of repeated small cards.
  Checkboxes/radios and selected fills retain explicit selection feedback. Topic choices keep their existing responsive columns.
- About/available-session views and My sessions views use square controls with an active underline.
  Their existing button semantics and behavior remain unchanged.
- Full-height booking drawers have square edges where they meet the viewport. The mobile filter sheet rounds only its exposed top corners.
- School selector input and disclosure button share a single rectangular outline: their meeting edges are square.
- Tutor avatars are circular consistently across cards, profiles, search, and My sessions.
- Decorative subject pictures orbit in two groups beside the text; decorative artwork is separate from the control shape scale. The floating/glass concept is archived for later.

Keep focus outlines, readable labels, selected states, and touch target sizes when adjusting corners.
Native radio buttons and checkboxes retain browser behavior. Do not use a global `* { border-radius: ... }` rule.
Prefer these role tokens in each component's own stylesheet rather than layering another global override.

## Active subject hero

The earlier six-photo orbit is restored: two groups of three subject photos move beside the stationary text.
The hero retains its 190px desktop / 202px phone height, square outer corners, and search directly below.
The existing device and site reduced-motion settings continue to show a still layout.

## Saved floating/glass hero

The 15-image bouncing hero with feathered glass is saved in [design-archive/floating-glass-hero](design-archive/floating-glass-hero/README.md).
The archive includes the exact component, styling, subject data, animation hook, physics helpers/tests, shared artwork, and restoration instructions.
It is reserved for later design work and is not part of the active app.

## Tutor search behavior

Results filter as the learner types. Suggestions can be clicked or tapped, or selected with arrow keys and Enter.
The separate Search button is removed because filtering already happens immediately.
Enter without a highlighted suggestion dismisses the suggestions while keeping the typed query and its results.
The input requests a Search key on mobile keyboards, retains its accessible name/instructions, and keeps a 44px minimum field height.
The clear control remains available and returns focus to the input.

## Research and rationale

Reviewed November 10, 2026. These sources provide design-system guidance, not evidence that one radius universally improves retention.
The specific values and placements above are StudyCircle design choices informed by that guidance and the requested rectangular direction.

- [Microsoft Fluent: Shapes](https://fluent2.microsoft.design/shapes/): distinguishes rectangular components, circular people representations, and pill-shaped paths/tags; uses different corner scales by component role.
- [Atlassian: Radius](https://atlassian.design/foundations/radius/): separates detail, interactive, containment, and large-overlay radius roles; emphasizes reusable tokens and corresponding focus shapes.
- [Microsoft: Geometry in Windows](https://learn.microsoft.com/en-us/windows/apps/design/signature-experiences/geometry): uses 0px at contacting edges and 4px/8px for controls/overlays, and avoids rounding where adjoining controls meet.
- [Google: Material 3 shapes](https://developer.android.com/develop/ui/compose/designsystems/material3#shapes): treats shape as a scale that communicates component identity, state, and brand. Its larger radii are an alternative, not a requirement for this web app.
- [IBM Carbon: Content switcher](https://www.carbondesignsystem.com/building-blocks/core/components/content-switcher/guidelines): distinguishes switching nearby views from general navigation; selection and focus must remain apparent.
- [GOV.UK: Checkboxes](https://design-system.service.gov.uk/components/checkboxes/): supports visible native controls to the left of labels, meaningful fieldset/legend grouping, and explicit multi-selection guidance.
- [W3C: Target Size Minimum](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum): explains target dimensions and spacing, including how rounded geometry affects the usable target area. Changing corners does not justify shrinking controls.

Visual checks should cover discovery, course browsing, booking, My sessions, tutor application, menus, and mobile filters in light and dark appearances.
