import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';

const EXTENSION_ID = 'angelincalu.pml';

function fixture(name: string): vscode.Uri {
	const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
	assert.ok(root, 'tests must run with test/fixtures as the workspace folder');
	return vscode.Uri.file(path.join(root, name));
}

async function open(name: string): Promise<vscode.TextDocument> {
	const document = await vscode.workspace.openTextDocument(fixture(name));
	await vscode.window.showTextDocument(document);
	return document;
}

/**
 * Labels of the completions this extension's code offers. Left out, because VS Code adds them itself:
 * word suggestions (kind Text, words found in open documents) whenever no extension returns items,
 * and the snippets from snippets/*.json, which VS Code offers in any context.
 */
async function completionLabels(document: vscode.TextDocument, position: vscode.Position, triggerCharacter?: string): Promise<string[]> {
	const list = await vscode.commands.executeCommand<vscode.CompletionList>(
		'vscode.executeCompletionItemProvider', document.uri, position, triggerCharacter);
	return list.items
		.filter(item => item.kind !== vscode.CompletionItemKind.Text && item.kind !== vscode.CompletionItemKind.Snippet)
		.map(item => typeof item.label === 'string' ? item.label : item.label.label);
}

/** Opens an unsaved PML document; returns it with the position at the end of the given line. */
async function openText(lines: string[], line: number): Promise<[vscode.TextDocument, vscode.Position]> {
	const document = await vscode.workspace.openTextDocument({ language: 'pml', content: lines.join('\n') });
	await vscode.window.showTextDocument(document);
	return [document, new vscode.Position(line, lines[line].length)];
}

const objectWithMethods = [
	'define method .sampleObject()',
	'   !this.',
	'   !item.',
	'endmethod',
	'define method .rename(!newName is STRING)',
	'endmethod',
];

/** The outline as indented "name detail" lines. */
async function outline(document: vscode.TextDocument): Promise<string[]> {
	const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
		'vscode.executeDocumentSymbolProvider', document.uri);
	const lines = (items: vscode.DocumentSymbol[], indent: string): string[] => items.flatMap(symbol => [
		`${indent}${symbol.name}${symbol.detail ? ' ' + symbol.detail : ''}`,
		...lines(symbol.children, indent + '  '),
	]);
	return lines(symbols ?? [], '');
}

suite('Activation', () => {
	test('activates when a PML file is opened', async () => {
		await open('sampleCount.pmlfnc');
		const extension = vscode.extensions.getExtension(EXTENSION_ID);
		assert.ok(extension, `extension ${EXTENSION_ID} not found`);
		await extension.activate();
		assert.strictEqual(extension.isActive, true);
	});

	for (const name of ['sampleCount.pmlfnc', 'sampleobject.pmlobj', 'sampleform.pmlfrm']) {
		test(`${path.extname(name)} files use the pml language`, async () => {
			const document = await open(name);
			assert.strictEqual(document.languageId, 'pml');
		});
	}
});

