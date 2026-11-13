# Saved floating/glass hero

Saved November 10, 2026. This is the complete 15-image bouncing hero concept, set aside for later visual refinements.
The active app uses the earlier six-image orbiting hero.

This version includes varied continuous paths, edge reflections, subtle rotation, a feathered indigo glass text layer,
responsive sizing, device/site reduced-motion support, and suspension outside the viewport or in hidden tabs.
It uses fifteen tiles drawn from the six subject photos included in `src/assets/subjects.webp`.

## Files

The six source files are stored under their original `src/` paths with a `.txt` suffix.
This keeps them out of the active build, lint inputs, and test discovery while preserving their exact contents.

## Restore later

1. Save the then-current active hero before replacing it.
2. Copy each archived source file into `frontend/src/` at the matching path, removing only its final `.txt` suffix.
3. In `frontend/src/App.jsx`, change `<SubjectHero />` to `<SubjectHero reducedMotion={motion.reduced} />`.
4. In `frontend/src/hooks/useMotionPreference.js`, include `reduced` in the hook's returned object, alongside `preference`, `systemReduced`, `storageAvailable`, and `changePreference`.
5. Keep the current shared `src/assets/subjects.webp`, or restore the included copy if the shared artwork has changed.
6. Run the frontend tests and production build, then review motion, glass readability, and phone layouts.

The saved version passed 73 tests, a production build, browser checks across desktop/tablet/phone layouts in both themes,
and sampled text-background contrast checks before it was archived. Recheck after restoring against future app changes.
