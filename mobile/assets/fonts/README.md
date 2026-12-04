`MaterialSymbolsSubset.ttf` holds the Material Symbols icons the Material Icons set of
`@expo/vector-icons` lacks (now only `rewarded_ads`, U+EFB6), cut from Material Symbols
Outlined (filled, weight 400, 24 px) by Google Fonts:
`https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,1,0&icon_names=rewarded_ads`
(fetched with an old Android user agent to get TrueType). To add an icon, list it in
`icon_names` (comma-separated, alphabetical), download the font again and add its code
point (from the Material Symbols codepoints file) to `SYMBOL_GLYPHS` in
`src/components/Icon.tsx`.

Material Symbols are by Google, under the Apache License 2.0.