suite('Completion', () => {
	test('offers PML keywords', async () => {
		const document = await open('sampleCount.pmlfnc');
		const labels = await completionLabels(document, new vscode.Position(3, 3));
		for (const keyword of ['define', 'endif', 'enddo']) {
			assert.ok(labels.includes(keyword), `missing keyword "${keyword}"`);
		}
	});

	test('offers the variables of the document being edited', async () => {
		const document = await open('sampleCount.pmlfnc');
		const labels = await completionLabels(document, new vscode.Position(3, 3));
		for (const variable of ['!total', '!items']) {
			assert.ok(labels.includes(variable), `missing variable "${variable}"`);
		}
	});

	test('does not offer variables from another document', async () => {
		await open('sampleCount.pmlfnc');
		const document = await open('sampleform.pmlfrm');
		const labels = await completionLabels(document, new vscode.Position(8, 0));
		assert.ok(!labels.includes('!total'), '"!total" belongs to sampleCount.pmlfnc');
	});

	test('offers variables added after the document was opened', async () => {
		const [document, position] = await openText(['!first = 1', ''], 1);
		const editor = vscode.window.activeTextEditor;
		assert.ok(editor);
		await editor.edit(edit => edit.insert(position, '!second = 2\n'));
		const labels = await completionLabels(document, new vscode.Position(2, 0));
		assert.ok(labels.includes('!second'), 'missing variable "!second"');
	});

	test('offers variables as first written, once per name in any case', async () => {
		const lines = [
			'define method .first()',
			'   !newName = 1',
			'endmethod',
			'define method .second()',
			'   !NEWNAME = 2',
			'   !THIS.first()',
			'   ',
			'endmethod',
		];
		const [document, position] = await openText(lines, 6);
		const labels = await completionLabels(document, position);
		const variables = labels.filter(label => label.toLowerCase() === '!newname');
		assert.deepStrictEqual(variables, ['!newName']);
		assert.ok(!labels.some(label => label.toLowerCase() === '!this'), '"!THIS" is not a variable');
	});

	const variableLines = [
		'define function !!caseTest()',
		'   !newName = 1',
		'   !n',
		'endfunction',
	];

	async function variableItems(lines: string[], line: number, triggerCharacter?: string): Promise<vscode.CompletionItem[]> {
		const [document, position] = await openText(lines, line);
		const list = await vscode.commands.executeCommand<vscode.CompletionList>(
			'vscode.executeCompletionItemProvider', document.uri, position, triggerCharacter);
		// VS Code adds words from the file and snippets on its own; only the extension's items matter here.
		return list.items.filter(item => item.kind !== vscode.CompletionItemKind.Text && item.kind !== vscode.CompletionItemKind.Snippet);
	}

	const labelOf = (item: vscode.CompletionItem) => typeof item.label === 'string' ? item.label : item.label.label;

	test('after "!" offers only variables, not keywords or methods', async () => {
		const items = await variableItems(variableLines, 2);
		assert.ok(items.some(item => labelOf(item) === '!newName'), 'missing variable "!newName"');
		const others = items.filter(item => item.kind !== vscode.CompletionItemKind.Variable).map(labelOf);
		assert.deepStrictEqual(others, []);
	});

	test('"!" alone triggers the variables', async () => {
		const lines = variableLines.map(line => line === '   !n' ? '   !' : line);
		const items = await variableItems(lines, 2, '!');
		assert.ok(items.some(item => labelOf(item) === '!newName'), 'missing variable "!newName"');
	});

	test('a picked variable replaces the "!" already typed', async () => {
		const items = await variableItems(variableLines, 2);
		const item = items.find(candidate => labelOf(candidate) === '!newName');
		assert.ok(item?.range, '"!newName" has no replace range');
		const range = item.range instanceof vscode.Range ? item.range : item.range.replacing;
		assert.deepStrictEqual([range.start.character, range.end.character], [3, 5]);
	});

	test('offers global variables with "!!"', async () => {
		const lines = variableLines.map(line => line === '   !n' ? '   !!c' : line);
		const labels = (await variableItems(lines, 2)).map(labelOf);
		assert.ok(labels.includes('!!caseTest'), 'missing global "!!caseTest"');
		assert.ok(!labels.includes('!caseTest'), '"!!caseTest" is global, not local');
	});

	test('offers the methods of the file after "!this."', async () => {
		const [document, position] = await openText(objectWithMethods, 1);
		const labels = await completionLabels(document, position, '.');
		assert.ok(labels.includes('rename'), 'missing method "rename"');
	});

	test('offers members, gadgets and frames of the form after "!this."', async () => {
		const document = await open('nestedform.pmlfrm');
		const line = document.getText().split(/\r?\n/).findIndex(text => text.includes('!this.count = 0'));
		const position = new vscode.Position(line, document.lineAt(line).text.indexOf('!this.') + '!this.'.length);
		const list = await vscode.commands.executeCommand<vscode.CompletionList>(
			'vscode.executeCompletionItemProvider', document.uri, position, '.');
		// VS Code adds words from the file on its own (kind Text); keep the extension's items, fields after methods.
		const own = list.items.filter(item => item.kind !== vscode.CompletionItemKind.Text && item.kind !== vscode.CompletionItemKind.Snippet);
		const items = new Map(own.map(item => [typeof item.label === 'string' ? item.label : item.label.label, item]));
		// Gadgets inside frames, even nested ones, are reached directly from the form.
		for (const name of ['count', 'name', 'active', 'items', 'apply', 'inputs', 'inner']) {
			assert.ok(items.has(name), `missing "${name}"`);
		}
		assert.strictEqual(items.get('count')?.kind, vscode.CompletionItemKind.Field);
		assert.strictEqual(items.get('count')?.detail, 'member is REAL');
		assert.strictEqual(items.get('items')?.kind, vscode.CompletionItemKind.Property);
		assert.strictEqual(items.get('items')?.detail, 'list');
		assert.strictEqual(items.get('inner')?.detail, 'frame');
		// "apply" is both a button and a method: both are offered.
		const apply = own.filter(item => (typeof item.label === 'string' ? item.label : item.label.label) === 'apply');
		assert.deepStrictEqual(apply.map(item => item.kind).sort(), [vscode.CompletionItemKind.Method, vscode.CompletionItemKind.Property].sort());
	});

	test('offers the methods after "!THIS." in uppercase', async () => {
		const lines = objectWithMethods.map(line => line.replace('!this.', '!THIS.'));
		const [document, position] = await openText(lines, 1);
		const labels = await completionLabels(document, position, '.');
		assert.ok(labels.includes('rename'), 'missing method "rename"');
	});

	test('a picked method inserts the call, not its parameter declarations', async () => {
		const [document, position] = await openText(objectWithMethods, 1);
		const list = await vscode.commands.executeCommand<vscode.CompletionList>(
			'vscode.executeCompletionItemProvider', document.uri, position, '.');
		const insertTextOf = (label: string) => {
			const item = list.items.find(candidate => candidate.label === label);
			assert.ok(item, `missing method "${label}"`);
			return typeof item.insertText === 'string' ? item.insertText : item.insertText?.value;
		};
		assert.strictEqual(insertTextOf('rename'), 'rename($1)');
		assert.strictEqual(insertTextOf('sampleObject'), 'sampleObject()');
	});

	test('offers nothing inside a comment', async () => {
		const [document, position] = await openText(['!total = 0', '-- count the ', '$* !this.'], 1);
		assert.deepStrictEqual(await completionLabels(document, position), []);
		const [, afterThis] = await openText(['!total = 0', '-- count the ', '$* !this.'], 2);
		assert.deepStrictEqual(await completionLabels(document, afterThis, '.'), []);
	});

	test('offers no keywords or variables inside a string', async () => {
		const [document, position] = await openText(['!total = 0', "!message = 'enddo and !tot"], 1);
		const labels = await completionLabels(document, position);
		assert.ok(!labels.includes('enddo'), 'keyword offered inside a string');
		assert.ok(!labels.includes('!total'), 'variable offered inside a string');
	});

	test('offers the methods after "!this." inside a callback string', async () => {
		const lines = [...objectWithMethods, "button .ok |OK| callback |!this."];
		const [document, position] = await openText(lines, lines.length - 1);
		const labels = await completionLabels(document, position, '.');
		assert.ok(labels.includes('rename'), 'missing method "rename"');
	});

	test('does not offer the methods of the file after another variable', async () => {
		const [document, position] = await openText(objectWithMethods, 2);
		const labels = await completionLabels(document, position, '.');
		assert.ok(!labels.includes('rename'), 'method offered after "!item."');
	});
});

