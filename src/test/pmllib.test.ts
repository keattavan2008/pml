import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import { Definition, expandModules, expandPaths, moduleOf, parseDefinitions, rankByModule, receiverOwner, targetAt, variableType } from '../pmllib';

const objectFile = [
	'-- A point with a name',
	'-- ---------------------',
	'define object NAMEDPOINT',
	'   member .name is STRING',
	'   member .east is REAL',
	'endobject',
	'',
	'-- Moves the point east',
	'define method .moveEast(!distance is REAL) is REAL',
	'   !this.east = !this.east + !distance',
	'   return !this.east',
	'endmethod',
];

const formFile = [
	'layout form !!pointForm dialog',
	'   title |Point|',
	'   text .east |East| width 10 is REAL',
	'   button .apply |Apply| callback |!this.apply()|',
	'exit',
	'define method .apply()',
	'endmethod',
];

const functionFile = [
	'-- Total of the values',
	'define function !!total(!values is ARRAY) is REAL',
	'endfunction',
];

function library() {
	const object = parseDefinitions(objectFile, 'C:/lib/namedpoint.pmlobj');
	const form = parseDefinitions(formFile, 'C:/lib/pointform.pmlfrm');
	const fn = parseDefinitions(functionFile, 'C:/lib/total.pmlfnc');
	return { functions: fn.functions, objects: object.objects, forms: form.forms };
}

/** Polls the completion list until it contains the label or the time is up (the library is read in the background). */
async function completionLabels(content: string, line: number, character: number, wanted: string): Promise<string[]> {
	const document = await vscode.workspace.openTextDocument({ language: 'pml', content });
	await vscode.window.showTextDocument(document);
	let labels: string[] = [];
	for (let attempt = 0; attempt < 40; attempt++) {
		const list = await vscode.commands.executeCommand<vscode.CompletionList>(
			'vscode.executeCompletionItemProvider', document.uri, new vscode.Position(line, character));
		labels = list.items.map(item => typeof item.label === 'string' ? item.label : item.label.label);
		if (labels.includes(wanted)) {
			break;
		}
		await new Promise(resolve => setTimeout(resolve, 100));
	}
	return labels;
}

