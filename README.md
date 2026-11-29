# GeoRutter

GeoRutter is a public catalogue of geospatial data sources for energy, infrastructure and territory. Each guide answers a question for one country and helps analysts and AI agents find the relevant sources, access the data and understand the coverage gaps.

[Browse the catalogue](https://georutter.org/) · [API index](https://georutter.org/v1/index.json) · [Topic catalogue](https://georutter.org/v1/topics.json) · [API map for agents](https://georutter.org/llms.txt)

## Find a guide

1. In the API index, find an entry by `country` and `topic`. Each entry links to the HTML guide (`html_url`), the JSON card (`card_url`) and the full JSON detail (`detail_url`).
2. Read the card for the short answer, the main sources and the caveats.
3. Open the detail for access instructions, examples, evidence and further sources.

## Example: United States battery projects in permitting

The guide explains how to filter EIA-860M for stand-alone battery projects with regulatory approvals pending and check the results against state permitting records. In the September 2026 comparison, the filter missed four of the five battery projects under review in California's Opt-In program.

[HTML guide](https://georutter.org/us/battery-storage-in-permitting/) · [JSON card](https://georutter.org/v1/us/battery-storage-in-permitting.json) · [JSON detail](https://georutter.org/v1/us/battery-storage-in-permitting/detail.json)

## Methodology and feedback

See the [methodology and terms of use](https://georutter.org/methodology/) for how guides are researched, checked and cited. Report a broken source or suggest a guide through [GitHub Issues](https://github.com/ayedev90/georutter/issues).

The `site/` directory contains the generated public website and API files. The underlying research is maintained separately.
