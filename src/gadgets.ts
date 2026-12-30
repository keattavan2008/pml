import * as vscode from 'vscode';
import { parsePml } from './blocks';
import { documentLines } from './outline';
import { codeOnly, textContextAt } from './textContext';
import type { KeywordCase } from './formatter';

/*
 * Form gadgets: snippets for whole gadgets (inside a form) and suggestions for the attributes of the gadget on
 * the current line. Syntax and order follow the gadget syntax graphs in the AVEVA "Software Customization
 * Reference" (Summary of objects, members and methods > gadget syntax graphs and Object type details).
 *
 * Templates are VS Code snippets in which `{Word}` marks a PML keyword. It is written in the case of the
 * setting pml.format.keywordCase: Word (pascal), WORD (upper) or word (lower and preserve).
 */

/** Writes the `{Word}` keywords of a template in the given case. */
export function caseTemplate(template: string, keywordCase: KeywordCase): string {
	return template.replace(/(?<!\$)\{([A-Za-z]+)\}/g, (_, word: string) =>
		keywordCase === 'pascal' ? word : keywordCase === 'upper' ? word.toUpperCase() : word.toLowerCase());
}

// ---------------------------------------------------------------------------------------------------------------
// Attributes
// ---------------------------------------------------------------------------------------------------------------

interface AttributeItem {
	label: string;
	template: string;
	detail: string;
}

interface Attribute {
	/** Words that show the attribute is already on the line, including AVEVA's abbreviations. */
	words: string[];
	items: AttributeItem[];
}

const ANCHORS = '${1|{All},{Left} + {Top},{Left} + {Right} + {Top},{Left} + {Bottom},{Right} + {Bottom},{Top} + {Bottom} + {Left} + {Right},{None}|}';