suite('PMLLIB', () => {
	test('reads functions, objects with members and methods, and forms with gadgets and methods', () => {
		const lib = library();
		const fn = lib.functions.get('!!total')!;
		assert.deepStrictEqual([fn.name, fn.parameters, fn.type, fn.documentation, fn.line], ['!!total', '(!values is ARRAY)', 'REAL', 'Total of the values', 1]);

		const object = lib.objects.get('namedpoint')!;
		assert.strictEqual(object.documentation, 'A point with a name');
		assert.deepStrictEqual(object.fields.map(f => `${f.name} ${f.type}`), ['.name STRING', '.east REAL']);
		assert.deepStrictEqual(object.methods.map(m => [m.name, m.parameters, m.type, m.documentation]),
			[['.moveEast', '(!distance is REAL)', 'REAL', 'Moves the point east']]);

		const form = lib.forms.get('!!pointform')!;
		assert.deepStrictEqual(form.fields.map(f => `${f.name} ${f.type}`), ['.east text', '.apply button']);
		assert.deepStrictEqual(form.methods.map(m => m.name), ['.apply']);
	});

	test('the module is the folder above Forms, Functions, Objects or Commands; otherwise the file\'s own folder', () => {
		assert.strictEqual(moduleOf('C:/PMLLIB/design/functions/cvtrace.pmlfnc'), 'design');
		assert.strictEqual(moduleOf('C:/PMLLIB/HVAC/Forms/hvacAssemblyCreate.pmlfrm'), 'hvac');
		assert.strictEqual(moduleOf('C:/PMLLIB/supports/design/objects/a.pmlobj'), 'design');
		assert.strictEqual(moduleOf('C:/PMLLIB/sdnf/upgrade/sdnfudaeleladd.pmlfnc'), 'upgrade');
	});

	test('suggestions: own module first, then shared modules, then the others, or those hidden', () => {
		const def = (file: string) => ({ name: file, file, module: moduleOf(file) } as Definition);
		const all = [def('C:/L/hvac/functions/a.pmlfnc'), def('C:/L/common/functions/b.pmlfnc'), def('C:/L/design/functions/c.pmlfnc'), def('C:/L/design/forms/mine.pmlfrm')];
		const names = (ranked: [Definition, number][]) => ranked.map(([d, rank]) => `${rank} ${d.module}`);
		const current = 'C:/L/design/forms/mine.pmlfrm';
		assert.deepStrictEqual(names(rankByModule(all, current, ['common'], false)), ['2 hvac', '1 common', '0 design'], 'own file left out');
		assert.deepStrictEqual(names(rankByModule(all, current, ['common'], true)), ['1 common', '0 design']);
		assert.deepStrictEqual(names(rankByModule(all, undefined, ['common'], true)), ['2 hvac', '1 common', '2 design', '2 design'],
			'an untitled file is in no module: everything is offered');
	});

	test('paths: split on ; as in the PMLLIB variable, %NAME% expanded, quotes and blanks removed', () => {
		const env = { PMLLIB: 'C:\\A;D:\\B', HOME: 'C:\\Users\\me' };
		assert.deepStrictEqual(expandPaths(['\\\\server\\share\\PMLLIB; "C:\\Work\\PML LIB" ;', '%HOME%\\PMLLIB', '%PMLLIB%', '%UNKNOWN%\\x'], env),
			['\\\\server\\share\\PMLLIB', 'C:\\Work\\PML LIB', 'C:\\Users\\me\\PMLLIB', 'C:\\A', 'D:\\B', '%UNKNOWN%\\x']);
		assert.deepStrictEqual(expandModules(['common; IVTools', 'admin,design', ' ']), ['common', 'ivtools', 'admin', 'design']);
	});

	test('finds the object type of a variable', () => {
		const lines = ['!p = object NamedPoint()', '!q is NAMEDPOINT', '!!r = object NAMEDPOINT()'];
		assert.strictEqual(variableType(lines, '!p'), 'namedpoint');
		assert.strictEqual(variableType(lines, '!q'), 'namedpoint');
		assert.strictEqual(variableType(lines, '!!r'), 'namedpoint');
		assert.strictEqual(variableType(lines, '!x'), undefined);
		assert.strictEqual(receiverOwner(library(), lines, '!p')?.name, 'NAMEDPOINT');
		assert.strictEqual(receiverOwner(library(), lines, '!!POINTFORM')?.name, '!!pointForm');
	});

	test('finds the definition under the cursor', () => {
		const lib = library();
		const lines = ['!t = !!TOTAL(!v)', '!p = object NAMEDPOINT()', '!p.moveEast(5)', 'show !!pointForm', '!!pointForm.east.val = 1', '!a = NAMEDPOINT'];
		assert.strictEqual(targetAt(lib, lines, 0, 8)?.target.definition.name, '!!total');
		assert.strictEqual(targetAt(lib, lines, 1, 15)?.target.kind, 'object');
		assert.strictEqual(targetAt(lib, lines, 2, 6)?.target.definition.name, '.moveEast');
		assert.strictEqual(targetAt(lib, lines, 3, 8)?.target.kind, 'form');
		assert.strictEqual(targetAt(lib, lines, 4, 14)?.target.kind, 'field');
		assert.strictEqual(targetAt(lib, lines, 5, 8), undefined, 'a bare word is not taken as an object type');
	});

	test('VS Code offers the functions, objects and forms of the workspace in other files', async () => {
		assert.ok((await completionLabels('!x = !!', 0, 7, '!!sampleCount')).includes('!!sampleCount'));
		assert.ok((await completionLabels('show !!', 0, 7, '!!sampleForm')).includes('!!sampleForm'));
		assert.ok((await completionLabels('!o = object SAMP', 0, 16, 'SAMPLEOBJECT')).includes('SAMPLEOBJECT'));
		const methods = await completionLabels('!o = object SAMPLEOBJECT()\n!o.', 1, 3, 'rename');
		assert.ok(methods.includes('rename') && methods.includes('name'), methods.join(', '));
	});

	test('Go to Definition opens the defining file', async () => {
		const document = await vscode.workspace.openTextDocument({ language: 'pml', content: '!n = !!sampleCount(!list)' });
		let locations: vscode.Location[] = [];
		for (let attempt = 0; attempt < 40 && !locations.length; attempt++) {
			locations = await vscode.commands.executeCommand<vscode.Location[]>('vscode.executeDefinitionProvider', document.uri, new vscode.Position(0, 9));
			if (!locations.length) {
				await new Promise(resolve => setTimeout(resolve, 100));
			}
		}
		assert.strictEqual(path.basename(locations[0]?.uri.fsPath ?? ''), 'sampleCount.pmlfnc');
		assert.strictEqual(locations[0].range.start.line, 1);
	});
});
