---
collection: policies
title: Match regulations and verified results
roles: PLAYER,FACULTY,OWNER,ADMIN
source: knowledge/match-regulations.md
---

# Match regulations and verified results

## Who may report a result

Only the faculty member assigned to that match may submit the official result. The rule is checked on the server for every request. A player, a team captain and a facility owner cannot submit or change a result. An administrator cannot edit a score either; an administrator resolves a dispute and keeps the original record.

## Steps before a result

1. The faculty member confirms supervision.
2. The faculty member starts supervision. The match moves to IN_PROGRESS.
3. The faculty member records the final score, the events and any incident.
4. The faculty member writes a summary of at least 20 characters.
5. The faculty member attaches photographs or videos when useful.
6. The faculty member submits the result.

## What submission does

Submission writes a match report with a timestamp and the faculty ID. The report status becomes VERIFIED. The match becomes VERIFIED. Rankings and win and loss statistics update in the same database transaction. If any step fails, nothing is changed.

## Rankings

Each player and each team has one ranking row per sport. A first match starts at 1000 points. A win adds 30 points, a draw adds 10, a loss removes 10. Points never go below 800. Position is recalculated for the whole sport after each verified result.

## Evidence

Photographs and videos are optional but recommended for a disputed match. Keep files under 2 MB. ArenaX stores links to the files, not copies.

## Disputes

A player, a team member or a captain can dispute a verified result within the match screen. The match becomes DISPUTED and the challenge becomes DISPUTED. The administrator sees the dispute with the report and the evidence. The administrator writes a resolution and either upholds or voids the result. The original match record stays in the database.

## Faculty scope

A faculty member sees only the matches assigned to them. A request for another match returns an access error. Faculty members cannot change ranking rows directly.