/** The {name} in a template is replaced by the gadget's name. */
const ATTRIBUTES: Record<string, Attribute> = {
	at: {
		words: ['at'],
		items: [
			{ label: 'At Xmin Ymax', template: '{At} {Xmin} {Ymax}', detail: 'Below the previous gadget' },
			{ label: 'At Xmax Ymin', template: '{At} {Xmax} {Ymin}', detail: 'Right of the previous gadget' },
			{ label: 'At Xmin.gadget Ymax.gadget', template: '{At} {Xmin}.${1:gadget} {Ymax}.${1:gadget}+${2:0.2}', detail: 'Below a named gadget' },
			{ label: 'At x y', template: '{At} ${1:0} ${2:0}', detail: 'Grid position in the form or frame' },
			{ label: 'At Xmax Form - Size', template: '{At} {Xmax} {Form} - {Size} {Ymax} {Form} - {Size}', detail: 'Bottom right corner of the form' },
		],
	},
	callback: {
		words: ['callback', 'call'],
		items: [
			{ label: 'Callback', template: '{Callback} |!this.${1:{name}}()|', detail: 'Method called when the gadget is used' },
			{ label: 'Callback (open)', template: '{Callback} |!this.${1:{name}}(|', detail: 'Open callback: the method gets the gadget and the event' },
		],
	},
	tooltip: {
		words: ['tooltip'],
		items: [{ label: 'Tooltip', template: '{Tooltip} |${1:Tooltip text}|', detail: 'Text shown when the mouse rests on the gadget' }],
	},
	anchor: {
		words: ['anchor'],
		items: [{ label: 'Anchor', template: `{Anchor} ${ANCHORS}`, detail: 'Edges that follow the form when it is resized (default Left + Top)' }],
	},
	dock: {
		words: ['dock'],
		items: [{ label: 'Dock', template: '{Dock} ${1|{Fill},{Left},{Right},{Top},{Bottom},{None}|}', detail: 'Dock to an edge of the container, or fill it' }],
	},
	dockFill: {
		words: ['dock'],
		items: [{ label: 'Dock Fill', template: '{Dock} {Fill}', detail: 'Fill the container (the only dock this gadget accepts)' }],
	},
	background: {
		words: ['background', 'backg', 'setcolour'],
		items: [{ label: 'Background', template: '{Background} ${1:2}', detail: 'Background colour: colour number or name' }],
	},
	pixmap: {
		words: ['pixmap', 'pix'],
		items: [{ label: 'Pixmap', template: '{Pixmap} /${1:filename} {Width} ${2:32} {Height} ${3:32}', detail: 'Picture instead of text; size in pixels' }],
	},
	tagWidth: {
		words: ['tagwidth', 'tagwid'],
		items: [{ label: 'TagWidth', template: '{TagWidth} ${1:8}', detail: 'Width of the tag text, in grid units' }],
	},
	size: {
		words: ['width', 'wid', 'height', 'hei', 'length', 'len', 'lines', 'lin'],
		items: [
			{ label: 'Width Height', template: '{Width} ${1:10} {Height} ${2:1}', detail: 'Size in grid units' },
			{ label: 'Width.gadget Height.gadget', template: '{Width}.${1:gadget} {Height}.${1:gadget}', detail: 'Same size as another gadget' },
			{ label: 'Width To Max Form', template: '{Width} {To} {Max} {Form} {Height} ${1:1}', detail: 'Width up to the right edge of the form' },
		],
	},
	listSize: {
		words: ['width', 'wid', 'height', 'hei', 'length', 'len', 'lines', 'lin'],
		items: [{ label: 'Width Height', template: '{Width} ${1:15} {Height} ${2:8}', detail: 'Width in characters, height in visible lines' }],
	},
	lines: {
		words: ['width', 'wid', 'height', 'hei', 'length', 'len', 'lines', 'lin'],
		items: [{ label: 'Width Lines', template: '{Width} ${1:30} {Lines} ${2:2}', detail: 'Width in characters, height in lines' }],
	},
	width: {
		words: ['width', 'wid'],
		items: [{ label: 'Width', template: '{Width} ${1:15}', detail: 'Width in characters' }],
	},
	aspect: {
		words: ['aspect', 'asp'],
		items: [{ label: 'Aspect', template: '{Aspect} ${1:0.5}', detail: 'Height / width ratio, instead of the height' }],
	},
	toggle: {
		words: ['toggle'],
		items: [{ label: 'Toggle', template: '{Toggle}', detail: 'Button that stays pressed: its value is TRUE or FALSE' }],
	},
	linkLabel: {
		words: ['linklabel', 'linkl'],
		items: [{ label: 'LinkLabel', template: '{LinkLabel}', detail: 'Button shown as a hyperlink' }],
	},
	childForm: {
		words: ['form'],
		items: [{ label: 'Form', template: '{Form} !!${1:childForm}', detail: 'Shows another form when pressed' }],
	},
	control: {
		words: ['ok', 'apply', 'cancel', 'reset', 'help'],
		items: [{ label: 'OK / Apply / Cancel / Reset / Help', template: '${1|{Ok},{Apply},{Cancel},{Reset},{Help}|}', detail: 'Form control button' }],
	},
	states: {
		words: ['states'],
		items: [{ label: 'States', template: '{States} |${1:Off}| |${2:On}|', detail: 'Values for off and on' }],
	},
	noReselect: {
		words: ['noreselect', 'noresel'],
		items: [{ label: 'NoReselect', template: '{NoReselect}', detail: 'No callback when the selected field is picked again' }],
	},
	zeroSelection: {
		words: ['zeroselection', 'zerosel'],
		items: [{ label: 'ZeroSelection', template: '{ZeroSelection}', detail: 'Allows no selection' }],
	},
	scroll: {
		words: ['scroll', 'scr'],
		items: [{ label: 'Scroll', template: '{Scroll} ${1:132}', detail: 'Maximum number of characters (default 132)' }],
	},
	single: {
		words: ['single', 'sing', 'multiple', 'mult'],
		items: [
			{ label: 'Single', template: '{Single}', detail: 'One selection (default)' },
			{ label: 'Multiple', template: '{Multiple}', detail: 'Several selections' },
		],
	},
	columns: {
		words: ['columns'],
		items: [{ label: 'Columns', template: '{Columns}', detail: 'Multi-column list (headings set in the constructor)' }],
	},
	database: {
		words: ['database', 'data'],
		items: [{ label: 'Database', template: '{Database} ${1|{Members},{Owners}|}', detail: 'Database selector: members or owners of the current element' }],
	},
	auto: {
		words: ['auto'],
		items: [{ label: 'Auto', template: '{Auto}', detail: 'Follows the current element (single selection only)' }],
	},
	noEcho: {
		words: ['noecho', 'noe'],
		items: [{ label: 'NoEcho', template: '{NoEcho}', detail: 'Shows * instead of the characters (passwords)' }],
	},
	is: {
		words: ['is'],
		items: [{ label: 'Is String / Real / Boolean', template: '{Is} ${1|{String},{Real},{Boolean}|}', detail: 'Type of the value' }],
	},
	format: {
		words: ['format'],
		items: [{ label: 'Format', template: '{Format} !!${1:realFormat}', detail: 'Global FORMAT object for the value' }],
	},
	fixChars: {
		words: ['fixchars'],
		items: [{ label: 'FixChars', template: '{FixChars}', detail: 'Fixed-width font' }],
	},
	text: {
		words: ['text'],
		items: [{ label: 'Text', template: '{Text} |${1:Text}|', detail: 'Text shown by the paragraph' }],
	},
	orientation: {
		words: ['vertical', 'vert', 'horizontal', 'horiz'],
		items: [{ label: 'Horizontal / Vertical', template: '${1|{Horizontal},{Vertical}|}', detail: 'Orientation' }],
	},
	range: {
		words: ['range'],
		items: [{ label: 'Range', template: '{Range} ${1:0} ${2:100}', detail: 'Lowest and highest value' }],
	},
	step: {
		words: ['step'],
		items: [{ label: 'Step', template: '{Step} ${1:1}', detail: 'Step between values' }],
	},
	value: {
		words: ['value', 'val'],
		items: [{ label: 'Value', template: '{Value} ${1:0}', detail: 'Initial value' }],
	},
	ndp: {
		words: ['ndp'],
		items: [{ label: 'Ndp', template: '{Ndp} ${1:2}', detail: 'Number of decimal places (0 = whole numbers)' }],
	},
	noBox: {
		words: ['nobox', 'indent'],
		items: [
			{ label: 'NoBox', template: '{NoBox}', detail: 'No box around the container' },
			{ label: 'Indent', template: '{Indent}', detail: 'Indented box around the container' },
		],
	},
	pmlNet: {
		words: ['pmlnetcontrol', 'pmlnet'],
		items: [{ label: 'PmlNetControl', template: '{PmlNetControl}', detail: 'Holds a .NET control' }],
	},
	frameType: {
		words: ['tabset', 'panel', 'folduppanel', 'toolbar'],
		items: [
			{ label: 'TabSet', template: '{TabSet}', detail: 'Tabs: each frame inside is a page' },
			{ label: 'Panel', template: '{Panel}', detail: 'Frame without a box' },
			{ label: 'Panel Indent', template: '{Panel} {Indent}', detail: 'Frame with an indented surround' },
			{ label: 'FoldUpPanel', template: '{FoldUpPanel}', detail: 'Panel that folds up under its title bar' },
			{ label: 'Toolbar', template: '{Toolbar}', detail: 'Toolbar (main forms only)' },
		],
	},
};

