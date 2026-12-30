# PML for Visual Studio Code

Language support for **PML** (Programmable Macro Language), the scripting language of AVEVA E3D and PDMS:
highlighting, completion, outline, folding and snippets for functions, objects, forms and macros.

Everything runs locally inside VS Code. The extension makes no network calls and doesn't connect to E3D.

## Requirements

Visual Studio Code 1.85 or later.

Supported file types: `.pmlfnc`, `.pmlobj`, `.pmlfrm`, `.pmlmac`, `.pmlcmd`, `.pmldat` and `.mac`.

## Features

### Highlighting

- Keywords, operators, built-in types, `!local` and `!!global` variables, strings (`'...'` and `|...|`)
  and comments (`--`, `$*`, `($ ... $)`).
- Keywords are recognised in any case: `if`, `IF` and `If` are all highlighted.

### Completion

- **Keywords** and general built-in methods.
- **Variables** of the file you are editing, kept up to date as you type. Typing `!` lists only the variables (`!total`, `!items`, ...), spelled as written; `!!` lists the globals.
- **After `!this.`**: typing `!this.` lists the methods, members, gadgets and frames defined in the file, in any case (`!THIS.` too). Gadgets inside frames are listed directly (`!this.items`), with their type beside them (`button`, `list`, `member is REAL`).
  This also works inside callback strings such as `callback |!this.apply()|`.
  Picking a method inserts the call, for example `rename()` with the cursor between the brackets.
- **Words already in the file**, as in Notepad++ (`PMLFileBrowser`, `exportResults`, ...), listed below the rest.
- No suggestions inside comments, and no keyword or variable suggestions inside strings.

### Outline and navigation

The Outline view, breadcrumbs and **Go to Symbol** (`Ctrl+Shift+O`, or `Ctrl+P` then `@`) show the structure of
the file as a tree:

```
!!myForm
  .count       REAL
  .inputs
    .name      text
    .active    toggle
  .apply       button
  .myForm      ()
  .apply       ()
```

- Objects show their members and methods; forms show their frames (nested), gadgets, members and methods.
- Functions and methods show their parameters next to the name.

### Folding

Folding follows PML blocks, not indentation:

- `define` ... `endmethod` / `endfunction` / `endobject`
- `layout form` (E3D) or `setup form` (PDMS) ... `exit` and `frame` ... `exit`
- `if`, `do` and `handle` blocks, with each `elseif`, `else` and `elsehandle` branch folding on its own
- `($ ... $)` comments and runs of `--` comment lines
- your own regions:

  ```
  -- #region Gadget definitions
  button .apply  |Apply|  callback |!this.apply()|
  button .cancel |Cancel| callback |!this.hide()|
  -- #endregion
  ```

The closing line stays visible when a block is folded. Use **Fold All** (`Ctrl+K Ctrl+0`) to see a file's structure at a glance.

### Indentation and formatting

- **While typing:** pressing Enter after a line that opens a block (`define`, `layout form`, `setup form`, `frame`, `if`, `else`,
  `do`, `handle`, ...) indents the next line. Typing `endmethod`, `exit`, `endif`, `enddo`, `else`, ... moves the line
  back.
- **Format Document** (`Shift+Alt+F`) and **Format Selection** re-indent code by its blocks, with your tab or space
  settings. Only the indentation changes: code, strings and comments stay exactly as written, and `($ ... $)`
  comment contents and `$P` lines are not touched.
- **Paste:** pasted code is re-indented to fit where you paste it.
- **Old files:** when you open a file whose indentation doesn't follow its blocks, a notification offers to format it.
  Nothing changes unless you choose **Format**; **Don't ask again** turns the offer off.
- **On save:** off by default, so saving a small fix doesn't re-indent a whole legacy file. To turn it on for PML:

  ```json
  "[pml]": { "editor.formatOnSave": true }
  ```

| Setting | Default | |
|---|---|---|
| `pml.format.keywordCase` | `preserve` | Keyword case when formatting: `preserve`, `lower` (`define`, `endif`), `upper` (`DEFINE`, `ENDIF`) or `pascal`. Strings and comments are never changed. `pascal` writes keywords and types in PascalCase (`Define Method`, `EndIf`, `Is String`) and operators in lowercase (`and`, `eq`). It also writes every variable as at its first use and every method as in its `define method`, so `!siteName` written once is `!siteName` everywhere. Methods of `!this` are also corrected in callback strings. Inside a form definition (`layout form` … `exit`) gadgets, form and gadget attributes and layout words are written in PascalCase too (`Button`, `TextPane`, `Callback`, `Tooltip`, `Width`, `Anchor`, `InitCall`, `Path Down`); `Show`, `Hide` and `Kill` anywhere. |
| `pml.format.offerOnOpen` | `true` | Offer to format files whose indentation doesn't follow their blocks. |
| `editor.formatOnPaste` | `true` for PML | Re-indent pasted code. |

