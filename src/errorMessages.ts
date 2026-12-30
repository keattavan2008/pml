import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

/**
 * Error descriptions for `handle (module, number)` lines.
 *
 * The texts are AVEVA's, so none are shipped. A macro written by this extension asks the product's own
 * `!!messageFile` object for every message and saves them on the user's machine; the extension reads that file.
 * Each message starts a line `@@ module number text`; lines without `@@` continue the previous text.
 */

/** `handle (41, 12)`, `elsehandle (2, 113) (2, 114)`: a handle line with error codes and nothing after them. */
const HANDLE_LINE = /^(\s*(?:else)?handle\s*((?:\(\s*\d+\s*,\s*\d+\s*\)\s*,?\s*)+))$/i;
const CODE = /\(\s*(\d+)\s*,\s*(\d+)\s*\)/g;
/** The longest description written into a comment; hover shows the full text. */
const MAX_COMMENT = 120;

export type Messages = Map<string, string>;

const key = (module: string | number, number: string | number) => `${Number(module)},${Number(number)}`;

/** Reads the exported list: `@@ module number text` lines, continued by lines without `@@`. */
export function parseMessages(text: string): Messages {
	const messages: Messages = new Map();
	let last: string | undefined;
	// PML writes the file with a UTF-8 byte order mark.
	for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
		const entry = /^@@ (\d+) (\d+) ?(.*)$/.exec(line);
		if (entry) {
			last = key(entry[1], entry[2]);
			messages.set(last, entry[3].trim());
		} else if (last && line.trim() && !/^[\s=*-]+$/.test(line)) {
			// A continued line; underlines such as ===== under a heading are left out.
			messages.set(last, `${messages.get(last)} ${line.trim()}`.trim());
		}
	}
	return messages;
}

/** The error codes of a handle line that has no comment yet, or undefined for any other line. */
export function handleCodes(line: string): [number, number][] | undefined {
	const match = HANDLE_LINE.exec(line);
	return match ? [...match[2].matchAll(CODE)].map(code => [Number(code[1]), Number(code[2])]) : undefined;
}

/** A handle line with codes, and its `$*` comment if it has one. Group 1: up to the last code; group 3: the comment. */
const HANDLE_WITH_COMMENT = /^(\s*(?:else)?handle\s*(?:\(\s*\d+\s*,\s*\d+\s*\)\s*,?\s*)*\(\s*\d+\s*,\s*\d+\s*\))\s*(\$\*\s*(.*?))?\s*$/i;

const normalise = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Every message text as written in a comment, per message list. */
const commentTexts = new WeakMap<Messages, Set<string>>();

/** The comment that describes the codes; undefined when none of them has a text. */
function describeCodes(codes: [number, number][], messages: Messages): string | undefined {
	// Some messages have no text in AVEVA's list: nothing to write for those.
	const known = codes.filter(([module, number]) => messages.get(key(module, number)));
	if (known.length === 0) {
		return undefined;
	}
	const texts = known.map(([module, number]) => {
		const text = normalise(messages.get(key(module, number))!);
		return codes.length > 1 ? `${module},${number}: ${text}` : text;
	});
	let comment = texts.join('; ');
	if (comment.length > MAX_COMMENT) {
		comment = comment.substring(0, MAX_COMMENT - 1).trimEnd() + '…';
	}
	return comment;
}

/**
 * Whether a comment is a description written by this extension (for any codes), so it may be replaced. A comment
 * typed by the user is never changed.
 */
export function isDescription(comment: string, messages: Messages): boolean {
	let texts = commentTexts.get(messages);
	if (!texts) {
		texts = new Set([...messages.values()].map(normalise).filter(text => text));
		commentTexts.set(messages, texts);
	}
	const known = texts;
	const truncated = comment.endsWith('…');
	const matches = (text: string, piece: string, last: boolean) =>
		text === piece || (last && truncated && text.startsWith(piece.replace(/…$/, '').trimEnd()));

	const pieces = comment.split('; ');
	const coded = pieces.map(piece => /^(\d+),(\d+): (.*)$/.exec(piece));
	if (coded.every(match => match)) {
		return coded.every((match, index) =>
			matches(normalise(messages.get(key(match![1], match![2])) ?? ''), match![3], index === pieces.length - 1));
	}
	return truncated ? [...known].some(text => matches(text, comment, true)) : known.has(comment);
}