/** An attribute of a gadget and its step in the syntax graph: attributes are only offered at or after the last step used. */
type GadgetAttribute = [id: string, step: number];

interface Gadget {
	/** Gadget keywords, with AVEVA's abbreviations. */
	keywords: string[];
	attributes: GadgetAttribute[];
	/** Attribute ids that cannot be used together with the key. */
	excludes?: Record<string, string[]>;
}

const GADGETS: Gadget[] = [
	{
		keywords: ['button', 'butt'],
		attributes: [['linkLabel', 0], ['toggle', 1], ['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['dock', 1],
			['background', 1], ['pixmap', 1], ['childForm', 2], ['size', 2], ['control', 3]],
		excludes: { linkLabel: ['toggle', 'background', 'pixmap', 'control'] },
	},
	{ keywords: ['toggle'], attributes: [['tagWidth', 1], ['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['pixmap', 1], ['states', 2]] },
	{ keywords: ['rtoggle', 'rtog'], attributes: [['tagWidth', 1], ['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['states', 2]] },
	{
		keywords: ['option', 'opt'],
		attributes: [['tagWidth', 1], ['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['noReselect', 1], ['zeroSelection', 1], ['width', 2]],
	},
	{
		keywords: ['combobox', 'combo'],
		attributes: [['tagWidth', 1], ['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['noReselect', 1], ['zeroSelection', 1],
			['scroll', 2], ['width', 2]],
	},
	{
		keywords: ['list'],
		attributes: [['tagWidth', 1], ['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['single', 2], ['columns', 2],
			['noReselect', 2], ['zeroSelection', 2], ['listSize', 3]],
	},
	{
		keywords: ['selector', 'sel'],
		attributes: [['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['single', 2], ['listSize', 3], ['database', 4], ['auto', 5]],
	},
	{
		keywords: ['text'],
		attributes: [['tagWidth', 1], ['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['width', 2], ['scroll', 2], ['noEcho', 2],
			['is', 3], ['format', 4]],
	},
	{ keywords: ['textpane', 'textp'], attributes: [['at', 1], ['anchor', 1], ['dockFill', 1], ['fixChars', 1], ['size', 2], ['aspect', 2]] },
	{ keywords: ['paragraph', 'para'], attributes: [['at', 1], ['anchor', 1], ['dockFill', 1], ['background', 1], ['text', 2], ['lines', 3]] },
	{
		keywords: ['slider'],
		attributes: [['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['background', 1], ['orientation', 1],
			['range', 2], ['step', 2], ['value', 2], ['size', 3]],
	},
	{
		keywords: ['numericinput', 'numeric'],
		attributes: [['tagWidth', 1], ['at', 1], ['callback', 1], ['tooltip', 1], ['anchor', 1], ['range', 2], ['step', 2], ['ndp', 2],
			['value', 3], ['width', 4]],
	},
	{ keywords: ['line'], attributes: [['at', 1], ['anchor', 1], ['orientation', 2], ['size', 3]] },
	{ keywords: ['container'], attributes: [['noBox', 1], ['pmlNet', 2], ['at', 3], ['anchor', 3], ['dock', 3], ['size', 4]] },
	{ keywords: ['frame'], attributes: [['frameType', 0], ['background', 1], ['at', 2], ['anchor', 2], ['dock', 2], ['size', 3]] },
];

const GADGET_LINE = new RegExp(`^\\s*(${GADGETS.flatMap(g => g.keywords).join('|')})\\s+\\.(\\w+)\\s`, 'i');

function wordPattern(words: string[]): RegExp {
	return new RegExp(`(?<![!.$\\w])(?:${words.join('|')})(?!\\w)`, 'i');
}

/**
 * Attributes to offer for the gadget line `code` (comments and strings blanked) with the cursor at `cursor`:
 * those of the gadget that are not on the line yet, at or after the last step of the syntax graph used before
 * the cursor. Tooltip may also close the line, so it is offered until it is used.
 */
export function gadgetAttributes(code: string, cursor: number): { id: string; step: number; items: AttributeItem[]; name: string }[] | undefined {
	const match = GADGET_LINE.exec(code);
	if (!match || cursor < match[0].length) {
		return undefined;
	}
	const gadget = GADGETS.find(g => g.keywords.includes(match[1].toLowerCase()));
	if (!gadget) {
		return undefined;
	}
	const name = match[2];
	const rest = code.substring(match[0].length - 1);
	const before = code.substring(match[0].length - 1, cursor);
	const used = new Set(gadget.attributes.filter(([id]) => wordPattern(ATTRIBUTES[id].words).test(rest)).map(([id]) => id));
	const step = Math.max(0, ...gadget.attributes.filter(([id]) => wordPattern(ATTRIBUTES[id].words).test(before)).map(([, s]) => s));
	const excluded = new Set([...used].flatMap(id => [
		...(gadget.excludes?.[id] ?? []),
		...Object.entries(gadget.excludes ?? {}).filter(([, ids]) => ids.includes(id)).map(([key]) => key),
	]));
	return gadget.attributes
		.filter(([id, s]) => !used.has(id) && !excluded.has(id) && (s >= step || id === 'tooltip'))
		.map(([id, s]) => ({ id, step: s, items: ATTRIBUTES[id].items, name }));
}

// ---------------------------------------------------------------------------------------------------------------
// Gadget snippets
// ---------------------------------------------------------------------------------------------------------------

export interface GadgetSnippet {
	label: string;
	detail: string;
	template: string;
}

export const SNIPPETS: GadgetSnippet[] = [
	{ label: 'button', detail: 'Button with a callback', template: '{Button} .${1:apply} |${2:Apply}| {Callback} |!this.${3:$1}()|' },
	{ label: 'button full', detail: 'Button: position, callback, tooltip, anchor, colour and size',
		template: `{Button} .\${1:apply} |\${2:Apply}| {At} {Xmin} {Ymax} {Callback} |!this.\${3:$1}()| {Tooltip} |\${4:Apply the changes}| {Anchor} \${5|{Left} + {Top},{All},{Right} + {Bottom},{Left} + {Bottom}|} {Background} \${6:2} {Width} \${7:10} {Height} \${8:1}` },
	{ label: 'button control', detail: 'Form control button: OK, Apply, Cancel, Reset or Help',
		template: '{Button} .${1:ok} |${2:OK}| {At} {Xmin} {Form} {Ymax} {Form} ${3|{Ok},{Apply},{Cancel},{Reset},{Help}|}' },
	{ label: 'button toggle', detail: 'Button that stays pressed', template: '{Button} .${1:pressed} |${2:Pressed}| {Toggle} {Callback} |!this.${3:$1}()|' },
	{ label: 'button linklabel', detail: 'Button shown as a hyperlink', template: '{Button} .${1:next} {LinkLabel} |${2:Next}| {Callback} |!this.${3:$1}()|' },
	{ label: 'button form', detail: 'Button that shows another form', template: '{Button} .${1:more} |${2:More...}| {Form} !!${3:childForm}' },
	{ label: 'toggle', detail: 'Toggle (check box) with a callback', template: '{Toggle} .${1:name} |${2:Label}| {Callback} |!this.${3:$1Changed}()|' },
	{ label: 'toggle full', detail: 'Toggle: tag width, position, callback, tooltip and states',
		template: '{Toggle} .${1:name} {TagWidth} ${2:8} |${3:Label}| {At} {Xmin} {Ymax} {Callback} |!this.${4:$1Changed}()| {Tooltip} |${5:Tooltip text}| {States} |${6:Off}| |${7:On}|' },
	{ label: 'rtoggle', detail: 'Radio button (inside a frame)', template: '{RToggle} .${1:name} |${2:Label}|' },
	{ label: 'rtoggle full', detail: 'Radio button: tag width, position, callback, tooltip and states',
		template: '{RToggle} .${1:name} {TagWidth} ${2:8} |${3:Label}| {At} {Xmin} {Ymax} {Callback} |!this.${4:$1Selected}()| {Tooltip} |${5:Tooltip text}| {States} |${6:}| |${7:$3}|' },
	{ label: 'radiogroup', detail: 'Frame with radio buttons; the frame value is the selected button',
		template: '{Frame} .${1:choice} |${2:Choice}|\n\t{RToggle} .${3:first} |${4:First}|\n\t{RToggle} .${5:second} |${6:Second}|\n{Exit}' },
	{ label: 'option', detail: 'Option list (drop-down) with a callback', template: '{Option} .${1:name} |${2:Label}| {Callback} |!this.${3:$1Changed}()| {Width} ${4:15}' },
	{ label: 'option full', detail: 'Option list: tag width, position, callback, tooltip, no reselect',
		template: '{Option} .${1:name} {TagWidth} ${2:8} |${3:Label}| {At} {Xmin} {Ymax} {Callback} |!this.${4:$1Changed}()| {Tooltip} |${5:Tooltip text}| {NoReselect} {Width} ${6:15}' },
	{ label: 'combo', detail: 'Combo box (editable drop-down) with a callback', template: '{Combo} .${1:name} |${2:Label}| {Callback} |!this.${3:$1Changed}(| {Width} ${4:15}' },
	{ label: 'combo full', detail: 'Combo box: tag width, position, open callback, tooltip, scroll',
		template: '{Combo} .${1:name} {TagWidth} ${2:8} |${3:Label}| {At} {Xmin} {Ymax} {Callback} |!this.${4:$1Changed}(| {Tooltip} |${5:Tooltip text}| {Scroll} ${6:132} {Width} ${7:15}' },
	{ label: 'list', detail: 'List with a callback', template: '{List} .${1:name} |${2:Label}| {Callback} |!this.${3:$1Selected}()| ${4|{Single},{Multiple}|} {Width} ${5:15} {Height} ${6:8}' },
	{ label: 'list full', detail: 'List: position, open callback, tooltip, anchor, selection and size',
		template: '{List} .${1:name} |${2:Label}| {At} {Xmin} {Ymax} {Callback} |!this.${3:$1Selected}(| {Tooltip} |${4:Tooltip text}| {Anchor} {All} ${5|{Single},{Multiple}|} {ZeroSelection} {Width} ${6:15} {Height} ${7:8}' },
	{ label: 'list columns', detail: 'Multi-column list (headings set in the constructor)',
		template: '{List} .${1:name} |${2:Label}| {Anchor} {All} {Columns} ${3|{Single},{Multiple}|} {Width} ${4:30} {Height} ${5:10}' },
	{ label: 'selector', detail: 'Database selector', template: '{Selector} .${1:members} |${2:Members}| {Single} {Width} ${3:12} {Height} ${4:8} {Database} ${5|{Members},{Owners}|}' },
	{ label: 'selector full', detail: 'Database selector: position, open callback, tooltip, selection',
		template: '{Selector} .${1:members} |${2:Members}| {At} {Xmin} {Ymax} {Callback} |!this.${3:$1Selected}(| {Tooltip} |${4:Tooltip text}| ${5|{Single},{Multiple}|} {Width} ${6:12} {Height} ${7:8} {Database} ${8|{Members},{Owners}|}' },
	{ label: 'text', detail: 'Text field', template: '{Text} .${1:name} |${2:Label}| {Width} ${3:20} {Is} ${4|{String},{Real},{Boolean}|}' },
	{ label: 'text full', detail: 'Text field: tag width, position, callback, tooltip, scroll',
		template: '{Text} .${1:name} {TagWidth} ${2:8} |${3:Label}| {At} {Xmin} {Ymax} {Callback} |!this.${4:$1Changed}()| {Tooltip} |${5:Tooltip text}| {Width} ${6:20} {Scroll} ${7:132} {Is} ${8|{String},{Real},{Boolean}|}' },
	{ label: 'text format', detail: 'Real text field with a FORMAT object', template: '{Text} .${1:distance} |${2:Distance}| {Width} ${3:10} {Is} {Real} {Format} !!${4:realFormat}' },
	{ label: 'text password', detail: 'Text field that shows * for each character', template: '{Text} .${1:password} |${2:Password}| {Width} ${3:20} {NoEcho} {Is} {String}' },
	{ label: 'textpane', detail: 'Multi-line text pane', template: '{TextPane} .${1:name} |${2:Label}| {Width} ${3:40} {Height} ${4:5}' },
	{ label: 'textpane full', detail: 'Text pane: position, anchor, fixed-width font and size',
		template: '{TextPane} .${1:name} |${2:Label}| {At} {Xmin} {Ymax} {Anchor} {All} {FixChars} {Width} ${3:40} {Height} ${4:5}' },
	{ label: 'paragraph', detail: 'Paragraph (label)', template: '{Paragraph} .${1:message} {Text} |${2:Text}| {Width} ${3:30} {Lines} ${4:1}' },
	{ label: 'paragraph full', detail: 'Paragraph: position, colour, anchor, text and size',
		template: '{Paragraph} .${1:message} {At} {Xmin} {Ymax} {Background} ${2:2} {Anchor} {Left} + {Right} + {Top} {Text} |${3:Text}| {Width} ${4:30} {Lines} ${5:2}' },
	{ label: 'paragraph pixmap', detail: 'Paragraph that shows a picture', template: '{Paragraph} .${1:picture} {Pixmap} /${2:filename} {Width} ${3:256} {Height} ${4:200}' },
	{ label: 'slider', detail: 'Slider', template: '{Slider} .${1:name} {Horizontal} {Range} ${2:0} ${3:100} {Step} ${4:1} {Width} ${5:20}' },
	{ label: 'slider full', detail: 'Slider: position, open callback, tooltip, range, step, value',
		template: '{Slider} .${1:name} {At} {Xmin} {Ymax} {Callback} |!this.${2:$1Moved}(| {Tooltip} |${3:Tooltip text}| ${4|{Horizontal},{Vertical}|} {Range} ${5:0} ${6:100} {Step} ${7:1} {Value} ${8:0} {Width} ${9:20}' },
	{ label: 'numericinput', detail: 'Numeric input with up and down arrows', template: '{NumericInput} .${1:count} |${2:Count}| {Range} ${3:0} ${4:100} {Width} ${5:10}' },
	{ label: 'numericinput full', detail: 'Numeric input: position, open callback, tooltip, range, step, decimals, value',
		template: '{NumericInput} .${1:count} {TagWidth} ${2:8} |${3:Count}| {At} {Xmin} {Ymax} {Callback} |!this.${4:$1Changed}(| {Tooltip} |${5:Tooltip text}| {Range} ${6:0} ${7:100} {Step} ${8:1} {Ndp} ${9:0} {Value} ${10:0} {Width} ${11:10}' },
	{ label: 'line', detail: 'Horizontal or vertical line', template: '{Line} .${1:separator} ${2|{Horizontal},{Vertical}|} {Width} ${3:30} {Height} ${4:1}' },
	{ label: 'container', detail: 'Container for a .NET control', template: '{Container} .${1:net} {Indent} {PmlNetControl} {Dock} {Fill}' },
	{ label: 'frame full', detail: 'Frame: position, anchor and size',
		template: '{Frame} .${1:name} |${2:Title}| {At} {Xmin} {Ymax} {Anchor} ${3|{All},{Left} + {Right} + {Top},{Left} + {Top}|} {Width} ${4:30} {Height} ${5:10}\n\t$0\n{Exit}' },
	{ label: 'frame tabset', detail: 'Tabs: each frame inside is a page',
		template: '{Frame} .${1:tabs} {TabSet} |${2:Tabs}| {Anchor} {All}\n\t{Frame} .${3:page1} |${4:Page 1}| {Dock} {Fill}\n\t\t$0\n\t{Exit}\n\t{Frame} .${5:page2} |${6:Page 2}| {Dock} {Fill}\n\t{Exit}\n{Exit}' },
	{ label: 'frame panel', detail: 'Frame without a box', template: '{Frame} .${1:panel} {Panel} ${2|{Indent}, |}\n\t$0\n{Exit}' },
	{ label: 'frame foldup', detail: 'Panel that folds up under its title bar', template: '{Frame} .${1:details} {FoldUpPanel} |${2:Details}|\n\t$0\n{Exit}' },
	{ label: 'frame toolbar', detail: 'Toolbar (main forms only)', template: '{Frame} .${1:tools} {Toolbar} |${2:Tools}|\n\t$0\n{Exit}' },
];

// ---------------------------------------------------------------------------------------------------------------
// Completion
// ---------------------------------------------------------------------------------------------------------------

function keywordCase(document: vscode.TextDocument): KeywordCase {
	return vscode.workspace.getConfiguration('pml.format', document).get<KeywordCase>('keywordCase', 'preserve');
}

function insideForm(lines: readonly string[], line: number): boolean {
	return parsePml(lines).some(node => node.kind === 'form' && node.startLine < line && line <= node.endLine);
}

export class GadgetCompletions implements vscode.CompletionItemProvider {
	provideCompletionItems(document: vscode.TextDocument, position: vscode.Position): vscode.CompletionItem[] | undefined {
		if (textContextAt(document, position) !== 'code') {
			return undefined;
		}
		const lines = documentLines(document);
		const code = codeOnly(lines)[position.line];
		const before = code.substring(0, position.character);
		const style = keywordCase(document);
		const word = /\w*$/.exec(before)![0];
		const range = new vscode.Range(position.translate(0, -word.length), position);

		// A gadget at the start of a line inside a form.
		if (/^\s*\w*$/.test(before)) {
			if (!insideForm(lines, position.line)) {
				return undefined;
			}
			return SNIPPETS.map((snippet, index) => {
				const item = new vscode.CompletionItem({ label: snippet.label, description: 'gadget' }, vscode.CompletionItemKind.Snippet);
				item.insertText = new vscode.SnippetString(caseTemplate(snippet.template, style));
				item.detail = snippet.detail;
				item.filterText = snippet.label.split(' ')[0];
				item.sortText = `0${String(index).padStart(3, '0')}`;
				item.range = range;
				return item;
			});
		}

		// An attribute of the gadget on this line, after a space.
		if (!/\s\w*$/.test(before)) {
			return undefined;
		}
		const attributes = gadgetAttributes(code, position.character - word.length);
		if (!attributes) {
			return undefined;
		}
		return attributes.flatMap(({ step, items, name }, attributeIndex) => items.map((attribute, index) => {
			const label = style === 'pascal' ? attribute.label : style === 'upper' ? attribute.label.toUpperCase() : attribute.label.toLowerCase();
			const item = new vscode.CompletionItem({ label, description: 'attribute' }, vscode.CompletionItemKind.Property);
			item.insertText = new vscode.SnippetString(caseTemplate(attribute.template.replace(/\{name\}/g, name), style));
			item.detail = attribute.detail;
			item.filterText = attribute.label;
			item.sortText = `0${step}${String(attributeIndex).padStart(2, '0')}${index}`;
			item.range = range;
			return item;
		}));
	}
}