### Editing

- Typing `'` or `|` adds the closing quote, except inside comments and strings.
- **Toggle Line Comment** (`Ctrl+/`) uses `--`; **Toggle Block Comment** (`Shift+Alt+A`) uses `($ ... $)`.
- Double-click selects a whole variable with its `!` or `!!`, and whole-word search treats `!name` as one word.

### PML.NET classes

Suggestions for the .NET classes your team calls from PML come from a file you keep in your repo (no AVEVA catalogue is shipped):

1. Run **PML: Create .NET Methods File**. It creates `.vscode/pml-dotnet.json` with one made-up example; VS Code checks the entries as you type.
2. List your namespaces, classes, methods (parameters, return type) and properties, and save.

```json
{
  "namespaces": [{
    "name": "MyCompany.Tools",
    "classes": [{
      "name": "ReportWriter",
      "methods": [{ "name": "Open", "parameters": [{ "name": "path", "type": "STRING" }], "returns": "BOOLEAN" }],
      "properties": [{ "name": "LineCount", "type": "REAL" }]
    }]
  }]
}
```

Then you get the namespaces in `using namespace '…'`, the classes after `object `, and the methods and properties after `!rw.` (for `!rw = object ReportWriter()`) or `!this.writer.` (for `member .writer is ReportWriter`), with signatures such as `Open(path is STRING) is BOOLEAN`.

| Setting | Default | Description |
|---|---|---|
| `pml.dotnet.files` | `[]` | More methods files, such as one shared team file. Absolute paths, or relative to the workspace folder. |

### PMLLIB: functions, objects and forms from your library

List your PMLLIB folders in `pml.pmllib.paths`: one per entry, or several separated by `;` as in AVEVA's `PMLLIB` variable (`"%PMLLIB%"` reads the variable itself). Subfolders are included; `%VARIABLE%` is expanded. They are read in the background, together with the folders open in VS Code, and followed when files change. Then, in any PML file:

- `!!` suggests the global functions (with their arguments and return type) and forms.
- `object ` and `is ` suggest the object types; `object NAME` inserts `NAME()`.
- `!!form.` suggests the form's methods, members and gadgets; `!x.` does the same for a variable of a library object (`!x = object NAME()` or `!x is NAME`).
- Hover shows the definition, the comment above it and its file; **Go to Definition** (F12 or Ctrl+click) opens it.

Suggestions are grouped by **module**: the folder above `Forms`, `Functions`, `Objects` or `Commands`, as in AVEVA's PMLLIB (`design\functions\…` is module `design`). The module is shown beside each suggestion. The current file's module comes first, then the modules in `pml.pmllib.sharedModules` (default `common`), then the rest. Set `pml.pmllib.otherModules` to `hide` to suggest only the current and shared modules; an untitled file, which is in no module, still gets everything. Hover and Go to Definition work for every module.

| Setting | Default | Description |
|---|---|---|
| `pml.pmllib.paths` | `[]` | PMLLIB folders. Several folders go in separate entries, or in one entry separated by `;`. `%VARIABLE%` is expanded. |
| `pml.pmllib.sharedModules` | `["common"]` | Modules suggested in every file, after the file's own module. Several modules go in separate entries, or in one entry separated by `;` or `,`. Case doesn't matter. |
| `pml.pmllib.otherModules` | `last` | `last` lists the other modules after these; `hide` leaves them out. |

#### Setting it up in the Settings UI

1. Open **File > Preferences > Settings** (Ctrl+,).
2. Choose the **User** tab for yourself only, or the **Workspace** tab to share the setting with everyone who opens the folder.
3. Type `pml.pmllib` in the search box. The three settings above are listed.
4. **Paths**: click **Add Item**, type a folder such as `C:\Work\PMLLIB` and press **OK**. Repeat for each folder, or put several in one item: `\\server\share\PMLLIB;C:\Work\PMLLIB`.
5. **Shared Modules**: click **Add Item** for each module (`common`, `ivtools`), or type them in one item: `common; ivtools`. Delete `common` if you don't want it.
6. **Other Modules**: choose `last` or `hide` in the list.

The library is read again as soon as a setting changes; the status bar shows the progress.

#### Editing settings.json

