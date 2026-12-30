# Change Log

All notable changes to the "pml" extension will be documented in this file.

## [Unreleased]

- PMLLIB (fork only): setting `pml.pmllib.paths` (entries may hold several folders separated by `;`, like the PMLLIB variable). The functions, objects and forms of those folders and of the open workspace are suggested in every PML file (`!!`, `object `, `is `, `!!form.`, `!x.` for library objects), with hover (definition, comment, file) and Go to Definition. Files are re-read when they change. Suggestions show their module (the folder above Forms/Functions/Objects/Commands) and put the current file's module first, then `pml.pmllib.sharedModules` (default `common`); `pml.pmllib.otherModules: hide` leaves the other modules out.
- Error descriptions (fork only): changing the codes of a described `handle` line replaces its description at once; **PML: Add Error Descriptions** also corrects descriptions that no longer match. Comments typed by hand are never changed.
- Gadgets (fork only): inside a form, gadget snippets for every gadget type, basic and full (`button full`, `text password`, `list columns`, `frame tabset`, `radiogroup`, …), and on a gadget line a space lists the attributes that gadget accepts (`At`, `Callback`, `Tooltip`, `Anchor`, `Width`/`Height`, `Background`, `States`, `Is`, `OK`/`Cancel`…), in the order AVEVA's syntax graphs allow and without the ones already on the line. Keywords follow `pml.format.keywordCase`. They replace `snippets/gadgets.json`; `frame` stays a snippet for Surround With.
- Formatter: new style `pml.format.keywordCase: pascal`. Keywords and types in PascalCase (`Define Method`, `EndIf`, `Is String`), operators in lowercase (`and`, `eq`), every variable as at its first use and every method as in its `define method` (also `!this.method()` in callback strings). Inside a form definition also gadgets, form and gadget attributes and layout words (`Button`, `TextPane`, `Callback`, `Tooltip`, `Width`, `InitCall`, `Path Down`); `Show`, `Hide` and `Kill` anywhere. PML ignores case, so the code still works the same.
- E3D `layout form` is recognised like `setup form` (PDMS, still valid): Outline, folding, indentation while typing and formatting now work in E3D forms, where the closing `exit` used to be treated as stray. The `pmlform` and `pmlformg` snippets now write `layout form`, without `VarChars` (the E3D default) (#51).
- Formatter: **Format Document** (Shift+Alt+F) and **Format Selection** re-indent PML by its blocks, using your tab or space settings. Only leading whitespace changes; `($ … $)` comment contents and `$P` lines are kept as written. Setting `pml.format.keywordCase` (`preserve`, `lower`, `upper`) can also change the case of keywords outside strings and comments (#11).
- Pasted PML is re-indented automatically (`editor.formatOnPaste` is on by default for PML files).
- Opening a PML file whose indentation doesn't follow its blocks offers to format it: **Format**, **Not now** or **Don't ask again** (setting `pml.format.offerOnOpen`). Nothing changes unless you choose Format.
- To format on every save, add `"[pml]": { "editor.formatOnSave": true }` to your settings.
- Indentation while typing: Enter after a line that opens a block (`define`, `setup form`, `frame`, `if`, `elseif`, `else`, `do`, `handle`, `elsehandle`) indents the next line, and typing `endmethod`, `endfunction`, `endobject`, `exit`, `endif`, `enddo`, `endhandle`, `else`, `elseif` or `elsehandle` moves the line back. Works in any case.
- Folding follows PML blocks instead of indentation: `define` … `endmethod`/`endfunction`/`endobject`, `setup form` and `frame` … `exit`, `if`, `do` and `handle` blocks (each `elseif`, `else` and `elsehandle` branch on its own), `($ … $)` comments, runs of `--` comment lines, and `-- #region` … `-- #endregion`. The closing line stays visible when folded.
- Snippets named after the PML keyword, using `|...|` strings, each listed once: `if`, `ifelse`, `ifelseif`, `elseif`, `do` (values), `doindices`, `dofrom`, `doby`, `doloop` (with `break if`), `skip`, `break`, `handle` (any), `handlecode`, `handleelse`, `elsehandle`, `method`, `function`, `member`, `return`, and gadgets `button` (with callback), `buttoncontrol` (OK/APPLY/CANCEL/RESET/HELP), `toggle`, `text`, `textpane`, `option`, `combo`, `list`, `listmultiple`, `paragraph`, `frame`, `tabset`, `container`. Block snippets also work with **Surround With** on selected lines. The old `pml…` snippets are unchanged.
- The Outline is now a tree: objects show their members and methods; forms show their frames, gadgets, members and methods, with frames nested. Names no longer include parameter text, which is shown as detail instead, and each entry covers its whole block (#30).
- A method picked after `!this.` inserts the call, such as `rename()` with the cursor between the brackets, instead of its parameter declarations (#30).
- After `!this.`, members (`member .count is REAL`), gadgets and frames of the form or object are suggested too, next to its methods. Gadgets inside frames are listed directly, as PML reaches them (`!this.items`). The type shows beside each one: `member is REAL`, `button`, `list`, `frame`. (#47)
- Words already typed in the file are suggested, like in Notepad++ (`PMLFileBrowser`, `exportResults`, ...), below keywords, variables and methods. Keywords, variables and words shorter than three letters are left out, and nothing is added after `!` or a dot (#31).
- `!name` and `!!name` count as one word with their `!`: double-click selects the whole variable, and whole-word search and completion use the name as written (#31).
- No keyword, variable or method suggestions inside comments (`--`, `$*`, `($ ... $)`). Inside strings, only `!this.` methods are suggested, for callbacks such as `|!this.apply()|` (#29).
- Variable completions now come from the file being edited and follow your edits. Before, they were read once from whichever file was active at startup, and failed completely when none was (#26).
- Methods of the current object or form are suggested after `!this.` (any case), and no longer appear everywhere else (#27).
- Variable completions: typing `!` lists the variables of the file, and only those (no keywords or methods). A picked variable replaces the `!` already typed, so a local `!name` no longer becomes `!!name`. Globals are offered as `!!name`. Names keep the case they are written in (`!newName`, not `!newname`), and a name written in different cases is offered once (#38).
- New PML files start filled in: creating an empty `.pmlfrm`, `.pmlobj` or `.pmlfnc` file adds a header and the skeleton named after the file (`layout form !!name … exit` with its constructor, `define object` with its constructor, `define function`). Other PML files get the header. Tab moves through the description and the placeholders; Ctrl+Z removes it all. Setting `pml.newFile.template` turns this off (#53).
- File header in the style of AVEVA's PMLLIB files: copyright, file, type, author, date and description. Settings `pml.header.company` and `pml.header.author` (default: your Windows user name). A team can use its own header with `.vscode/pml-header.txt` in the workspace folder and the fields `${author}`, `${company}`, `${file}`, `${type}`, `${date}`, `${year}`, `${description}`. Type `header` or run **PML: Insert Header** to add it to an existing file; **PML: Insert File Template** fills an empty one.
- **PML: Update Methods List** (Command Palette) writes the "Methods defined" table that AVEVA's PMLLIB forms and objects have in their header: each method call with its argument types, return type and description, sorted. It adds the section after the file header, or updates an existing table in place. Descriptions already in the table are kept; new methods take theirs from the comment above them (`Description:` in AVEVA's style, or a short comment). Run on an AVEVA form, it reproduces the existing table unchanged (#55).
- Error descriptions on `handle` lines: press Enter after `handle (54, 25)` and the message is added as a comment, `handle (54, 25) $* <message>` (several codes: each one listed). Hover over the codes to read the full message; **PML: Add Error Descriptions** fills in a whole file. Existing `$*` comments are never changed. No AVEVA texts are shipped: **PML: Save Error List Export Macro** saves a small macro that you run once in E3D, UE or Admin; it asks the product's `!!messageFile` for every message and writes them to `%USERPROFILE%\.pml\messages.txt` (setting `pml.errorMessages.path`), which the extension reads. Setting `pml.errorMessages.comment` turns off the comment on Enter (#57).
- PML.NET completion from your own list: **PML: Create .NET Methods File** creates `.vscode/pml-dotnet.json` (one made-up example; VS Code checks the entries as you type). List the namespaces, classes, methods and properties your team calls from PML, and the extension suggests namespaces in `using namespace '…'`, classes after `object `, and methods and properties after `!grid.` (for `!grid = object GridHelper()`) or `!this.grid.` (for `member .grid is GridHelper`), with PML-style signatures. Setting `pml.dotnet.files` adds more files, such as a shared team file. No AVEVA catalogue is shipped (#59).
- Requires VS Code 1.85 or later.
- The extension is now bundled into a single file, so the installed package is smaller.
- Development: TypeScript 5, ESLint instead of tslint, esbuild bundling, extension tests with `@vscode/test-cli`, and GitHub Actions CI (#32).
- The extension now activates only when a PML file is opened or the `PML Uglify` command runs, instead of at every VS Code startup (#25).
- Keywords such as `IF`, `DO`, `ENDDO`, `HANDLE` and `USING` are now highlighted in any case, not only lowercase (#28).
- Folding regions now use PML comments: `-- #region` and `-- #endregion` (#34).
- Typing `|` adds the closing `|`, as `'` already did. `"` is no longer auto-closed, because PML strings don't use double quotes. Neither quote is auto-closed inside comments or strings (#40).

## [0.2.0]

- Bump `eslint-utils` from 1.3.1 to 1.4.2
- Added `Go to symbol` functionality, to navigate between methods in an opened file.

## [0.1.14]

- Extended support for `.mac` file extension.
- Minor changes to syntax highlighting.

## [0.1.13]

- Updated dependency requirement for `tar` to `">=4.4.2"` in order to fix potential security issue described [here](https://nvd.nist.gov/vuln/detail/CVE-2018-20834).
- Updated dependency requirement for `lodash` to `4.17.14` from to `4.17.11` to address a potential security issue.
- Updated dependency requirement for `diff` to `"3.5.0"` in order to fix potential security issue.
- Updated dependency requirement for `querystringify` to `"2.1.1"` in order to fix potential security issue.

## [0.1.12]

- Updated vscode requirement to `"vscode": "^1.21.1"`

## [0.1.11]

- Syntax highlight updates.
- `!!alert` Snippet added

## [0.1.10]

- Extended support for `.pmlcmd` files.
- Minor syntax highlight adjustments.

## [0.1.9]

- Quick fix (semicolon removed)

## [0.1.8]

- Updated comments in snippets
- Fixed `Uglifier` to skip the `!this` variable

## [0.1.7]

- Minor changes

## [0.1.6]

- Fixed problems in syntax highlighter
- Added basic code completion logic

## [0.1.5]

- Added basic functionality to "uglify" and encrypt PML files using the "trivial encryption" (for testing purposes).

## [0.1.4]

- Several fixes in `pmlformg` snippet.
- Added new snippet `pmlbut` to add a button inside a pml form

## [0.1.3]

- Added new snippet `pmlobj` : used to create the scaffolding for a new pml object

## [0.1.2]

- Minor Changes

## [0.1.1]

- Added new snippet `pmlformg` : used to create a new pml form which uses a .NetControl Grid
- Minor changes to syntax highlighter

## [0.1.0]

- Initial release of the `pml` VSCode extension
