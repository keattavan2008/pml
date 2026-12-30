import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { FormatOptions, formatLines } from '../formatter';

const spaces3: FormatOptions = { insertSpaces: true, tabSize: 3, keywordCase: 'preserve' };

function format(lines: string[], options: Partial<FormatOptions> = {}): string[] {
	return formatLines(lines, { ...spaces3, ...options });
}

suite('Formatter', () => {
	test('re-indents a function by its blocks', () => {
		assert.deepStrictEqual(format([
			'define function !!count(!items is ARRAY) is REAL',
			'!total = 0',
			'        do !item values !items',
			'if (!item.Unset()) then',
			'  skip',
			'          endif',
			'!total = !total + 1',
			'enddo',
			'    return !total',
			'   endfunction',
		]), [
			'define function !!count(!items is ARRAY) is REAL',
			'   !total = 0',
			'   do !item values !items',
			'      if (!item.Unset()) then',
			'         skip',
			'      endif',
			'      !total = !total + 1',
			'   enddo',
			'   return !total',
			'endfunction',
		]);
	});

	test('uses tabs when the editor does', () => {
		assert.deepStrictEqual(format(['define method .a()', 'do !i values !l', '!b = 1', 'enddo', 'endmethod'], { insertSpaces: false }), [
			'define method .a()', '\tdo !i values !l', '\t\t!b = 1', '\tenddo', 'endmethod',
		]);
	});

	test('puts elseif, else and elsehandle at the level of their block', () => {
		assert.deepStrictEqual(format([
			'if (!a) then', '!x = 1', 'elseif (!b) then', '!x = 2', 'else', '!x = 3', 'endif',
			'handle any', '!y = 1', 'elsehandle (41, 12)', '!y = 2', 'endhandle',
		]), [
			'if (!a) then', '   !x = 1', 'elseif (!b) then', '   !x = 2', 'else', '   !x = 3', 'endif',
			'handle any', '   !y = 1', 'elsehandle (41, 12)', '   !y = 2', 'endhandle',
		]);
	});

	test('indents an E3D layout form like a setup form', () => {
		assert.deepStrictEqual(format([
			'layout form !!demo dialog dock left',
			'frame .inputs |Inputs|',
			'text .name |Name| width 20 is STRING',
			'exit',
			'exit',
		]), [
			'layout form !!demo dialog dock left',
			'   frame .inputs |Inputs|',
			'      text .name |Name| width 20 is STRING',
			'   exit',
			'exit',
		]);
	});

	test('indents form contents and nested frames up to their exit', () => {
		assert.deepStrictEqual(format([
			'setup form !!demo dialog',
			'title |Demo|',
			'frame .inputs |Inputs|',
			'text .name |Name| width 20 is STRING',
			'exit',
			'button .ok |OK| callback |!this.ok()|',
			'exit',
			'',
			'define method .ok()',
			'!this.hide()',
			'endmethod',
		]), [
			'setup form !!demo dialog',
			'   title |Demo|',
			'   frame .inputs |Inputs|',
			'      text .name |Name| width 20 is STRING',
			'   exit',
			'   button .ok |OK| callback |!this.ok()|',
			'exit',
			'',
			'define method .ok()',
			'   !this.hide()',
			'endmethod',
		]);
	});

	test('re-indents -- comments, keeps block comment contents and $P lines, empties blank lines', () => {
		assert.deepStrictEqual(format([
			'define method .a()',
			'-- a comment',
			'($ block comment',
			'      keep   this    spacing',
			'$)',
			'$P Progress message',
			'      ',
			'!b = 1',
			'endmethod',
		]), [
			'define method .a()',
			'   -- a comment',
			'   ($ block comment',
			'      keep   this    spacing',
			'$)',
			'$P Progress message',
			'',
			'   !b = 1',
			'endmethod',
		]);
	});

	test('only changes leading whitespace: code, strings and trailing text stay as written', () => {
		const line = "!msg   =   'if   then   endif'   $* trailing   comment";
		assert.deepStrictEqual(format(['define method .a()', line, 'endmethod']), ['define method .a()', '   ' + line, 'endmethod']);
	});

	test('keyword case: upper and lower, never inside strings, comments, variables or methods', () => {
		const lines = [
			'define method .doIt(!if is REAL)',
			"   if (!if.eq(1) and !this.do.val) then $* if in a comment",
			"      !msg = 'if then endif'",
			'   endif',
			'endmethod',
		];
		assert.deepStrictEqual(format(lines, { keywordCase: 'upper' }), [
			'DEFINE METHOD .doIt(!if IS REAL)',
			"   IF (!if.eq(1) AND !this.do.val) THEN $* if in a comment",
			"      !msg = 'if then endif'",
			'   ENDIF',
			'ENDMETHOD',
		]);
		assert.deepStrictEqual(format(format(lines, { keywordCase: 'upper' }), { keywordCase: 'lower' }), lines);
	});

	test('pascal style: PascalCase keywords and types, lowercase operators, names as first written', () => {
		const lines = [
			'define method .getSiteName(!siteRef is DBREF) is STRING',
			'   IF (!SITEREF.set() AND !siteref.type EQ |SITE|) THEN $* if !siteref in a comment stays',
			'      !msg = object array()',
			"      !!myForm.GETSITENAME(!siteRef)",
			"      !b.callback = '!this.getsitename(!siteref)'",
			"      !c = 'endif and if stay in a string'",
			'   elseif (not !siteRef.set()) then',
			'      return !siteRef.Name',
			'   endif',
			'   do !i values !msg',
			'      skip if (!i eq 0)',
			'   enddo',
			'   handle any',
			'   endhandle',
			"   return ''",
			'ENDMETHOD',
		];
		assert.deepStrictEqual(format(lines, { keywordCase: 'pascal' }), [
			'Define Method .getSiteName(!siteRef Is DbRef) Is String',
			'   If (!siteRef.set() and !siteRef.type eq |SITE|) Then $* if !siteref in a comment stays',
			'      !msg = Object Array()',
			"      !!myForm.getSiteName(!siteRef)",
			"      !b.callback = '!this.getSiteName(!siteref)'",
			"      !c = 'endif and if stay in a string'",
			'   ElseIf (not !siteRef.set()) Then',
			'      Return !siteRef.Name',
			'   EndIf',
			'   Do !i Values !msg',
			'      Skip If (!i eq 0)',
			'   EndDo',
			'   Handle Any',
			'   EndHandle',
			"   Return ''",
			'EndMethod',
		]);
	});

	test('pascal style: built-in methods, members and unknown types keep their case; a second run changes nothing', () => {
		const lines = [
			'define object MYOBJ',
			'   member .Name is STRING',
			'   member .items is MYTYPE',
			'endobject',
			'!x = object MYOBJ()',
			'!n = !x.items.Size()',
		];
		const once = format(lines, { keywordCase: 'pascal' });
		assert.deepStrictEqual(once, [
			'Define Object MYOBJ',
			'   Member .Name Is String',
			'   Member .items Is MYTYPE',
			'EndObject',
			'!x = Object MYOBJ()',
			'!n = !x.items.Size()',
		]);
		assert.deepStrictEqual(format(once, { keywordCase: 'pascal' }), once);
	});

	test('pascal style: gadget and form words inside a form only; show, hide and kill anywhere', () => {
		const lines = [
			'layout form !!demo dialog resizable',
			'   title |Demo|',
			'   initcall |!this.init()|',
			'   path down',
			'   frame .main |Main|',
			'      button .ok |OK| callback |!this.apply()| tooltip |Apply| width 10 anchor left + top',
			'      text .name |Name| width 20 is STRING',
			'      textpane .notes |Notes| at xmin ymax width 30 height 5',
			'      option .choice |Choice| width 10',
			'   exit',
			'   button .cancel |Cancel| at xmin.main ymax.main cancel',
			'exit',
			'define method .init()',
			'   show !!demo at xr 0.3 yr 0.5',
			'   new box at e 0 n 0',
			'   hide !!demo',
			'endmethod',
		];
		assert.deepStrictEqual(format(lines, { keywordCase: 'pascal' }), [
			'Layout Form !!demo Dialog Resizable',
			'   Title |Demo|',
			'   InitCall |!this.init()|',
			'   Path Down',
			'   Frame .main |Main|',
			'      Button .ok |OK| Callback |!this.apply()| Tooltip |Apply| Width 10 Anchor Left + Top',
			'      Text .name |Name| Width 20 Is String',
			'      TextPane .notes |Notes| At Xmin Ymax Width 30 Height 5',
			'      Option .choice |Choice| Width 10',
			'   Exit',
			'   Button .cancel |Cancel| At Xmin.main Ymax.main Cancel',
			'Exit',
			'Define Method .init()',
			'   Show !!demo at xr 0.3 yr 0.5',
			'   new box at e 0 n 0',
			'   Hide !!demo',
			'EndMethod',
		]);
	});

	test('an unclosed block indents to the end of the file', () => {
		assert.deepStrictEqual(format(['define method .open()', '!a = 1', 'do !i values !l', '!b = 1']), [
			'define method .open()', '   !a = 1', '   do !i values !l', '      !b = 1',
		]);
	});

	test('formatting twice gives the same result, and the fixtures are already formatted', () => {
		const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		assert.ok(root);
		for (const name of fs.readdirSync(root).filter(file => /\.pml\w+$/.test(file))) {
			const lines: string[] = fs.readFileSync(path.join(root, name), 'utf8').split(/\r?\n/);
			const once = format(lines);
			assert.deepStrictEqual(once, lines, `${name} is not formatted`);
			assert.deepStrictEqual(format(once), once, `${name}: formatting is not stable`);
		}
	});
});