suite('Words of the file', () => {
	const lines = [
		'define method .exportResults()',
		'   !browser = object PMLFileBrowser(|Save|)',
		'   !browser.show(!exportPath)',
		'   PML',
		'   ',
		'   !this.',
		'endmethod',
	];

	/** The words offered: VS Code's own word suggestions only appear when no extension offers anything. */
	async function words(line: number, column?: number): Promise<vscode.CompletionItem[]> {
		const [document, end] = await openText(lines, line);
		const list = await vscode.commands.executeCommand<vscode.CompletionList>(
			'vscode.executeCompletionItemProvider', document.uri, column === undefined ? end : new vscode.Position(line, column));
		return list.items.filter(item => item.kind === vscode.CompletionItemKind.Text);
	}

	const labelOf = (item: vscode.CompletionItem) => typeof item.label === 'string' ? item.label : item.label.label;

	test('offers words already typed in the file, as written', async () => {
		const labels = (await words(4)).map(labelOf);
		for (const word of ['PMLFileBrowser', 'exportResults', 'Save']) {
			assert.ok(labels.includes(word), `missing word "${word}"`);
		}
	});

	test('does not offer keywords, variables or short words as words', async () => {
		const labels = (await words(4)).map(labelOf);
		for (const word of ['define', 'object', 'endmethod', 'show', 'browser', 'exportPath', 'this']) {
			assert.ok(!labels.includes(word), `"${word}" offered as a word`);
		}
	});

	test('does not offer the word being typed back', async () => {
		const labels = (await words(3)).map(labelOf);
		assert.ok(!labels.includes('PML'), '"PML" is the word being typed');
	});

	test('ranks words below other suggestions', async () => {
		const item = (await words(4)).find(candidate => labelOf(candidate) === 'PMLFileBrowser');
		assert.ok(item?.sortText?.startsWith('~'), 'words should sort after keywords and variables');
	});

	test('offers no words after "!" or "!this."', async () => {
		assert.deepStrictEqual((await words(5)).map(labelOf), []);
		assert.deepStrictEqual((await words(2, 4)).map(labelOf), []);
	});

	test('a variable is one word with its "!" or "!!"', async () => {
		const document = await vscode.workspace.openTextDocument({ language: 'pml', content: '!!myGlobal = !local.size()' });
		const word = (column: number) => document.getText(document.getWordRangeAtPosition(new vscode.Position(0, column)));
		assert.strictEqual(word(4), '!!myGlobal');
		assert.strictEqual(word(16), '!local');
		assert.strictEqual(word(21), 'size');
	});
});

