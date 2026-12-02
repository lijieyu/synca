# Note statistics policy v1

Scope of this change: define a reusable counting policy, retain the supplied Joyspace observations, and establish executable regressions. The bottom-right counter/menu, persistence and editor selection-event wiring are a separate UI implementation step; this change does not claim that UI is complete.

## Evidence boundary

`tests/fixtures/text-statistics/joyspace-observed.json` is the user's supplied experiment, preserved verbatim. Count arrays are words / characters without spaces / characters with spaces. Baseline was 6/6/6; samples are measured deltas. No new Joyspace test was performed here.

Confirmed within these samples:
- Characters behave like Unicode code points: 😀=1, 👍🏽=2, family ZWJ=7, flag=2, é=1, decomposed e+accent=2. They are neither UTF-16 length nor visible-grapheme counts.
- ASCII and full-width spaces are excluded only in the no-spaces metric. Paragraph boundaries add no characters.
- Formatting does not add text; links count displayed labels; the tested image contributes zero; table cells contribute visible text.
- Selected/total use the currently chosen metric.

Not established:
- Joyspace's complete word-count algorithm, including arbitrary punctuation, scripts, URLs, combining sequences and emoji. Observations are examples, not its specification.
- The Shift+Enter attempt did not create a real soft break. Its row remains in the raw evidence but is excluded from cross-product compatibility assertions.
- Tabs, NBSP/other Unicode whitespace, invisible controls, normalization policy, invalid UTF-16, and exhaustive Unicode coverage were not tested in Joyspace.
- Full event behavior (IME, selection across atoms/tables, outside editor, focus, switching tabs), practical performance on maximum-sized notes and runtime parity are not certified by these pure counting tests.

## Synca-defined behavior

Default metric: words. Other choices: characters without spaces; characters with spaces. Footer uses selected / total when text is selected. Label characters honestly; do not call code-point counts visible glyph counts.

- Consume the editable document's visible text, not Markdown source. Heading/list syntax and mark metadata do not contribute. Link URLs contribute only when visibly written in the editor. Image nodes and alt metadata contribute zero. Literal raw fallback nodes count their source, because the existing safe editor displays it as text. Tables and code include visible text.
- Characters: iterate Unicode code points, no NFC/NFD normalization. With-spaces excludes structural CR/LF, tab, vertical tab, form feed, NEL, line/paragraph separator. Without-spaces excludes all Unicode White_Space. ZWJ, variation selectors and zero-width space remain code points; emoji may count more than one.
- Words: each Han code point counts once. Complete grapheme clusters containing Unicode Extended_Pictographic, Regional_Indicator or a keycap count once. Other text uses `Intl.Segmenter('en', {granularity:'word'})` and only `isWordLike` segments. A fixed locale prevents UI language changes changing counts. Punctuation-only text contributes zero, except Unicode pictographic symbols such as © which belong to the specified pictographic rule. This is an explicit product policy, not linguistic word measurement for every language.
- Hard and soft line breaks both separate words and contribute zero characters in Synca. Soft-break behavior is a Synca decision, not Joyspace evidence.
- Selected text uses the exact same function as total. Do not promise selected+unselected word counts sum to total: splitting a word changes word boundaries.
- Unsupported/absent Intl.Segmenter must not silently fall back to string length. Current target runtimes need validation during UI integration; Unicode/ICU upgrades can change segmentation, so shared corpus checks are release gates.

Intentional differences from observed Joyspace words:

| Text | Joyspace | Synca |
|---|---:|---:|
| 你好，世界！ | 6 | 4 |
| ，。！？ | 4 | 0 |
| .,!? | 1 | 0 |
| hello-world | 3 | 2 |
| don't | 2 | 1 |
| é / e+combining accent | 0 | 1 |

These differences must not be patched with sample-specific special cases. Additional languages and complex tokens follow Unicode segmentation; corpus tests for those languages should be added when claiming support parity.

## Implementation and verification

1. Preserve observations with provenance and unresolved cases.
2. Add shared text counting and editor-document extraction utilities, independent of storage/network.
3. Assert all confirmed character samples, explicit Synca word rules, formatting/link/image/table/code extraction, block boundaries, true hardBreak node and extra Unicode/whitespace cases separately.
4. Add to normal Web Node test entry point; run affected editor regressions and TypeScript/build. Local commit only; no deployment or TF.
