// Measures how the backslash is used outside the verbatim blocks, for the proposal to make backslash escaping stable
// (asciidoc-lang issue 25). Asciidoctor escapes contextually: a backslash is only removed when the markup that follows
// it would have been interpreted. The proposal removes it in front of a set of characters, whatever follows.
//
// For each run of backslashes, the study tells what Asciidoctor 2.0.26 does with it today (removed or kept), and which
// of the proposed sets of escapable characters would remove a backslash that is kept today.
//
// The patterns come from lib/asciidoctor/rx.rb, from QUOTE_SUBS and REPLACEMENTS in lib/asciidoctor.rb, and from the
// way lib/asciidoctor/substitutors.rb honors the backslash. Each pattern is applied to the text that follows the
// backslash, on a single line, so a span that continues on the next line isn't seen.

// CC_WORD, CC_ALPHA and CC_ALNUM
const W = '\\p{L}\\p{M}\\p{N}\\p{Pc}'
const ALPHA = '\\p{L}\\p{M}'
const ALNUM = '\\p{L}\\p{M}\\p{N}'
// QuoteAttributeListRxt
const ATTRS = '(?:\\[[^\\]]+\\])?'
const SPAN = '(?:\\S|\\S.*?\\S)'
const rx = (source) => new RegExp(`^(?:${source})`, 'u')

// The characters each proposal makes escapable. A set includes the ones above it.
const SETS = [
  // the description of the issue
  ['original-set', '\\`_*#~^:[<({'],
  // the draft of the decision record (merge request 11)
  ['draft-set', '$+=&/|\'"'],
  // the additions proposed on 2026-03-06 (the others are already in the draft)
  ['extended-set', '.]!'],
  // the rest of the ASCII punctuation, as in CommonMark
  ['other-punctuation', '%,-;>?@)}'],
]
const setOf = (ch) => SETS.find(([, chars]) => chars.includes(ch))?.[0]

function nextKind (ch) {
  if (ch === '') return 'end-of-line'
  if (ch === ' ' || ch === '\t') return 'space'
  if (/[A-Za-z]/.test(ch)) return 'letter'
  if (/[0-9]/.test(ch)) return 'digit'
  return setOf(ch) ?? 'non-ascii'
}