suite('Formatting in VS Code', () => {
	const messy = ['define method .a()', '!b = 1', 'do !i values !l', '!c = 1', 'enddo', 'endmethod'];
	const options: vscode.FormattingOptions = { insertSpaces: true, tabSize: 3 };

	async function applyEdits(document: vscode.TextDocument, edits: vscode.TextEdit[]): Promise<string[]> {
		const edit = new vscode.WorkspaceEdit();
		edit.set(document.uri, edits);
		await vscode.workspace.applyEdit(edit);
		return document.getText().split('\n');
	}

	test('Format Document', async () => {
		const document = await vscode.workspace.openTextDocument({ language: 'pml', content: messy.join('\n') });
		const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>('vscode.executeFormatDocumentProvider', document.uri, options);
		assert.deepStrictEqual(await applyEdits(document, edits), [
			'define method .a()', '   !b = 1', '   do !i values !l', '      !c = 1', '   enddo', 'endmethod',
		]);
	});

	test('Format Selection changes only the selected lines', async () => {
		const document = await vscode.workspace.openTextDocument({ language: 'pml', content: messy.join('\n') });
		const range = new vscode.Range(2, 0, 3, 6);
		const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>('vscode.executeFormatRangeProvider', document.uri, range, options);
		assert.deepStrictEqual(await applyEdits(document, edits), [
			'define method .a()', '!b = 1', '   do !i values !l', '      !c = 1', 'enddo', 'endmethod',
		]);
	});

	test('format on paste is on by default for PML files', () => {
		assert.strictEqual(vscode.workspace.getConfiguration('editor', { languageId: 'pml' }).get('formatOnPaste'), true);
	});
});