suite('Outline', () => {
	test('function, with its parameters as detail', async () => {
		assert.deepStrictEqual(await outline(await open('sampleCount.pmlfnc')), ['!!sampleCount (!items is ARRAY)']);
	});

	test('function written in uppercase', async () => {
		assert.deepStrictEqual(await outline(await open('upperCount.pmlfnc')), ['!!upperCount (!items IS ARRAY)']);
	});

	test('object > member and methods', async () => {
		assert.deepStrictEqual(await outline(await open('sampleobject.pmlobj')), [
			'SAMPLEOBJECT',
			'  .name STRING',
			'  .sampleObject ()',
			'  .rename (!newName is STRING)',
		]);
	});

	test('form > frames, gadgets, member and methods', async () => {
		assert.deepStrictEqual(await outline(await open('nestedform.pmlfrm')), [
			'!!nestedForm',
			'  .count REAL',
			'  .inputs',
			'    .name text',
			'    .active toggle',
			'  .results',
			'    .inner',
			'      .items list',
			'  .apply button',
			'  .nestedForm ()',
			'  .apply ()',
		]);
	});

	test('symbols cover their whole block, and select the name', async () => {
		const document = await open('nestedform.pmlfrm');
		const [form] = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', document.uri);
		assert.strictEqual(form.range.start.line, 1);
		const lastEndmethod = document.getText().split(/\r?\n/).lastIndexOf('endmethod');
		assert.strictEqual(form.range.end.line, lastEndmethod, 'form range should reach its last method');
		assert.strictEqual(document.getText(form.selectionRange), '!!nestedForm');
		const apply = form.children.find(symbol => symbol.name === '.apply' && symbol.kind === vscode.SymbolKind.Method);
		assert.ok(apply);
		assert.strictEqual(document.lineAt(apply.range.end.line).text, 'endmethod');
	});
});