// What a single backslash escapes today, from the text that follows it. The first rule that matches wins.
const UNCONSTRAINED = rx(`${ATTRS}(?:\\*\\*.+?\\*\\*|__.+?__|\`\`.+?\`\`|##.+?##)`)
const DOUBLE_PASS = /^(\+\+\+?|\$\$).*?\1/
// The constrained spans of QUOTE_SUBS. The character before the span is part of the match, and the span is escaped
// when that character is a backslash. They are applied to the whole line, so that the leftmost span wins.
const constrained = (before, mark, after) => new RegExp(`(^|[^${W}${before}])${ATTRS}${mark[0]}${SPAN}${mark[1] ?? mark[0]}(?![${W}${after}])`, 'gu')
const CONSTRAINED = [
  constrained(';:}', ['\\*'], ''),
  constrained(';:}', ['"`', '`"'], ''),
  constrained(';:`}', ["'`", "`'"], ''),
  constrained(';:"\'`}', ['`'], '"\'`'),
  constrained(';:}', ['_'], ''),
  constrained('&;:}', ['#'], ''),
]
// the unconstrained spans are replaced first, so their marks can't open or close a constrained span
const UnescapedUnconstrainedRx = /(?<!\\)(?:\*\*.+?\*\*|__.+?__|``.+?``|##.+?##)/g
function escapesConstrained (text, index) {
  const line = text.replace(UnescapedUnconstrainedRx, (span) => '\0'.repeat(span.length))
  return CONSTRAINED.some((pattern) => {
    for (const m of line.matchAll(pattern)) if (m.index === index && m[1] === '\\') return true
    return false
  })
}

const RULES = [
  ['unconstrained-formatting', UNCONSTRAINED],
  ['superscript-subscript', rx(`${ATTRS}(?:\\^\\S+?\\^|~\\S+?~)`)],
  // AttributeReferenceRx
  ['attribute-reference', rx(`\\{(?:[${W}][${W}-]*|(?:set|counter2?):.+?)\\\\?\\}`)],
  // InlinePassMacroRx and InlinePassRx
  ['passthrough', rx(`(\\+\\+\\+?|\\$\\$).*?\\1|pass:[a-z]*(?:,[a-z-]+)*\\[(?:|.*?[^\\\\])\\]|\\+${SPAN}\\+(?![${W}])`)],
  // InlineStemMacroRx
  ['stem-macro', /^(?:stem|(?:latex|ascii)math):[a-z]*(?:,[a-z-]+)*\[.*?[^\\]\]/],
  // InlineKbdBtnMacroRx and InlineMenuMacroRx, only when the experimental attribute is set
  ['ui-macro', rx(`(?:kbd|btn):\\[.*?[^\\\\]\\]|menu:(?:[${W}]|[${W}&][^\\n\\[]*[^\\s\\[])\\[ *(?:|.*?[^\\\\])\\]`)],
  // InlineImageMacroRx
  ['image-macro', /^i(?:mage|con):[^:\s[](?:[^\n[]*[^\s[])?\[(?:|.*?[^\\])\]/],
  // InlineIndextermMacroRx
  ['index-term', /^(?:indexterm2?:\[.*?[^\\]\]|\(\(.+?\)\)(?!\)))/],
  // InlineLinkMacroRx
  ['link-macro', /^(?:link|mailto):(?:|[^:\s[][^\s[]*)\[(?:|.*?[^\\])\]/],
  // InlineFootnoteMacroRx
  ['footnote-macro', rx(`footnote(?:ref:|:[${W}-]*)\\[(?:|.*?[^\\\\])\\]`)],
  // InlineXrefMacroRx
  ['xref', rx(`<<[${W}#/.:{].*?>>|xref:[${W}#/.:{].*?\\[(?:\\]|.*?[^\\\\]\\])`)],
  // InlineAnchorRx
  ['anchor', rx(`\\[\\[[${ALPHA}_:][${W}\\-:.]*(?:, *.+?)? ?\\]\\]|anchor:[${ALPHA}_:][${W}\\-:.]*\\[(?:\\]|.*?[^\\\\]\\])`)],
  // InlineEmailRx
  ['email', rx(`[${W}](?:&|[${W}\\-.%+])*@[${ALNUM}][${ALNUM}_\\-.]*\\.[a-zA-Z]{2,5}\\b`)],
  // REPLACEMENTS
  ['replacement', /^(?:\((?:C|R|TM)\)|\.\.\.|`'|->|=>|<-|<=|--(?: |$))/],
  ['character-reference', /^&(?:[a-zA-Z][a-zA-Z]+\d{0,2}|#\d\d\d{0,4}|#x[\da-fA-F][\da-fA-F][\da-fA-F]{0,3});/],
]
// InlineLinkRx, which also depends on the character before the backslash
const UrlRx = /^(?:https?|file|ftp|irc):\/\/(?:[^\s[\]]+\[(?:|.*?[^\\])\]|[^\s[\]<]*[^\s,.?![\]<)])/
// the special characters are replaced before the macros, so an angle bracket is part of the URL
const isUrl = (rest) => UrlRx.test(rest.replace(/</g, '&lt;').replace(/>/g, '&gt;'))
// the formatting marks stand for the tag they become, since the formatting is applied before the macros
const UrlBoundaryRx = /^[\s<>()[\];"'`_*#]?$/
const WordRx = new RegExp(`[${W}]`, 'u')
const AlnumRx = new RegExp(`[${ALNUM}]`, 'u')
const AlphaRx = new RegExp(`^'[${ALPHA}]`, 'u')
const EmDashRx = new RegExp(`^--[${W}]`, 'u')
// an opened macro or link whose text isn't closed yet (the text of <<id,text>> keeps the backslash)
const OpenBracketRx = /[A-Za-z0-9]:[^\s[\]]*\[(?:[^\]\\]|\\.)*$/
const TrailingReferenceRx = new RegExp(`\\{[${W}][${W}-]*$`, 'u')

// ConditionalDirectiveRx and IncludeDirectiveRx
const DirectiveRx = /^(?:(?:ifdef|ifndef|ifeval|endif)::\S*?(?:[,+]\S*?)?\[.*\]|include::[^\s[](?:[^[]*[^\s[])?\[.*\])$/

/**
 * Tells what the backslash at the given index escapes today, or undefined when Asciidoctor keeps it.
 * The index is the one of the last backslash of a run.
 */
export function escapedElement (text, index, { table = false, attrlist = false } = {}) {
  const rest = text.slice(index + 1)
  const before = text.slice(0, index)
  const prev = before.slice(-1)
  if (index === 0 && DirectiveRx.test(rest)) return 'directive'
  if (table && rest.startsWith('|')) return 'cell-separator'
  if (attrlist && /^["']/.test(rest)) return 'quoted-attribute-value'
  if (isUrl(rest)) return UrlBoundaryRx.test(prev) || (table && prev === '|') ? 'url' : undefined
  if (UNCONSTRAINED.test(rest)) return 'unconstrained-formatting'
  if (escapesConstrained(text, index)) return 'constrained-formatting'
  for (const [name, pattern] of RULES) if (pattern.test(rest)) return name
  if (EmDashRx.test(rest) && WordRx.test(prev)) return 'replacement'
  if (AlphaRx.test(rest) && AlnumRx.test(prev)) return 'replacement'
  if (rest.startsWith('}') && TrailingReferenceRx.test(before)) return 'attribute-reference'
  if (rest.startsWith(']') && OpenBracketRx.test(before)) return 'closing-bracket'
  return undefined
}

// The spans that Asciidoctor extracts before it looks at anything else (extract_passthroughs)
const PassthroughRx = new RegExp(`(?<!\\\\)(?:pass|stem|latexmath|asciimath):[a-z]*(?:,[a-z-]+)*\\[(?:[^\\]\\\\]|\\\\.)*\\]|(?<!\\\\)(\\+\\+\\+|\\$\\$).*?\\1|(?<!\\\\)\\+\\+.+?\\+\\+|(?<![${W};:\\\\+])\\+(?:[^\\s+]|[^\\s+].*?\\S)\\+(?![${W}+])`, 'gu')
const MonospaceRx = /`[^`]+`/g
const spansOf = (pattern, text) => [...text.matchAll(pattern)].map((m) => [m.index, m.index + m[0].length])
const inside = (spans, index) => spans.some(([start, end]) => index > start && index < end)

// What a line would be without its leading backslash
const BLOCKS = [
  ['directive', DirectiveRx],
  // BlockMacroRx
  ['block-macro', /^\w[\w-]*::(?:|\S|\S.*?\S)\[.*\]$/],
  ['delimiter', /^(?:-{4,}|\.{4,}|\*{4,}|_{4,}|={4,}|\+{4,}|\/{4,}|--|```.*|[|!,:]={3,})$/],
  ['break', /^(?:'{3,}|<{3,}|-{3}|\*{3}|_{3})$/],
  ['block-attribute-line', /^\[.*\]$/],
  ['comment', /^\/\//],
  ['attribute-entry', /^:!?\w[^:]*:(?:[ \t]|$)/],
  ['heading', /^(?:={1,6}|#{1,6})[ \t]+\S/],
  ['unordered-list-item', /^(?:-|\*+)[ \t]+\S/],
  ['ordered-list-item', /^(?:\.+|\d+\.|[a-zA-Z]\.|[ivxIVX]+\))[ \t]+\S/],
  ['callout-list-item', /^<(?:\d+|\.)>[ \t]+\S/],
  ['block-title', /^\.[^\s.]/],
  ['admonition', /^(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION):[ \t]/],
  ['table-cell', /^\|/],
  ['description-list-item', /^.*?(?::{2,4}|;;)(?:[ \t]|$)/],
]

const EscapeSequenceRx = /^(?:[ntr0abfv]|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2})(?![A-Za-z0-9])/
const MacroPrefixRx = /^[A-Za-z][\w-]*:(?=\S)/

function shapesOf (text, start, run, monospace) {
  const rest = text.slice(start + run)
  const before = text.slice(0, start)
  const token = /\S*$/.exec(before)[0] + text.slice(start, start + run) + /^\S*/.exec(rest)[0]
  const shapes = []
  if (/(?:^|[^A-Za-z])[A-Za-z]:\\/.test(token)) shapes.push('windows-drive-path')
  else if (run >= 2 && /^[A-Za-z0-9$%.]/.test(rest) && /(?:^|[\s`"'(<>+*_[=,:])$/.test(before)) shapes.push('unc-path')
  else if (run === 1 && EscapeSequenceRx.test(rest)) shapes.push('escape-sequence')
  else if (/[\w.%$~)}]$/.test(before) && /^[A-Za-z0-9.$%]/.test(rest)) shapes.push('path-like')
  if (run === 1 && MacroPrefixRx.test(rest)) shapes.push('macro-prefix')
  if (run === 1 && isUrl(rest) && !UrlBoundaryRx.test(before.slice(-1))) shapes.push('url-after-text')
  if (monospace) shapes.push('in-monospace')
  if (start === 0 || /^[ \t]+$/.test(before)) shapes.push('line-start')
  return shapes.length ? shapes : ['other']
}

function blockOf (text, start, run) {
  const indent = text.slice(0, start)
  if (indent !== '' && !/^[ \t]+$/.test(indent)) return undefined
  const rest = text.slice(start + run)
  const name = BLOCKS.find(([, pattern]) => pattern.test(rest))?.[0] ?? 'none'
  return indent === '' ? name : `indented-${name}`
}

// The forms discussed for a description list item, where the backslash is next to the marker
function dlistOf (text) {
  if (/^\\+(?::{2,4}|;;)(?:[ \t]|$)/.test(text)) return 'term-is-backslash'
  if (/[^\\\s]\\\\(?::{2,4}|;;)(?:[ \t]|$)/.test(text)) return 'double-backslash-before-marker'
  if (/[^\\\s]\\(?::{2,4}|;;)(?:[ \t]|$)/.test(text)) return 'backslash-before-marker'
  if (/[^\\\s:]:{1,3}\\:(?:[ \t]|$)/.test(text)) return 'backslash-inside-marker'
  return undefined
}

/**
 * Returns a record for each run of backslashes of a line.
 * The context is text, table, attribute-entry, block-attribute-line, block-macro-line, or literal-paragraph.
 */
export function analyzeLine (text, context = 'text') {
  if (!text.includes('\\')) return []
  const passthroughs = context === 'literal-paragraph' ? [] : spansOf(PassthroughRx, text)
  const monospaces = spansOf(MonospaceRx, text)
  const dlist = context === 'text' ? dlistOf(text) : undefined
  const records = []
  for (const m of text.matchAll(/\\+/g)) {
    const [start, run] = [m.index, m[0].length]
    const next = text[start + run] ?? ''
    const record = { index: start, run, next, context }
    const block = blockOf(text, start, run)
    if (block) record.block = block
    if (context === 'literal-paragraph') {
      // only the backslash that starts the line is discussed
      if (!block) continue
      record.today = block === 'indented-directive' ? 'removed' : 'kept'
      if (record.today === 'removed') record.element = 'directive'
    } else if (context === 'table' && next === '|' && inside(passthroughs, start)) {
      // the cells are split before the passthroughs are extracted
      Object.assign(record, { today: 'removed', element: 'cell-separator' })
    } else if (inside(passthroughs, start)) {
      // the text of a passthrough isn't interpreted, except for an escaped closing bracket in a macro
      record.context = 'passthrough'
      record.today = next === ']' && run === 1 ? 'removed' : 'kept'
      if (record.today === 'removed') record.element = 'closing-bracket'
    } else {
      const options = { table: context === 'table', attrlist: context === 'block-attribute-line' }
      const after = text.slice(start + run)
      if (run >= 2 && (UNCONSTRAINED.test(after) || DOUBLE_PASS.test(after))) {
        record.element = 'double-escape'
        record.today = 'removed'
        record.removed = 2
      } else {
        const element = escapedElement(text, start + run - 1, options)
        record.today = element ? 'removed' : 'kept'
        if (element) record.element = element
      }
      // AttributeEntryRx and the continuation of the value (Parser.process_attribute_entry)
      if (context === 'attribute-entry' && next === '' && /[ \t]$/.test(text.slice(0, start)) && run === 1) Object.assign(record, { today: 'removed', element: 'line-continuation' })
      record.shapes = shapesOf(text, start, run, inside(monospaces, start))
      if (dlist && start > 0) record.dlist = dlist
      else if (dlist === 'term-is-backslash' && start === 0) record.dlist = dlist
    }
    if (record.today === 'removed') record.removed ??= 1
    records.push(record)
  }
  return records
}

const VerbatimDelimiterRx = /^(?:-{4,}|\.{4,}|\+{4,}|\/{4,}|```.*)$/
const TableDelimiterRx = /^[|!,:]={3,}$/
const CommentLineRx = /^\/\/(?!\/)/
const BlockAttributeLineRx = /^\[.*\]$/
const VerbatimStyleRx = /^\[\s*(?:source|listing|literal|pass|stem|latexmath|asciimath)\s*[\],%.#]/
const AttributeEntryRx = /^:!?\w[^:]*?!?:(?:[ \t]+(.*))?$/
const BlockMacroLineRx = /^\\?\w[\w-]*::(?:|\S|\S.*?\S)\[.*\]$/
const ListItemRx = /^[ \t]+(?:-|\*+|\.+|\d+\.|[a-zA-Z]\.|<(?:\d+|\.)>)[ \t]+\S|^[ \t]+\S.*?(?::{2,4}|;;)(?:[ \t]|$)/

export function extractDocument (lines) {
  const records = []
  const push = (idx, found) => records.push(...found.map((record) => ({ line: idx + 1, record })))
  // an escaped preprocessor directive is processed wherever the line is, even in a verbatim block
  const directive = (idx, line) => {
    if (line.startsWith('\\') && DirectiveRx.test(line.slice(1))) {
      push(idx, [{ index: 0, run: 1, next: line[1], context: 'verbatim', block: 'directive', today: 'removed', removed: 1, element: 'directive' }])
    }
  }
  let verbatim
  let table
  let verbatimParagraph = false
  let verbatimStyle = false
  let literal = false
  let continued = false
  let blockStart = true
  for (const [idx, line] of lines.entries()) {
    if (verbatim) {
      if (line === verbatim || (verbatim.startsWith('```') && line === '```')) verbatim = undefined
      else directive(idx, line)
      continue
    }
    if (line === '') {
      verbatimParagraph = verbatimStyle = literal = continued = false
      blockStart = true
      continue
    }
    if (verbatimParagraph) {
      directive(idx, line)
      continue
    }
    if (continued) {
      // the value of an attribute entry that continues on this line
      continued = / \\$/.test(line)
      push(idx, analyzeLine(line, 'attribute-entry'))
      continue
    }
    if (CommentLineRx.test(line)) continue
    if (VerbatimDelimiterRx.test(line) || (verbatimStyle && line === '--')) {
      verbatim = line
      verbatimStyle = false
      continue
    }
    if (TableDelimiterRx.test(line)) {
      if (table === line) table = undefined
      else table ??= line
      verbatimStyle = false
      blockStart = true
      continue
    }
    if (BlockAttributeLineRx.test(line)) {
      if (VerbatimStyleRx.test(line)) verbatimStyle = true
      push(idx, analyzeLine(line, 'block-attribute-line'))
      blockStart = true
      continue
    }
    if (verbatimStyle) {
      verbatimStyle = false
      if (!/^\.[^\s.]/.test(line)) {
        verbatimParagraph = true
        directive(idx, line)
        continue
      }
      verbatimStyle = true
    }
    if (!table && blockStart && /^[ \t]+\S/.test(line) && !ListItemRx.test(line)) literal = true
    blockStart = false
    if (literal) {
      push(idx, analyzeLine(line, 'literal-paragraph'))
      continue
    }
    if (AttributeEntryRx.test(line)) {
      continued = / \\$/.test(line)
      push(idx, analyzeLine(line, 'attribute-entry'))
      continue
    }
    if (BlockMacroLineRx.test(line)) {
      push(idx, analyzeLine(line, 'block-macro-line'))
      continue
    }
    push(idx, analyzeLine(line, table ? 'table' : 'text'))
  }
  return records
}

export function classify (record, ctx = {}) {
  let { today, element } = record
  // the UI macros only exist when the experimental attribute is set
  if (element === 'ui-macro' && !ctx.experimental) [today, element] = ['kept', undefined]
  const kind = nextKind(record.next)
  let change
  if (record.context === 'passthrough' || record.context === 'verbatim') change = 'none'
  else if (record.context === 'literal-paragraph') change = today === 'kept' ? 'kept-at-start-of-literal-paragraph' : 'none'
  else if (element === 'line-continuation') change = 'none'
  else if (record.run >= 2) change = element === 'double-escape' ? 'double-escape' : 'double-backslash'
  else if (today === 'removed') change = 'none'
  else change = `kept-before-${kind}`
  const kept = today === 'kept' && change !== 'none'
  return {
    today,
    change,
    context: record.context,
    element: today === 'removed' ? element : undefined,
    keptBefore: kept && record.run === 1 ? (record.next === '' ? 'end of line' : /\s/.test(record.next) ? 'space' : /[A-Za-z]/.test(record.next) ? 'letter' : /[0-9]/.test(record.next) ? 'digit' : kind === 'non-ascii' ? 'non-ASCII character' : record.next) : undefined,
    shape: kept || change.startsWith('double') ? record.shapes : undefined,
    block: record.block && record.block !== 'none' && record.block !== 'indented-none' ? `${record.block}/${today}` : undefined,
    dlist: record.dlist,
  }
}

const TODAY = {
  removed: 'Asciidoctor removes the backslash, since the markup that follows it would have been interpreted',
  kept: 'Asciidoctor keeps the backslash, which is displayed',
}

const CHANGES = {
  none: 'no change: the backslash is an escape today, or it is in a passthrough, or it continues an attribute entry',
  'kept-before-original-set': 'kept today, removed as soon as the set of the issue is adopted: \\ ` _ * # ~ ^ : [ < ( {',
  'kept-before-draft-set': 'kept today, removed with the set of the draft decision record, which adds: $ + = & / | \' "',
  'kept-before-extended-set': 'kept today, removed with the extended set, which adds: . ] !',
  'kept-before-other-punctuation': 'kept today, removed only if every ASCII punctuation character is escapable: % , - ; > ? @ ) }',
  'kept-before-letter': 'kept today, removed only with universal escaping',
  'kept-before-digit': 'kept today, removed only with universal escaping',
  'kept-before-space': 'kept today, removed only with universal escaping',
  'kept-before-end-of-line': 'kept today at the end of a line',
  'kept-before-non-ascii': 'kept today, in front of a character that no proposal makes escapable',
  'double-backslash': 'two backslashes or more that are displayed as they are today, and that every proposal reduces to half',
  'double-escape': 'two backslashes in front of an unconstrained pair or a passthrough, both removed today (the proposals write it \\*\\*)',
  'kept-at-start-of-literal-paragraph': 'a backslash that starts a line of a literal paragraph, in front of what would be a block marker',
}

const CONTEXTS = {
  text: 'a paragraph, a list item, a title',
  table: 'a line of a table',
  'attribute-entry': 'the value of an attribute entry',
  'block-attribute-line': 'a block attribute line',
  'block-macro-line': 'a block macro or a preprocessor directive',
  passthrough: 'inside an inline passthrough or a stem macro of a line of text',
  'literal-paragraph': 'the start of a line of a literal paragraph',
  verbatim: 'an escaped preprocessor directive in a verbatim block',
}

const ELEMENTS = {
  'constrained-formatting': '\\*strong*, \\_emphasis_, \\`monospace`, \\#mark#, or a quoted span',
  'unconstrained-formatting': 'a single backslash in front of **strong**, __emphasis__, ``monospace`` or ##mark## (the text is then read as a constrained span)',
  'double-escape': 'two backslashes in front of an unconstrained pair or a passthrough',
  'superscript-subscript': '\\^superscript^ or \\~subscript~',
  'attribute-reference': '\\{name}, or {name\\}',
  passthrough: '\\+text+, \\++text++, \\+++text+++, or \\pass:[text]',
  'stem-macro': '\\stem:[x], \\latexmath:[x], or \\asciimath:[x]',
  'ui-macro': '\\kbd:[x], \\btn:[x], or \\menu:x[y], in a repository that sets the experimental attribute',
  'image-macro': '\\image:target[] or \\icon:name[]',
  'index-term': '\\((term)) or \\indexterm:[term]',
  'link-macro': '\\link:target[] or \\mailto:address[]',
  'footnote-macro': '\\footnote:[text]',
  xref: '\\<<id>> or \\xref:id[]',
  anchor: '\\[[id]] or \\anchor:id[]',
  url: 'a bare URL, or a URL followed by a link text',
  email: 'an email address',
  replacement: '\\(C), \\(R), \\(TM), \\..., \\--, \\->, \\=>, \\<-, \\<=, or an apostrophe',
  'character-reference': '\\&amp; or \\&#167;',
  'cell-separator': '\\| in a table',
  'closing-bracket': '\\] in the text of a macro or a link',
  'quoted-attribute-value': '\\" or \\\' in a block attribute line',
  directive: '\\include::, \\ifdef::, \\ifndef::, \\ifeval::, or \\endif:: at the start of a line',
  'line-continuation': 'a backslash that continues the value of an attribute entry on the next line',
}

const SHAPES = {
  'windows-drive-path': 'in a path that starts with a drive letter (C:\\dir\\file)',
  'unc-path': 'two backslashes that start a network path (\\\\server\\share)',
  'path-like': 'between two parts of what looks like a path, without a drive letter (dir\\file)',
  'escape-sequence': 'an escape sequence of a programming language (\\n, \\t, \\u0041)',
  'macro-prefix': 'in front of a name followed by a colon, which a proposal reads as an escaped macro prefix',
  'url-after-text': 'in front of a URL that directly follows a character Asciidoctor does not accept before a URL',
  'in-monospace': 'between two backticks, where the text is still interpreted',
  'line-start': 'the first character of the line',
  other: 'none of the above',
}

const DLISTS = {
  'backslash-before-marker': 'term\\:: text, a description list item whose term ends with a backslash today',
  'double-backslash-before-marker': 'term\\\\:: text',
  'backslash-inside-marker': 'term:\\: text, a paragraph that keeps its backslash today',
  'term-is-backslash': '\\:: text, a description list item whose term is a backslash',
}

function describeBlock (value) {
  const [name, today] = value.split('/')
  const indented = name.startsWith('indented-')
  return `a backslash at the start of ${indented ? 'an indented' : 'a'} line, in front of what would be ${name.replace(/^indented-/, '').replace(/-/g, ' ')}; the backslash is ${today} today`
}

/**
 * Shortens the line of an example around its first backslash.
 */
export function formatExample (text) {
  const chars = [...text]
  if (chars.length <= 160) return text
  const at = Math.max(0, text.indexOf('\\') - 60)
  const slice = [...text.slice(at)]
  return `${at > 0 ? '…' : ''}${slice.slice(0, 160).join('')}${slice.length > 160 ? '…' : ''}`
}

const CHANGE_ORDER = Object.keys(CHANGES)

export default {
  name: 'backslash-escapes',
  description: 'What a backslash does today outside the verbatim blocks, and what each proposed escaping rule would change (issue 25)',
  dimensions: [
    { key: 'today', title: 'What Asciidoctor does with the backslash today', describe: (v) => TODAY[v] },
    { key: 'change', title: 'What the proposals change', describe: (v) => CHANGES[v] },
    { key: 'keptBefore', title: 'The character that follows a single backslash that is kept today' },
    { key: 'shape', title: 'Where the backslashes that are kept today come from', describe: (v) => SHAPES[v] },
    { key: 'element', title: 'What the backslashes that are removed today escape', describe: (v) => ELEMENTS[v] },
    { key: 'block', title: 'Backslash at the start of a line, in front of a block marker', describe: describeBlock },
    { key: 'dlist', title: 'Backslash next to a description list marker', describe: (v) => DLISTS[v] },
    { key: 'context', title: 'Where the backslash is', describe: (v) => CONTEXTS[v] },
  ],
  matrices: [
    { title: 'Change × context', rows: 'change', cols: 'context', rowOrder: CHANGE_ORDER, colOrder: Object.keys(CONTEXTS) },
    { title: 'Change × shape', rows: 'change', cols: 'shape', rowOrder: CHANGE_ORDER, colOrder: Object.keys(SHAPES) },
    { title: 'Character that follows a kept backslash × shape', rows: 'keptBefore', cols: 'shape', colOrder: Object.keys(SHAPES) },
  ],
  createContext: () => ({ experimental: false }),
  observe (line, ctx) {
    if (!ctx.experimental && /^:experimental:/.test(line)) ctx.experimental = true
  },
  formatExample,
  extractDocument,
  classify,
}
