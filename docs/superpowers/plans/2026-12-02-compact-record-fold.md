# Compact record folding

Approved behavior: distinguish expansion threshold from collapsed preview. Keep modest overshoot visible; text and mixed records share a compact preview, even if an image is cut. Image-only records remain unfolded. No changes to scratchpad.

1. Restore six-body-line compact preview (legacy native source used lineLimit(6)). Allow three body lines beyond existing text/mixed thresholds before folding. Measure actual rendered height, not source length. Web/Electron retain 450/675px bases; native retains its responsive reading-height base and 1.5 multiplier. Dynamic font metrics scale preview and allowance.
2. Web/Electron: replace caption/whole-image exception with a single whole-record clip. Measure natural content height independently of clip. Add bottom gradient only for collapsed overflowing records; retain keyboard reveal and search expansion.
3. Native: measure the complete text/image stack before applying one preview frame/mask; image-only bypass. Keep expand/collapse callbacks and search reveal. Full image row measurement must continue while clipped.
4. Verify threshold boundaries, equal text/mixed preview, images bypass, expansion/collapse, responsive remeasure, image load, search/focus visibility. Run shared frontend build and native compile; capture light/dark Web/Electron fixture and native screenshots if existing simulator is available. Do not interfere with other simulator work.
5. Local scoped commits; do not deploy or TF without a new request.
