import * as assert from 'assert';
import * as vscode from 'vscode';
import { parsePml, PmlNode } from '../blocks';
import { formatLines } from '../formatter';
import { caseTemplate, gadgetAttributes, SNIPPETS } from '../gadgets';
import { codeOnly } from '../textContext';
import { expand } from './snippets.test';

function allNodes(nodes: PmlNode[]): PmlNode[] {
	return nodes.flatMap(node => [node, ...allNodes(node.children)]);
}

/** Ids of the attributes offered with the cursor at the end of the gadget line (strings blanked, as the provider does). */
function offered(line: string): string[] | undefined {
	return gadgetAttributes(codeOnly([line])[0], line.length)?.map(attribute => attribute.id);
}

async function labelsAt(content: string, line: number, character: number, description?: string): Promise<string[]> {
	const document = await vscode.workspace.openTextDocument({ language: 'pml', content });
	await vscode.window.showTextDocument(document);
	const list = await vscode.commands.executeCommand<vscode.CompletionList>(
		'vscode.executeCompletionItemProvider', document.uri, new vscode.Position(line, character));
	return list.items
		.filter(item => !description || (typeof item.label !== 'string' && item.label.description === description))
		.map(item => typeof item.label === 'string' ? item.label : item.label.label);
}

suite('Gadgets', () => {
	for (const snippet of SNIPPETS) {
		test(`"${snippet.label}" expands to closed PML, with |...| strings, inside a form`, () => {
			const body = expand(caseTemplate(snippet.template, 'lower').split('\n'));
			const lines = ['layout form !!test', ...body, 'exit'];
			assert.ok(!body.join('\n').includes('$'), `unexpanded placeholder in: ${body.join(' / ')}`);
			assert.ok(!snippet.template.includes("'"), 'use |...| instead of quotes');
			const nodes = allNodes(parsePml(lines));
			assert.deepStrictEqual(nodes.filter(node => !node.closed).map(node => node.kind), [], lines.join('\n'));
		});

		test(`"${snippet.label}" in pascal style is already formatted`, () => {
			const body = expand(caseTemplate(snippet.template, 'pascal').split('\n')).map(line => line.trim());
			const lines = ['Layout Form !!test', ...body, 'Exit'];
			const formatted = formatLines(lines, { insertSpaces: true, tabSize: 3, keywordCase: 'pascal' }).map(line => line.trim());
			assert.deepStrictEqual(formatted, lines);
		});
	}

	test('keywords follow the keywordCase setting; placeholders do not', () => {
		const template = '{Button} .${1:apply} |${2:Apply}| {Callback} |!this.${3:$1}()|';
		assert.strictEqual(caseTemplate(template, 'pascal'), 'Button .${1:apply} |${2:Apply}| Callback |!this.${3:$1}()|');
		assert.strictEqual(caseTemplate(template, 'upper'), 'BUTTON .${1:apply} |${2:Apply}| CALLBACK |!this.${3:$1}()|');
		assert.strictEqual(caseTemplate(template, 'preserve'), 'button .${1:apply} |${2:Apply}| callback |!this.${3:$1}()|');
	});

	test('a button offers its attributes; attributes already on the line are not offered again', () => {
		assert.deepStrictEqual(offered('button .ok |OK| '),
			['linkLabel', 'toggle', 'at', 'callback', 'tooltip', 'anchor', 'dock', 'background', 'pixmap', 'childForm', 'size', 'control']);
		assert.deepStrictEqual(offered('button .ok |OK| callback |!this.ok()| wid 10 '), ['tooltip', 'childForm', 'control']);
	});

	test('attributes follow the order of the syntax graph', () => {
		// After the size: a child form (same loop as the size), the control type and the closing tooltip.
		assert.deepStrictEqual(offered('Button .ok |OK| Width 10 Height 1 '), ['tooltip', 'childForm', 'control']);
		// After "is STRING" a text field only takes a format and a tooltip.
		assert.deepStrictEqual(offered('text .name |Name| width 20 is STRING '), ['tooltip', 'format']);
		// A selector needs its size before DATABASE.
		assert.deepStrictEqual(offered('selector .mem |Members| single '), ['tooltip', 'listSize', 'database', 'auto']);
	});

	test('a link label takes no toggle, background, pixmap or control type', () => {
		assert.deepStrictEqual(offered('button .next linklabel |Next| '), ['at', 'callback', 'tooltip', 'anchor', 'dock', 'childForm', 'size']);
		assert.ok(!offered('button .b |B| toggle ')?.includes('linkLabel'));
	});

	test('names and strings on the line are not mistaken for attributes', () => {
		assert.ok(offered('button .width |Callback text| ')?.includes('size'));
		assert.ok(offered('button .width |Callback text| ')?.includes('callback'));
		assert.strictEqual(offered('!a = 1 '), undefined);
		assert.strictEqual(offered('button .ok'), undefined);
	});

	test('VS Code offers gadget snippets at the start of a line inside a form only', async () => {
		const content = 'layout form !!test\n\nexit\n\ndefine method .test()\n\nendmethod';
		const inForm = await labelsAt(content, 1, 0);
		for (const label of ['button', 'button full', 'text full', 'list columns', 'frame tabset', 'radiogroup']) {
			assert.ok(inForm.includes(label), `"${label}" is not offered in the form`);
		}
		assert.ok(!(await labelsAt(content, 5, 0)).includes('button full'), 'gadgets are offered in a method');
	});

	test('VS Code offers the attributes of the gadget on the line', async () => {
		const content = 'layout form !!test\n   Button .ok |OK| Callback |!this.ok()| \nexit';
		const labels = (await labelsAt(content, 1, 41, 'attribute')).map(label => label.toLowerCase());
		for (const label of ['width height', 'at xmin ymax', 'tooltip', 'anchor', 'background']) {
			assert.ok(labels.includes(label), `"${label}" is not offered: ${labels.join(', ')}`);
		}
		assert.ok(!labels.includes('callback'), 'Callback is already on the line');
	});
});
