// The page about shared files that every studio vault starts with. People can edit it; the app never replaces it.
export const RULES_FILE='Rules for shared files.md';
export const RULES=`# Rules for shared files

For everyone who works in this vault, people and agents.

## Where things go

| What | Where |
| --- | --- |
| Notes about one game | \`Projects/<game>\` |
| Notes for every game | \`Everyone\` |
| Models, pictures, sounds, videos, documents | the \`Library\` folder of that game, or of \`Everyone\` |
| Pages only for people, such as rights and contracts | a folder named \`Reference\` (the app does not hand these to agents) |
| Playable builds | the separate \`Test builds\` folder, one section per game |
| Code, scenes and other working files | the game's own repository on GitHub, never here |

## Names

- Say what it is, then a version when there is more than one: \`Oak tree v2.glb\`.
- Do not use "final", "new" or "copy".
- Name a build folder by date and version.

## Adding and changing

- Say where a file came from: what made it, when, and whether a game that uses it may be sold.
- Do not replace someone else's file. Save a new version beside it.
- Agents may add files. They ask a person before they move, rename or delete any.
- One subject per page. Update the page that exists before you start a second one.

## Keeping it tidy

- Put old things in an \`Archive\` folder instead of deleting them. The app does not hand those to agents. A delete reaches every synced computer.
- A file with "sync-conflict" in its name means two people changed the same file. Keep what is right from each, then archive the spare.
- Keep the newest three builds of each game, and any marked as working.

## Never here

Passwords, keys, account details, or anything private.
`;
