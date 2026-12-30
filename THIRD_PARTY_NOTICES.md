# Third-party notices and assessment-item provenance

## IPIP-NEO-300 source data

- The runtime reads the English IPIP-NEO 300 item identifiers, domain/facet mapping and plus/minus scoring key from `@alheimsins/b5-costa-mccrae-300-ipip-neo-pi-r` version 4.0.2 (npm dependency, MIT-licensed software module; original data source referenced by that module: [IPIP NEO facet key](https://ipip.ori.org/newNEOFacetsKey.htm)).
- The module's MIT license is included at `licenses/IPIP-NEO-300-module-MIT.txt`; its package metadata and lockfile preserve version/integrity.
- The International Personality Item Pool (IPIP) is described in the literature and its site as a public item pool. The instrument here is an IPIP-based inventory, **not** the copyrighted NEO-PI-R form and not an official publisher edition.
- The Persian strings in `data/ipip-neo-300-fa-working.json` are a new working translation prepared for this MVP. They are not an authorized, peer-reviewed or normed Persian edition. They have not been cognitively interviewed, culturally validated or normed on an Iranian sample. Cultural/political/religious items are particularly unsuitable for unreviewed score interpretation.
- Scoring is limited to the package's plus/minus item key and raw sums. The app deliberately emits no T scores, percentiles, norm group, diagnostic label or treatment recommendation.

## Fonts

- **Vazirmatn** (Persian/Latin web fonts via `@fontsource/vazirmatn`, served from `/vendor/vazirmatn`). Copyright 2015 The Vazirmatn Project Authors. Licensed under the SIL Open Font License 1.1; the license text is in `licenses/Vazirmatn-OFL-1.1.txt`.

## Research references

- Johnson, J. A. (2014), “Measuring thirty facets of the Five Factor Model with a 120-item public domain inventory: Development of the IPIP-NEO-120,” *Journal of Research in Personality*, 51, 78–89. [DOI](https://doi.org/10.1016/j.jrp.2014.02.003).
- International Personality Item Pool, [translation information](https://ipip.ori.org/newItemTranslations.htm). The page lists Persian-language research/translation efforts; it is not proof of a validated Persian form or local norms for this MVP.

All other dependency notices remain in each package's own `node_modules/<package>/LICENSE` file and the lockfile. Before commercial deployment, review dependency licenses and the governing instrument/data licenses with counsel.