/**
 * The new text of a handle line: its description added, or its old description replaced when the codes changed.
 * `start` is where the line changes (after the last code). Undefined when the line stays as it is: no codes with a
 * text, a comment typed by the user, or a description that is already right.
 */
export function describeChange(line: string, messages: Messages, onlyUpdate = false): { start: number; text: string } | undefined {
	const match = HANDLE_WITH_COMMENT.exec(line);
	if (!match || /^\s*-/.test(line)) {
		return undefined;
	}
	const old = match[3];
	if (old === undefined ? onlyUpdate : !isDescription(old, messages)) {
		return undefined;
	}
	const codes = [...match[1].matchAll(CODE)].map(code => [Number(code[1]), Number(code[2])] as [number, number]);
	const comment = describeCodes(codes, messages);
	// Codes without a text (also while a number is being typed) keep the old description.
	if (!comment || comment === old) {
		return undefined;
	}
	return { start: match[1].length, text: ` $* ${comment}` };
}

/** `handle (54, 25)` → `handle (54, 25) $* design elements not found`; undefined when nothing changes. */
export function describeLine(line: string, messages: Messages): string | undefined {
	const change = describeChange(line, messages);
	return change ? line.substring(0, change.start) + change.text : undefined;
}

/** The macro that exports the messages to `target`. Our own code; it contains no AVEVA texts. */
export function exportMacro(target: string, macroFile: string): string {
	return [
		'-- Exports the PML message list for the VS Code PML extension (error descriptions on handle lines).',
		'-- Written by the extension. Run it once in E3D, UE or Admin, for each product version:',
		`--   $m/${macroFile.replace(/\\/g, '/')}`,
		'-- Each message becomes a line "@@ module number text" in the file below.',
		'',
		'if (undefined(!!messageFile)) then',
		'   $P !!messageFile is not loaded in this module: run the macro in E3D, UE or Admin.',
		'   return',
		'endif',
		'',
		`!target = |${target}|`,
		'!lines = ARRAY()',
		'!modules = !!messageFile.modules()',
		'do !module values !modules',
		'   !numbers = !!messageFile.messages(!module)',
		'   do !number values !numbers',
		'      !text = !!messageFile.getMessage(!module, !number)',
		"      !lines.append('@@ ' & !module.string() & ' ' & !number.string() & ' ' & !text)",
		'   enddo',
		'enddo',
		'',
		'!file = object FILE(!target)',
		"!file.writeFile('OVERWRITE', !lines)",
		'!count = !lines.size()',
		'$P Exported $!count messages to $!target',
		'',
	].join('\r\n');
}

function messagesPath(): string {
	const setting = vscode.workspace.getConfiguration('pml.errorMessages').get<string>('path', '').trim();
	return setting ? setting.replace(/^~(?=[\\/])/, os.homedir()) : path.join(os.homedir(), '.pml', 'messages.txt');
}

/** The exported list, re-read when the file changes; empty when there is none. */
class MessageStore {
	private file = '';
	private modified = -1;
	private messages: Messages = new Map();

	get(): Messages {
		const file = messagesPath();
		try {
			const modified = fs.statSync(file).mtimeMs;
			if (file !== this.file || modified !== this.modified) {
				this.messages = parseMessages(fs.readFileSync(file, 'utf8'));
				this.file = file;
				this.modified = modified;
			}
		} catch {
			this.messages = new Map();
			this.file = '';
			this.modified = -1;
		}
		return this.messages;
	}
}

