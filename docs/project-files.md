# What's in your project

Floorplan writes to exactly two places in your project: the `floorplan/` folder, and (in Claude Code, only if you say yes) a short section in `CLAUDE.local.md`. Neither is committed to git, and nothing else in your project is touched. Run in [unattended mode](unattended.md) (from CI or your own scripts), it writes only the `floorplan/` folder.

## The `floorplan/` folder

| File | What it is | Edit it? |
|---|---|---|
| `index.html` | The map: one self-contained page | No. Rebuilt every time |
| `graph.json` | Everything the map shows, as data | No. Rebuilt every time |
| `architecture.json` | The parts of your app, outside services, extra connections, flows and the tour | **Yes** |
| `descriptions/*.json` | The name and description of every file and endpoint, one file per part | **Yes** |
| `plan.json` | Blueprints only: the planned files, endpoints and screens, who may use each endpoint, the stack, assumptions and open questions. Names and descriptions live here instead of `descriptions/` | **Yes** |
| `recent-work.json` | What was just worked on, and why. Replaced on every update | Rarely. The AI writes it |
| `custom-flows.json` | Flows requested from the map | Only to delete one |
| `entities.json` | Your database tables and how they link, for the **Data** view. Floorplan never creates it: your project writes it (see below) | **Yes**. You or a script of yours write it |
| `health-dismissed.json` | Health issues you marked **Not a problem**, with your reasons | Only to undo one. **Show again** on the map does it too |
| `serve.mjs` | Serves the map locally and answers questions through the Claude Code CLI or Codex | No |
| `query.mjs` | Looks things up in the map from the command line; Claude and Codex use it too | No |
| `page-safety.mjs` | How `serve.mjs` puts data into the page it serves and exports, and those pages' Content-Security-Policy | No |
| `artifact.html` | A copy for opening in the Claude app, only if you asked for one | No |
| `<project>-map.html` | An exported copy to share, only if you exported one from Claude or Codex (the map's Export button downloads it instead) | No |
| `.cache/` | The scan, the description worksheets, the last update's changes, the running server's address, and, for a blueprint, the last 20 versions of the plan that **Undo** goes back to | No. Safe to delete, though Undo then has nothing to go back to |
| `.gitignore` | Keeps this whole folder out of git | No |

### Editing names and structure

Your edits to `architecture.json` and `descriptions/` are kept on every update. You can:
- rename a part, or reword a description;
- move files between parts by changing the `paths` patterns;
- add a connection the scan missed;
- pin a note to a file;
- add or change flows and the tour.

Or just ask Claude or Codex ("rename 'Main server' to 'Shop API' on the floorplan").

A blueprint is edited the same way, through `plan.json` and `architecture.json`, or from the map with the Ask bar's **Change** switch. The plan's format is in [`blueprint.md`](../skills/floorplan/references/blueprint.md).

The full format is in [`skills/floorplan/references/schema.md`](../skills/floorplan/references/schema.md), and the style guide for names and descriptions is in [`writing-descriptions.md`](../skills/floorplan/references/writing-descriptions.md).

### Database tables: `entities.json`

When `floorplan/entities.json` exists, the build checks it and the map gets a **Data** button. It opens a view of
your tables grouped by schema, the links between them with how many rows sit on each side, and the code that maps
each table. A group is drawn as a database diagram: a box per table with its columns, and links that run from column
to column with a crow's foot at each end. **All / Keys / Names** sets how many columns the boxes show: every one, only
the primary keys and the linked ones (the default), or none. **Compact / Left-right / Pipeline / Snowflake** sets where
the tables go: linked tables close together in the least room (the default), parents left of their children, level by
level from the tables that depend on nothing, or around the most linked table. Links go round the tables, in one colour
per parent table; point at one to pick it out. A solid line is a foreign key, a dashed one a link the database does not
check, a triangle a row with the same ID as its parent. Tables with the same background are linked together more than with
the rest: Floorplan works these clusters out from the links, so there is nothing to declare. Floorplan does not read your database or migrations: the file comes from you, often from a script
that reads the schema. Without the file, nothing changes.

```json
{
  "schema": "floorplan/entities@1",
  "title": "Database",
  "groups": [
    { "id": "SALES", "label": "Sales", "summary": "Orders and invoices." }
  ],
  "entities": [
    {
      "id": "SALES.ORDER",
      "group": "SALES",
      "label": "ORDER",
      "kind": "business",
      "summary": "One customer order.",
      "columns": [
        { "name": "ID", "type": "BIGINT", "pk": true, "required": true, "generated": true },
        { "name": "CUSTOMER_ID", "type": "BIGINT", "required": true }
      ],
      "uniques": [["CUSTOMER_ID", "NUMBER"]],
      "stats": [{ "label": "Rows (prod)", "value": "450 070" }],
      "notes": ["Parent of every order line."],
      "code": ["backend/src/main/java/shop/OrderEntity.java"]
    }
  ],
  "relations": [
    {
      "from": { "entity": "SALES.ORDER_LINE", "columns": ["ORDER_ID"] },
      "to": { "entity": "SALES.ORDER", "columns": ["ID"] },
      "kind": "fk",
      "card": { "parents": "1", "children": "0..N" },
      "stats": [{ "label": "Lines per order (prod)", "value": "3.2" }],
      "note": ""
    },
    {
      "from": { "entity": "SALES.ORDER", "columns": ["STORE_ID"] },
      "to": { "external": "Store directory (outside API)" },
      "kind": "logical",
      "card": { "parents": "1", "children": "0..N" }
    }
  ]
}
```

- Required: `schema`, each entity's `id`, and each relation's `from.entity` with either `to.entity` or
  `to.external`. Everything else is optional.
- An entity's `kind` is any word (`business`, `reference`, `technical`…); the view filters on it. Its `group` must
  be one of `groups`, or it is shown under **Other**.
- A relation's `kind`: `fk` (a foreign key the database checks, solid line), `logical` (only the code knows it,
  dashed line) or `inheritance` (the row shares its parent's ID, hollow triangle at the parent). Any other word
  is kept, drawn as a plain grey line, and the build warns about it.
- `from` is always the child, the row that holds the link's columns; `to` is the parent.
- `card.parents` is how many parent rows one child row has, drawn at the parent end. `card.children` is how many
  child rows one parent row has, drawn at the child end. `1`, `0..1`, `0..N`, `1..N` and `N` are drawn as a crow's
  foot; any other text is written out, shortened when it is long. An `inheritance` link shows only its triangle: its
  counts are in the details. In the example, the line shows "one" next to ORDER and "none or more" next to
  ORDER_LINE.
- A link meets the row of its first column. When `columns` is missing, or names a column the table does not list, it
  meets the table's name instead.
- `to.external` points outside the database (an API, another base) and is drawn as a grey card.
- `stats` are free label / value pairs, such as row counts per environment.
- `code` lists repo-relative paths. A path on the map becomes a button to its file; any other is plain text, and
  the build warns about it.

A link to the view goes in the map's address: `#data=GROUP` opens a group, `#data=GROUP/ENTITY` or just
`#data=ENTITY` opens a table. `build.mjs --check` checks this file too.

A file the build cannot use (bad JSON, another schema) is skipped with a warning; a bad entry inside it (a
duplicate id, a link to a table that is not listed) is left out with a warning. The map always builds.

## `CLAUDE.local.md`

In Claude Code, after the first map, Claude asks whether future sessions in your project should use it. Only if you say yes, Floorplan adds a short marked section here, telling future Claude Code sessions that the map exists and how to look things up in it. `CLAUDE.local.md` is Claude Code's file for personal project notes, loaded at the start of every session like `CLAUDE.md`. Floorplan:
- creates the file if you don't have one;
- only ever rewrites its own section, between `<!-- floorplan:start -->` and `<!-- floorplan:end -->`, and keeps it current on each update;
- adds the file to your clone's private ignore list, `.git/info/exclude`.

To remove it, delete the section. To keep it from coming back, put `<!-- floorplan:off -->` anywhere in `CLAUDE.local.md`. (Before 0.4.4, Floorplan added the section without asking; if you have it from then, it stays until you remove it.)

A blueprint adds no section, since there's no code to look up yet. Claude offers it once the map switches to the real code.

In Codex this file isn't touched. Codex has no personal, uncommitted notes file (`AGENTS.md` is shared with your team), so Floorplan doesn't add a note there.

## Staying out of git

- **`floorplan/`** contains its own `.gitignore` that ignores everything in the folder, including itself. Your `.gitignore` isn't changed, and the folder never appears in `git status`.
- **`CLAUDE.local.md`** is listed in `.git/info/exclude`, the per-clone ignore list that is never committed. If your project already ignores it, nothing is added.

The map is personal to each clone. Teammates who install Floorplan make their own.

If you committed a `floorplan/` folder before, ignoring it doesn't untrack those files. The build tells you the command that does, which keeps the files on disk:

```bash
git rm -r --cached floorplan
```