Run **Preferences: Open User Settings (JSON)** or **Preferences: Open Workspace Settings (JSON)** from the Command Palette (Ctrl+Shift+P). The workspace file is `.vscode/settings.json` in the folder. In JSON, write each `\` in a path as `\\`.

Several folders, one per entry:

```json
{
  "pml.pmllib.paths": [
    "\\\\server\\share\\PMLLIB",
    "C:\\Work\\PMLLIB",
    "%USERPROFILE%\\Documents\\PMLLIB"
  ]
}
```

The same folders in one entry, separated by `;` as in AVEVA's `PMLLIB` variable:

```json
{
  "pml.pmllib.paths": ["\\\\server\\share\\PMLLIB;C:\\Work\\PMLLIB;%USERPROFILE%\\Documents\\PMLLIB"]
}
```

Use the `PMLLIB` environment variable of the PC, when it is set:

```json
{
  "pml.pmllib.paths": ["%PMLLIB%"]
}
```

Shared modules, either style:

```json
{
  "pml.pmllib.sharedModules": ["common", "ivtools", "admin"]
}
```

```json
{
  "pml.pmllib.sharedModules": ["common; ivtools, admin"]
}
```

A complete team example for `.vscode/settings.json`: the shared library plus a personal folder, the `common` and `tools` modules in every file, and other modules hidden:

```json
{
  "pml.pmllib.paths": [
    "\\\\server\\share\\PMLLIB",
    "%USERPROFILE%\\Documents\\PMLLIB"
  ],
  "pml.pmllib.sharedModules": ["common", "tools"],
  "pml.pmllib.otherModules": "hide"
}
```

Quotes around a folder are removed, and blanks and empty parts (a trailing `;`) are ignored. A folder that doesn't exist is skipped.

### Error descriptions

Press Enter after `handle (54, 25)` and the message is added as a comment, so the code explains itself:

```
handle (54, 25) $* <the product's message for 54,25>
```

Change the codes of a described line, for example `(54, 25)` to `(41, 12)`, and the description is replaced at once; no need to press Enter again or delete the old text. Only descriptions the extension wrote are replaced: a `$*` comment you typed yourself is left alone. While a number is half typed and has no message, the old description stays until the code is complete.

Hover over a code to read the full message. **PML: Add Error Descriptions** does every `handle` line of a file at once, and also corrects descriptions that no longer match their codes.

The messages come from **your own installation** (none are shipped with the extension). Set it up once per product version:

1. Run **PML: Save Error List Export Macro** and save the macro (default `%USERPROFILE%\.pml\pml-export-messages.pmlmac`).
2. In E3D, UE or Admin, run it from the command window: `$m/C:/Users/<you>/.pml/pml-export-messages.pmlmac`.
   It writes `%USERPROFILE%\.pml\messages.txt`, which the extension reads.

| Setting | Default | Description |
|---|---|---|
| `pml.errorMessages.path` | (empty) | The exported list. Empty: `%USERPROFILE%\.pml\messages.txt`. Point it at a shared file to use one list for a team. |
| `pml.errorMessages.comment` | `true` | Add the comment when Enter is pressed after a `handle` line. |

### New files and headers

Create an empty PML file wherever you keep it (Explorer → New File), and it fills itself with a header and a skeleton named after the file:

| File | Skeleton |
|---|---|
| `mytool.pmlfrm` | `layout form !!mytool dialog resizable … exit` and its constructor `define method .mytool()` |
| `pipedata.pmlobj` | `define object pipedata` with a member, and its constructor |
| `countitems.pmlfnc` | `define function !!countitems()` |
| other PML files | the header only |

Tab moves through the description and the placeholders; Ctrl+Z removes it all. Turn it off with `pml.newFile.template`.

The header follows AVEVA's PMLLIB files: copyright, file, type, author, date and description.

| Setting | Default | Description |
|---|---|---|
| `pml.header.company` | (empty) | Company for the copyright line. Empty: no copyright line. |
| `pml.header.author` | (empty) | Author. Empty: your Windows user name. |

A team can use its own header: put it in `.vscode/pml-header.txt` in the workspace folder, with the fields `${author}`, `${company}`, `${file}`, `${type}`, `${date}`, `${year}` and `${description}`.

To add the header to an existing file, type `header` at the start of a line or run **PML: Insert Header**.

### Snippets

Type a prefix and pick the snippet from the suggestion list (or press Tab with `"editor.tabCompletion": "on"`).
Tab then moves between the placeholders.

| Prefix | Inserts |
|---|---|
| `pmlfunc` | a new function |
| `pmlobj` | a new object |
| `pmlmet` | a new method |
| `pmlform` | a new form |
| `pmlformg` | a new form with a .NET grid, plus methods to fill, clear and export it and handle a right click |
| `pmlcmd` | a new command |
| `pmlbut` | a button gadget |
| `using namespace` | a `using namespace` line, with a choice of common AVEVA .NET namespaces |
| `!!alert` | an `!!alert` call, with a choice of `message`, `warning`, `error`, `confirm`, `question` or `input` |

Blocks have the PML keyword as prefix and use `|...|` strings:

| Prefix | Inserts |
|---|---|
| `if`, `ifelse`, `ifelseif`, `elseif` | `if (…) then … endif`, with `else`, with `elseif` and `else`, or an `elseif` branch |
| `do`, `doindices`, `dofrom`, `doby`, `doloop` | `do !item values !items`, `indices`, `from 1 to 10`, `from … to … by`, or a loop with `break if` |
| `skip`, `break` | `skip if (…)`, `break if (…)` |
| `handle`, `handlecode`, `handleelse`, `elsehandle` | `handle any`, `handle (41, 12)`, with `elsehandle any`, or an `elsehandle` branch |
| `method`, `function`, `member`, `return` | `define method … endmethod`, `define function … endfunction`, `member .name is TYPE`, `return` |
| `frame` | `frame … exit` |

### Gadgets

Inside a form (`layout form` or `setup form` … `exit`), typing a gadget keyword at the start of a line offers that gadget, in the case of `pml.format.keywordCase` (`Button` with `pascal`, `BUTTON` with `upper`):

| Prefix | Inserts |
|---|---|
| `button` | `button`, `button full` (position, callback, tooltip, anchor, colour, size), `button control` (OK/Apply/Cancel/Reset/Help), `button toggle`, `button linklabel`, `button form` |
| `toggle`, `rtoggle` | basic and `full` (tag width, position, callback, tooltip, states) |
| `radiogroup` | a frame with radio buttons |
| `option`, `combo`, `list`, `selector` | basic and `full`; `list columns` |
| `text` | basic, `full`, `text format` (with a FORMAT object), `text password` |
| `textpane`, `paragraph`, `slider`, `numericinput` | basic and `full`; `paragraph pixmap` |
| `line`, `container` | a line, a .NET control container |
| `frame` | `frame full`, `frame tabset`, `frame panel`, `frame foldup`, `frame toolbar` |

Then, on the gadget line, typing a space lists the attributes that gadget accepts and that are not on the line yet, each with placeholders: `At` (below or right of the previous gadget, below a named gadget, x y, corner of the form), `Callback` (simple or open), `Tooltip`, `Anchor`, `Dock`, `Background`, `Pixmap`, `TagWidth`, `Width`/`Height`, `States`, `Is`, `Format`, `Range`, `Step`, `Value`, `OK`/`Cancel`… Only attributes that may follow the ones before the cursor are offered: AVEVA's syntax graphs fix their order, for example a button's `Callback` comes before its size and `OK` comes last. Build any combination by adding attributes one by one.

To put existing lines inside a block, select them and run **Surround With** from the Command Palette, then pick `if`, `do`, `handle` or `frame`.

### Commands

- **PML: Update Methods List** writes the "Methods defined" table that AVEVA's PMLLIB forms and objects have in their header:
  each method call with its argument types, return type and description, sorted.
  An existing table is updated in place and keeps the descriptions typed into it; new methods take theirs from the comment above them.
  It only runs when you call it from the Command Palette (assign a key under **Keyboard Shortcuts** if you like).
- **PML: Insert Header** and **PML: Insert File Template**: see [New files and headers](#new-files-and-headers).
- **PML Uglify** obfuscates the current file with a simple reversible scheme, for testing only.
  It does not support non-ASCII characters: files containing them give errors or unpredictable output.

## Known limitations

- Definitions from other files come from the PMLLIB folders and the open workspace only (`pml.pmllib.paths`).

## Planned

- Snippets for menus and popups
- Find all references across PMLLIB folders
- Diagnostics: unmatched blocks, file name vs definition name, unknown functions

## Release notes

See [CHANGELOG.md](CHANGELOG.md).

## Development

```
npm install
npm run compile    # type-check and bundle to dist/
npm run lint
npm test           # runs the tests in a downloaded copy of VS Code
```

Press **F5** in VS Code to start an Extension Development Host, then open a file from `test/fixtures/`.
`npx @vscode/vsce package` builds a `.vsix` you can install with **Extensions: Install from VSIX...**.

Contributions are welcome: please keep pull requests small, one topic each, with a test and a CHANGELOG entry.

## More information

- [Programmable Macro Language](https://en.wikipedia.org/wiki/Programmable_Macro_Language)
- [Visual Studio Code](https://code.visualstudio.com/)