export function registerErrorMessages(context: vscode.ExtensionContext): void {
	const store = new MessageStore();

	/** Adds or updates descriptions; only the text after the last code changes, so the cursor stays where it is. */
	const describeLines = (document: vscode.TextDocument, lineNumbers: number[], onlyUpdate = false): vscode.WorkspaceEdit | undefined => {
		const messages = store.get();
		if (messages.size === 0) {
			return undefined;
		}
		const edit = new vscode.WorkspaceEdit();
		let changes = 0;
		for (const lineNumber of lineNumbers) {
			const line = document.lineAt(lineNumber);
			const change = describeChange(line.text, messages, onlyUpdate);
			if (change) {
				edit.replace(document.uri, new vscode.Range(lineNumber, change.start, lineNumber, line.text.length), change.text);
				changes++;
			}
		}
		return changes ? edit : undefined;
	};

	context.subscriptions.push(
		// Enter at the end of a handle line adds its description; editing the codes of a described line updates it.
		vscode.workspace.onDidChangeTextDocument(event => {
			const document = event.document;
			if (document.languageId !== 'pml' || event.contentChanges.length !== 1
				|| !vscode.workspace.getConfiguration('pml.errorMessages', document).get<boolean>('comment', true)) {
				return;
			}
			const change = event.contentChanges[0];
			let edit: vscode.WorkspaceEdit | undefined;
			if (/^\r?\n[ \t]*$/.test(change.text)) {
				edit = describeLines(document, [change.range.start.line]);
			} else if (!/[\r\n]/.test(change.text) && change.range.isSingleLine) {
				edit = describeLines(document, [change.range.start.line], true);
			}
			if (edit) {
				void vscode.workspace.applyEdit(edit);
			}
		}),

		vscode.languages.registerHoverProvider('pml', {
			provideHover(document, position) {
				const text = document.lineAt(position.line).text;
				if (!/^\s*(?:else)?handle\s*\(/i.test(text)) {
					return undefined;
				}
				for (const code of text.matchAll(CODE)) {
					const start = code.index ?? 0;
					if (position.character >= start && position.character <= start + code[0].length) {
						const message = store.get().get(key(code[1], code[2]));
						const markdown = new vscode.MarkdownString();
						markdown.appendMarkdown(`**Error (${Number(code[1])}, ${Number(code[2])})**\n\n`);
						// Escaped Markdown rather than appendText, which turns spaces into &nbsp;.
						markdown.appendMarkdown((message === '' ? 'This message has no text in the message list.' : message ?? 'Not in the exported message list. Run "PML: Save Error List Export Macro" to create or refresh it.')
							.replace(/[\\`*_{}[\]()#+\-.!|<>~]/g, '\\$&'));
						return new vscode.Hover(markdown, new vscode.Range(position.line, start, position.line, start + code[0].length));
					}
				}
				return undefined;
			},
		}),

		vscode.commands.registerTextEditorCommand('pml.addErrorDescriptions', async editor => {
			if (store.get().size === 0) {
				await noMessages();
				return;
			}
			const lines = Array.from({ length: editor.document.lineCount }, (_, i) => i);
			const edit = describeLines(editor.document, lines);
			if (edit) {
				await vscode.workspace.applyEdit(edit);
			} else {
				void vscode.window.showInformationMessage('PML: every handle line with codes in the message list is already described.');
			}
		}),

		vscode.commands.registerCommand('pml.saveErrorExportMacro', async () => {
			const target = messagesPath();
			const uri = await vscode.window.showSaveDialog({
				defaultUri: vscode.Uri.file(path.join(path.dirname(target), 'pml-export-messages.pmlmac')),
				filters: { 'PML macro': ['pmlmac', 'mac'] },
				title: 'Save the macro that exports the PML message list',
			});
			if (!uri) {
				return;
			}
			fs.mkdirSync(path.dirname(target), { recursive: true });
			fs.mkdirSync(path.dirname(uri.fsPath), { recursive: true });
			fs.writeFileSync(uri.fsPath, exportMacro(target, uri.fsPath));
			const run = `$m/${uri.fsPath.replace(/\\/g, '/')}`;
			const choice = await vscode.window.showInformationMessage(
				`PML: run the macro once in E3D, UE or Admin (command window: ${run}). It writes ${target}, which the extension reads.`,
				'Copy command');
			if (choice === 'Copy command') {
				await vscode.env.clipboard.writeText(run);
			}
		}),
	);
}

async function noMessages(): Promise<void> {
	const choice = await vscode.window.showInformationMessage(
		`PML: no message list at ${messagesPath()}. Save the export macro and run it once in E3D, UE or Admin.`,
		'Save Export Macro');
	if (choice) {
		await vscode.commands.executeCommand('pml.saveErrorExportMacro');
	}
}
