# Instructions for Claude

## Changelog

Every pull request adds its own entry to `CHANGELOG.md`, in the pull request itself:

- Open the pull request first, so its number is known, then commit the entry to the same branch.
- Put it under the date the pull request will be merged (today, as a rule), in a `## YYYY-MM-DD` section, newest date first. If it merges on another day, move the entry to that day.
- Within the date, file it under `### Added`, `### Changed`, `### Fixed`, `### Removed` or `### Security`.
- One short line per change, in plain words from the user's point of view, ending with a link to the pull request: `([#123](https://github.com/j-jurion/kinetic/pull/123))`. A pull request with several distinct changes gets a line for each.
- Before merging, check that the entry is there.
